import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { consentAs } from '../support/calendar-consent';
import { seedItem } from '../support/catalog-seed';
import { buildLoginApp, loginAs, ORIGIN } from '../support/http-login';

async function setup() {
  const built = buildLoginApp();
  const kakaoId = `k-${crypto.randomUUID()}`;
  const { cookie, userId } = await loginAs(built, { kakaoId });
  const item = await seedItem(built.catalog, 'PUBLISHED');
  const record = await built.trialTracking.createTrialRecord({ userId, catalogItemId: item.id });
  const pending: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (task: Promise<unknown>) => void pending.push(task),
    passThroughOnException: () => {},
    props: {},
  } as unknown as ExecutionContext;
  const send = (method: string, path: string, body?: unknown) =>
    built.app.request(
      `${ORIGIN}/api/trials/${record.id}${path}`,
      {
        method,
        headers: { Origin: ORIGIN, Cookie: cookie, 'Content-Type': 'application/json' },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      },
      env,
      ctx,
    );
  const consent = () =>
    env.DB.prepare('UPDATE users SET kakao_id = ? WHERE id = ?')
      .bind(`kakao-${userId}`, userId)
      .run()
      .then(() => consentAs(built, userId));
  return { ...built, send, consent, settled: () => Promise.all(pending) };
}

describe('톡캘린더 알림 HTTP 계약 [S69][V-25]', () => {
  it('동의 전에는 403 CALENDAR_CONSENT_REQUIRED, 동의 뒤에는 등록하고 끌 수 있다', async () => {
    const t = await setup();
    const denied = await t.send('POST', '/calendar-event');
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ code: 'CALENDAR_CONSENT_REQUIRED' });

    await t.consent();
    const on = await t.send('POST', '/calendar-event');
    expect(on.status).toBe(200);
    expect(await on.json()).toMatchObject({ state: 'REGISTERED' });
    expect(await (await t.send('GET', '/calendar-event')).json()).toMatchObject({
      state: 'REGISTERED',
    });

    const off = await t.send('DELETE', '/calendar-event');
    expect(await off.json()).toMatchObject({ state: 'AVAILABLE' });
    expect(t.calendar.events.size).toBe(0);
  });

  it('로그인하지 않으면 401이다', async () => {
    const { app } = buildLoginApp();

    const res = await app.request(`${ORIGIN}/api/trials/tr_1/calendar-event`);

    expect(res.status).toBe(401);
  });

  it.each([
    ['PATCH', '', { trialDays: 20 }, 'update'],
    ['POST', '/confirm-cancel', { exitReason: 'PRICE_BURDEN' }, 'delete'],
    ['POST', '/keep', undefined, 'delete'],
    ['POST', '/void', undefined, 'delete'],
  ])('%s %s 뒤에는 응답을 보낸 다음 일정에 반영한다', async (method, path, body, call) => {
    const t = await setup();
    await t.consent();
    await t.send('POST', '/calendar-event');

    const res = await t.send(method, path, body);
    await t.settled();

    expect(res.status).toBe(200);
    expect(t.calendar.calls).toEqual(['create', call]);
  });

  it('카카오 장애가 해지 완료를 막지 않는다', async () => {
    const t = await setup();
    await t.consent();
    await t.send('POST', '/calendar-event');
    t.calendar.failNext = new Error('HTTP 500');

    const res = await t.send('POST', '/confirm-cancel', { exitReason: 'PRICE_BURDEN' });
    await t.settled();

    expect(await res.json()).toMatchObject({ status: 'CANCELED_CONFIRMED' });
    expect(await (await t.send('GET', '/calendar-event')).json()).toMatchObject({
      state: 'OUT_OF_SYNC',
    });
  });
});

describe('톡캘린더 추가 동의 HTTP 계약 [S69][V-25]', () => {
  const start = async (returnTo: string) => {
    const built = buildLoginApp();
    const res = await built.app.request(
      `${ORIGIN}/auth/kakao/calendar?returnTo=${encodeURIComponent(returnTo)}`,
    );
    const cookies = res.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');
    return { ...built, res, cookies, location: new URL(res.headers.get('Location') ?? ORIGIN) };
  };

  it('캘린더 동의만 요청하고, 동의하면 원래 화면으로 돌아간다', async () => {
    const t = await start('/trials/tr_1?calendar=consented');
    expect(t.location.searchParams.get('purpose')).toBe('calendar');
    t.kakao.grant('c1', { kakaoId: 'cal-1' }, ['talk_calendar']);

    const state = encodeURIComponent(t.location.searchParams.get('state') ?? '');
    const back = await t.app.request(`${ORIGIN}/auth/kakao/callback?code=c1&state=${state}`, {
      headers: { Cookie: t.cookies },
    });

    expect(back.headers.get('Location')).toBe('/trials/tr_1?calendar=consented');
  });

  it('취소하면 로그인 오류가 아니라 원래 화면에 결과를 붙여 돌아간다', async () => {
    const t = await start('/trials/tr_1?calendar=consented');

    const back = await t.app.request(`${ORIGIN}/auth/kakao/callback?error=access_denied`, {
      headers: { Cookie: t.cookies },
    });

    expect(back.headers.get('Location')).toBe('/trials/tr_1?calendar=access_denied');
  });

  it.each(['https://evil.example/', '//evil.example', '/\\evil.example'])(
    '돌아갈 곳 쿠키가 외부 주소(%s)면 쓰지 않는다',
    async (value) => {
      const { app } = buildLoginApp();

      const back = await app.request(`${ORIGIN}/auth/kakao/callback?error=access_denied`, {
        headers: { Cookie: `sc_calendar_return=${encodeURIComponent(value)}` },
      });

      expect(back.headers.get('Location')).toBe('/?loginError=access_denied');
    },
  );

  it('외부 URL returnTo는 400이다', async () => {
    expect((await start('https://evil.example')).res.status).toBe(400);
  });
});
