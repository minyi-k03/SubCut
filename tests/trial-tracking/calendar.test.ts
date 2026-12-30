import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import type { KstDate, UtcInstant } from '../../src/shared/kst-date';
import { planCalendarEvent } from '../../src/worker/modules/trial-tracking/domain/calendar-plan';
import { CalendarConsentRequiredError } from '../../src/worker/ports/calendar-client';
import { consentAs } from '../support/calendar-consent';
import { registerTrial } from '../support/trial-tracking';
import { forceMissedBilled } from '../support/trial-state-seed';
import { insertUser } from '../support/user-seed';

// 기본 항목(글로벌, 30일)을 11-05에 시작: 안전 만료일 12-04, 결제 예정일 12-05
const START = '2026-11-05T03:00:00.000Z';
const REMIND_D3 = '2026-12-01T01:00:00.000Z';
const REMIND_D1 = '2026-12-03T01:00:00.000Z';
const EVENT_AT = '2026-12-04T01:00:00.000Z';

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM trial_records').run();
});

async function setup({ consent = true } = {}) {
  const t = await registerTrial(START);
  if (consent) await consentAs(t, t.userId);
  const stateOf = async () => (await t.trialTracking.getTrialCalendar(t.ref)).state;
  return { ...t, stateOf, sync: () => t.trialTracking.syncTrialCalendars() };
}

async function registered() {
  const t = await setup();
  await t.trialTracking.registerTrialCalendar(t.ref);
  t.calendar.calls.length = 0;
  return t;
}

describe('TT 톡캘린더 일정 계획 [S69][V-25]', () => {
  const plan = (now: string, sendTime = '10:00') =>
    planCalendarEvent('2026-12-04' as KstDate, sendTime, now as UtcInstant);

  it('안전 만료일 발송 시각에 일정을 두고 3일 전과 1일 전에 알린다', () => {
    expect(plan(START)).toEqual({
      startAt: EVENT_AT,
      endAt: '2026-12-04T01:30:00.000Z',
      reminderMinutes: [4320, 1440],
    });
  });

  it('이미 지난 미리 알림은 뺀다', () => {
    expect(plan(REMIND_D3).reminderMinutes).toEqual([1440]);
  });

  it('둘 다 지났으면 일정 시각에 알린다 (비우면 카카오 기본 알림이 들어간다)', () => {
    expect(plan(REMIND_D1).reminderMinutes).toEqual([0]);
  });

  it('발송 시각이 5분 단위가 아니면 내림한다', () => {
    expect(plan(START, '10:03').startAt).toBe(EVENT_AT);
  });
});

