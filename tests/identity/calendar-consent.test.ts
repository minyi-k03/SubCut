import { describe, expect, it } from 'vitest';
import { consentAs } from '../support/calendar-consent';
import { FakeClock } from '../support/fake-clock';
import { buildIdentity } from '../support/identity';
import { insertUser } from '../support/user-seed';

async function setup() {
  const ctx = buildIdentity(new FakeClock('2026-11-02T01:00:00.000Z'));
  const userId = await insertUser();
  const hasCalendar = async () => (await ctx.identity.getKakaoCalendarAccessToken(userId)) !== null;
  const hasMessage = async () => (await ctx.identity.getKakaoMessageAccessToken(userId)) !== null;
  return { ...ctx, userId, hasCalendar, hasMessage };
}

describe('IA 톡캘린더 추가 동의 [S69][V-25]', () => {
  it('로그인만 한 사용자에게는 캘린더 토큰을 주지 않는다', async () => {
    const t = await setup();
    await consentAs(t, t.userId, 'login', ['profile_nickname', 'talk_message']);

    expect(await t.hasCalendar()).toBe(false);
  });

  it('추가 동의 응답에 talk_calendar만 와도 기존 메시지 동의를 잃지 않는다', async () => {
    const t = await setup();
    await consentAs(t, t.userId, 'login', ['profile_nickname', 'talk_message']);
    await consentAs(t, t.userId, 'calendar', ['talk_calendar']);

    expect(await t.hasCalendar()).toBe(true);
    expect(await t.hasMessage()).toBe(true);
  });

  it('다시 로그인해도 캘린더 동의를 잃지 않는다', async () => {
    const t = await setup();
    await consentAs(t, t.userId, 'calendar', ['talk_calendar']);
    await consentAs(t, t.userId, 'login', ['profile_nickname']);

    expect(await t.hasCalendar()).toBe(true);
    // 로그인에서 물어본 항목은 응답을 따른다
    expect(await t.hasMessage()).toBe(false);
  });

  it('추가 동의 화면에서 캘린더를 고르지 않으면 이전 동의도 지운다', async () => {
    const t = await setup();
    await consentAs(t, t.userId, 'calendar', ['talk_calendar']);
    await consentAs(t, t.userId, 'calendar', ['profile_nickname']);

    expect(await t.hasCalendar()).toBe(false);
  });
});
