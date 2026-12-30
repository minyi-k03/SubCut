import type { IdentityService } from '../../src/worker/modules/identity';
import type { FakeKakaoOAuthClient } from './fake-kakao-oauth';

const REDIRECT_URI = 'https://subcut.test/auth/kakao/callback';

/** `insertUser`로 만든 사용자가 카카오 동의 화면을 거친 상태. `scopes`는 카카오가 돌려준 동의 항목이다 */
export async function consentAs(
  { identity, kakao }: { identity: IdentityService; kakao: FakeKakaoOAuthClient },
  userId: string,
  purpose: 'login' | 'calendar' = 'calendar',
  scopes: string[] = ['talk_calendar'],
) {
  const code = `code-${crypto.randomUUID()}`;
  kakao.grant(code, { kakaoId: `kakao-${userId}` }, scopes);
  const { authorizeUrl, nonce } = await identity.startKakaoLogin({
    redirectUri: REDIRECT_URI,
    purpose,
  });
  const state = new URL(authorizeUrl).searchParams.get('state') ?? '';
  await identity.loginWithKakao({ code, state, nonce, redirectUri: REDIRECT_URI });
}