describe('TT 톡캘린더로 알림 받기 [S69][V-25]', () => {
  it('일정을 하나 만들고 울릴 시각을 돌려준다', async () => {
    const t = await setup();
    expect(await t.trialTracking.getTrialCalendar(t.ref)).toEqual({
      state: 'AVAILABLE',
      remindAt: [REMIND_D3, REMIND_D1],
    });

    const view = await t.trialTracking.registerTrialCalendar(t.ref);

    expect(view).toEqual({ state: 'REGISTERED', remindAt: [REMIND_D3, REMIND_D1] });
    expect([...t.calendar.events.values()]).toEqual([
      {
        catalogItemName: t.item.name,
        link: `/bridge/${t.record.id}`,
        startAt: EVENT_AT,
        endAt: '2026-12-04T01:30:00.000Z',
        reminderMinutes: [4320, 1440],
      },
    ]);
  });

  it('다시 눌러도 일정은 하나다', async () => {
    const t = await registered();

    await t.trialTracking.registerTrialCalendar(t.ref);

    expect(t.calendar.events.size).toBe(1);
    expect(t.calendar.calls).toEqual([]);
  });

  it('동시에 두 번 눌러도 일정은 하나다', async () => {
    const t = await setup();

    const results = await Promise.allSettled([
      t.trialTracking.registerTrialCalendar(t.ref),
      t.trialTracking.registerTrialCalendar(t.ref),
    ]);

    expect(t.calendar.events.size).toBe(1);
    expect(results.some((r) => r.status === 'fulfilled')).toBe(true);
    expect(await t.stateOf()).toBe('REGISTERED');
  });

  it('동의가 없으면 카카오에 일정을 만들지 않고 동의가 필요하다고 알린다', async () => {
    const t = await setup({ consent: false });

    await expect(t.trialTracking.registerTrialCalendar(t.ref)).rejects.toMatchObject({
      code: 'CALENDAR_CONSENT_REQUIRED',
    });
    expect(t.calendar.calls).toEqual([]);
    expect(await t.stateOf()).toBe('AVAILABLE');
  });

  it('카카오에서 동의를 철회한 사용자(-402)도 동의가 필요하다고 알리고 다시 켤 수 있다', async () => {
    const t = await setup();
    t.calendar.failNext = new CalendarConsentRequiredError();

    await expect(t.trialTracking.registerTrialCalendar(t.ref)).rejects.toMatchObject({
      code: 'CALENDAR_CONSENT_REQUIRED',
    });
    await t.trialTracking.registerTrialCalendar(t.ref);
    expect(await t.stateOf()).toBe('REGISTERED');
  });

  it('카카오 장애면 503이고 켜지지 않은 상태로 남으며 저절로 다시 만들지 않는다', async () => {
    const t = await setup();
    t.calendar.failNext = new Error('HTTP 500');

    await expect(t.trialTracking.registerTrialCalendar(t.ref)).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
    });
    expect(await t.stateOf()).toBe('AVAILABLE');
    expect(await t.sync()).toEqual({ synced: 0, failed: 0 });
    expect(t.calendar.calls).toEqual(['create']);
  });

  it('만드는 사이에 날짜를 고치면 새 날짜로 맞춘다', async () => {
    const t = await setup();
    t.calendar.duringNext = () => t.trialTracking.updateTrialRecord({ ...t.ref, trialDays: 20 });

    const view = await t.trialTracking.registerTrialCalendar(t.ref);

    expect(view.state).toBe('REGISTERED');
    expect([...t.calendar.events.values()][0]?.startAt).toBe('2026-11-24T01:00:00.000Z');
  });

  it('알릴 시각이 지났으면 켤 수 없다', async () => {
    const t = await setup();
    t.clock.set(EVENT_AT);

    expect(await t.stateOf()).toBe('UNAVAILABLE');
    await expect(t.trialTracking.registerTrialCalendar(t.ref)).rejects.toMatchObject({
      code: 'TRIAL_ALREADY_ENDED',
    });
  });

  it('끝난 기록은 켤 수 없다', async () => {
    const t = await setup();
    await t.trialTracking.decideKeep(t.ref);

    expect(await t.stateOf()).toBe('UNAVAILABLE');
    await expect(t.trialTracking.registerTrialCalendar(t.ref)).rejects.toMatchObject({
      code: 'INVALID_TRANSITION',
    });
  });

  it('남의 기록은 조회·등록·삭제 모두 NOT_FOUND다', async () => {
    const t = await registered();
    const other = { userId: await insertUser(), trialRecordId: t.record.id };

    for (const run of [
      t.trialTracking.getTrialCalendar,
      t.trialTracking.registerTrialCalendar,
      t.trialTracking.removeTrialCalendar,
    ]) {
      await expect(run(other)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
    expect(t.calendar.events.size).toBe(1);
  });
});

