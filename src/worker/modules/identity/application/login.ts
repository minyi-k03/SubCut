import { encryptAesGcm, randomToken, sha256Hex } from '../../../platform/crypto';
import { DomainError } from '../../../platform/errors';
import { newId } from '../../../platform/id';
import { toUtcInstant, type UtcInstant } from '../../../../shared/kst-date';
import type { IdentityDeps } from '../deps';
import type { KakaoConsentPurpose } from '../../../ports/kakao-oauth';
import { invalidLoginState, signLoginState, verifyLoginState } from '../domain/login-state';
import { isInternalPath } from '../domain/return-to';
import { SESSION_TTL_MS } from '../domain/session-policy';
import { findKakaoToken, upsertKakaoToken } from '../infra/kakao-token-repo';
import { TALK_CALENDAR_SCOPE } from './kakao-token';
import { insertSession } from '../infra/session-repo';
import { upsertUserByKakaoId } from '../infra/user-repo';

const DEFAULT_RETURN_TO = '/';

export interface StartKakaoLoginInput {
  returnTo?: string;
  redirectUri: string;
  /** 생략하면 로그인. `calendar`는 톡캘린더 추가 동의다 */
  purpose?: KakaoConsentPurpose;
}

export async function startKakaoLogin(
  deps: IdentityDeps,
  { returnTo = DEFAULT_RETURN_TO, redirectUri, purpose = 'login' }: StartKakaoLoginInput,
): Promise<{ authorizeUrl: string; nonce: string }> {
  if (!isInternalPath(returnTo)) {
    throw new DomainError('VALIDATION_FAILED', 'returnTo는 내부 경로여야 합니다', {
      errors: [{ field: 'returnTo', message: '`/`로 시작하는 내부 경로만 허용합니다' }],
    });
  }

  const { state, nonce } = await signLoginState(
    deps.sessionSigningKey,
    returnTo,
    deps.clock.now().getTime(),
    purpose,
  );
  // nonce는 호출자(HTTP 계층)가 로그인을 시작한 브라우저의 쿠키에 심는다 (로그인 CSRF 방어)
  return { authorizeUrl: deps.kakao.buildAuthorizeUrl({ state, redirectUri, purpose }), nonce };
}

export interface LoginWithKakaoInput {
  code: string;
  state: string;
  /** 로그인을 시작한 브라우저의 쿠키에서 읽은 nonce. 없으면 거부한다 */
  nonce: string | undefined;
  redirectUri: string;
}

export interface LoginResult {
  /** 쿠키에 담을 세션 토큰 원문. DB에는 해시만 저장한다 */
  sessionToken: string;
  expiresAt: UtcInstant;
  returnTo: string;
}

export async function loginWithKakao(
  deps: IdentityDeps,
  { code, state, nonce, redirectUri }: LoginWithKakaoInput,
): Promise<LoginResult> {
  const now = deps.clock.now();
  const {
    nonce: stateNonce,
    returnTo,
    purpose,
  } = await verifyLoginState(deps.sessionSigningKey, state, now.getTime());
  // 다른 브라우저에서 시작된 state(공격자가 받은 URL)로는 로그인을 완료할 수 없다
  if (nonce === undefined || nonce !== stateNonce) throw invalidLoginState();

  const tokens = await deps.kakao.exchangeCode({ code, redirectUri });
  if (!tokens) {
    throw new DomainError('VALIDATION_FAILED', '인가 코드가 올바르지 않거나 만료되었습니다', {
      errors: [{ field: 'code', message: '올바르지 않거나 만료된 인가 코드입니다' }],
    });
  }

  const profile = await deps.kakao.fetchProfile(tokens.accessToken);
  const user = await upsertUserByKakaoId(deps.db, {
    newId: newId(),
    kakaoId: profile.kakaoId,
    nickname: profile.nickname,
    nowIso: toUtcInstant(now),
  });

  const previousScopes = (await findKakaoToken(deps.db, user.id))?.scopes ?? [];
  await upsertKakaoToken(deps.db, {
    userId: user.id,
    refreshTokenEncrypted: await encryptAesGcm(deps.tokenEncryptionKey, tokens.refreshToken),
    refreshTokenExpiresAt: toUtcInstant(
      new Date(now.getTime() + tokens.refreshTokenExpiresInSeconds * 1000),
    ),
    scopes: mergeScopes(purpose, previousScopes, tokens.scopes),
    updatedAt: toUtcInstant(now),
  });

  const sessionToken = randomToken(32);
  const expiresAt = toUtcInstant(new Date(now.getTime() + SESSION_TTL_MS));
  await insertSession(deps.db, {
    tokenHash: await sha256Hex(sessionToken),
    userId: user.id,
    expiresAt,
    createdAt: toUtcInstant(now),
  });

  return { sessionToken, expiresAt, returnTo };
}

/**
 * 저장할 동의 범위. 로그인과 톡캘린더 추가 동의는 서로 다른 항목만 요청하므로, 이번에 묻지 않은 항목이 응답에
 * 없다고 지우지 않는다. 물어본 항목은 응답을 따른다(로그인에서 talk_message를 철회하면 발송 대상에서 빠진다).
 * 남겨 둔 동의가 카카오에서 이미 철회됐다면 호출할 때 동의 없음(-402)으로 드러난다.
 */
function mergeScopes(
  purpose: KakaoConsentPurpose,
  previous: readonly string[],
  granted: readonly string[],
): string[] {
  const notAsked = previous.filter((scope) =>
    purpose === 'calendar' ? scope !== TALK_CALENDAR_SCOPE : scope === TALK_CALENDAR_SCOPE,
  );
  return [...new Set([...notAsked, ...granted])];
}