describe('TT 톡캘린더 일정 맞추기 [S69][V-25]', () => {
  it('날짜를 고치면 같은 일정을 새 날짜로 옮긴다', async () => {
    const t = await registered();
    await t.trialTracking.updateTrialRecord({ ...t.ref, trialDays: 20 });
    expect(await t.stateOf()).toBe('OUT_OF_SYNC');

    expect(await t.sync()).toEqual({ synced: 1, failed: 0 });

    expect(t.calendar.calls).toEqual(['update']);
    expect([...t.calendar.events]).toMatchObject([
      ['event-1', { startAt: '2026-11-24T01:00:00.000Z' }],
    ]);
    expect(await t.stateOf()).toBe('REGISTERED');
    expect(await t.sync()).toEqual({ synced: 0, failed: 0 });
  });

  it('고치는 사이에 날짜가 또 바뀌면 마지막 날짜로 끝난다', async () => {
    const t = await registered();
    await t.trialTracking.updateTrialRecord({ ...t.ref, trialDays: 20 });
    t.calendar.duringNext = () => t.trialTracking.updateTrialRecord({ ...t.ref, trialDays: 25 });

    await t.sync();

    expect([...t.calendar.events.values()][0]?.startAt).toBe('2026-11-29T01:00:00.000Z');
    expect(await t.stateOf()).toBe('REGISTERED');
  });

  it.each(['confirmCancel', 'decideKeep', 'voidTrialRecord'] as const)(
    '%s로 끝난 기록은 일정을 지운다',
    async (command) => {
      const t = await registered();
      await t.trialTracking[command]({ ...t.ref, exitReason: 'PRICE_BURDEN' });

      await t.sync();

      expect(t.calendar.events.size).toBe(0);
      expect(await t.stateOf()).toBe('UNAVAILABLE');
    },
  );

  it('해지하러 가기만 누른 기록의 일정은 그대로 둔다', async () => {
    const t = await registered();
    await t.trialTracking.startCancelAttempt({ ...t.ref, exitReason: 'PRICE_BURDEN' });

    await t.sync();

    expect(t.calendar.calls).toEqual([]);
    expect(await t.stateOf()).toBe('REGISTERED');
  });

  it('결제일이 지나 확인을 기다리는 동안은 지난 일정을 건드리지 않고, 정정하면 지운다', async () => {
    const t = await registered();
    await forceMissedBilled(t.record.id, '2026-12-05T15:10:00.000Z');
    await t.sync();
    expect(t.calendar.calls).toEqual([]);

    await t.trialTracking.resolveMissedBilling({ ...t.ref, resolution: 'BILLED' });
    await t.sync();
    expect(t.calendar.events.size).toBe(0);
  });

  it('사용자가 톡캘린더에서 지운 일정은 되살리지 않고, 사용자가 다시 켜면 만든다', async () => {
    const t = await registered();
    t.calendar.events.clear();
    await t.trialTracking.updateTrialRecord({ ...t.ref, trialDays: 20 });

    await t.sync();
    await t.sync();
    expect(t.calendar.events.size).toBe(0);
    expect(await t.stateOf()).toBe('REMOVED_BY_USER');

    await t.trialTracking.registerTrialCalendar(t.ref);
    expect(t.calendar.events.size).toBe(1);
  });

  it('실패하면 10분 뒤부터 다시 시도하고 간격을 늘린다', async () => {
    const t = await registered();
    await t.trialTracking.updateTrialRecord({ ...t.ref, trialDays: 20 });
    t.calendar.failNext = new Error('HTTP 500');
    expect(await t.sync()).toEqual({ synced: 0, failed: 1 });

    expect(await t.sync()).toEqual({ synced: 0, failed: 0 });
    t.clock.advanceBy(10 * 60 * 1000);
    t.calendar.failNext = new Error('HTTP 500');
    expect(await t.sync()).toEqual({ synced: 0, failed: 1 });

    t.clock.advanceBy(10 * 60 * 1000);
    expect(await t.sync()).toEqual({ synced: 0, failed: 0 });
    t.clock.advanceBy(10 * 60 * 1000);
    expect(await t.sync()).toEqual({ synced: 1, failed: 0 });
  });

  it('계속 실패하면 8번에서 멈추고, 사용자가 다시 누르면 맞춘다', async () => {
    const t = await registered();
    await t.trialTracking.decideKeep(t.ref);
    for (let i = 0; i < 8; i += 1) {
      t.calendar.failNext = new Error('HTTP 500');
      expect(await t.sync()).toEqual({ synced: 0, failed: 1 });
      t.clock.advanceBy(48 * 60 * 60 * 1000);
    }
    expect(await t.sync()).toEqual({ synced: 0, failed: 0 });
    expect(await t.stateOf()).toBe('OUT_OF_SYNC');

    expect((await t.trialTracking.registerTrialCalendar(t.ref)).state).toBe('UNAVAILABLE');
    expect(t.calendar.events.size).toBe(0);
  });

  it('동시에 돌아도 카카오에는 한 번만 보낸다', async () => {
    const t = await registered();
    await t.trialTracking.updateTrialRecord({ ...t.ref, trialDays: 20 });

    await Promise.all([
      t.sync(),
      t.trialTracking.syncTrialCalendars({ trialRecordId: t.record.id }),
    ]);

    expect(t.calendar.calls).toEqual(['update']);
  });

  it('Cron 1회는 5건까지만 처리한다', async () => {
    const all = [];
    for (let i = 0; i < 6; i += 1) {
      const t = await registered();
      await t.trialTracking.decideKeep(t.ref);
      all.push(t);
    }

    expect(await all[0]!.sync()).toEqual({ synced: 5, failed: 0 });
    expect(await all[0]!.sync()).toEqual({ synced: 1, failed: 0 });
  });
});

describe('TT 톡캘린더 알림 끄기 [S69][V-25]', () => {
  it('일정을 지우고 다시 켤 수 있는 상태가 된다', async () => {
    const t = await registered();

    const view = await t.trialTracking.removeTrialCalendar(t.ref);

    expect(view.state).toBe('AVAILABLE');
    expect(t.calendar.events.size).toBe(0);
  });

  it('카카오 장애면 503이고 켜진 상태로 남는다', async () => {
    const t = await registered();
    t.calendar.failNext = new Error('HTTP 500');

    await expect(t.trialTracking.removeTrialCalendar(t.ref)).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
    });
    expect(await t.stateOf()).toBe('REGISTERED');
  });

  it('켠 적이 없거나 톡캘린더에서 이미 지웠어도 성공한다', async () => {
    const never = await setup();
    expect((await never.trialTracking.removeTrialCalendar(never.ref)).state).toBe('AVAILABLE');

    const gone = await registered();
    gone.calendar.events.clear();
    expect((await gone.trialTracking.removeTrialCalendar(gone.ref)).state).toBe('AVAILABLE');
  });
});
