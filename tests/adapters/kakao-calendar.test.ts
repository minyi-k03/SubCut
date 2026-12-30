import { describe, expect, it } from 'vitest';
import type { UtcInstant } from '../../src/shared/kst-date';
import {
  createCalendarClient,
  KakaoCalendarClient,
} from '../../src/worker/adapters/kakao-calendar';
import { CalendarConsentRequiredError } from '../../src/worker/ports/calendar-client';

interface Captured {
  url: string;
  method: string;
  authorization: string | null;
  form: URLSearchParams;
}

/** fetch를 모의한다 (V-10: 외부 HTTP 어댑터 단위 테스트만 허용되는 예외) */
function build(status: number, body: unknown) {
  const calls: Captured[] = [];
  const logs: unknown[] = [];
  const client = new KakaoCalendarClient({
    appOrigin: 'https://subcut.test/',
    logger: { error: (event, fields) => void logs.push({ event, ...fields }) },
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(input),
        method: init?.method ?? 'GET',
        authorization: new Headers(init?.headers).get('Authorization'),
        form: new URLSearchParams(typeof init?.body === 'string' ? init.body : ''),
      });
      return Response.json(body, { status });
    }) as typeof fetch,
  });
  return { client, calls, logs };
}

const EVENT = {
  catalogItemName: '테스트 서비스',
  link: '/bridge/tr_1',
  startAt: '2026-12-04T01:00:00.000Z' as UtcInstant,
  endAt: '2026-12-04T01:30:00.000Z' as UtcInstant,
  reminderMinutes: [4320, 1440],
};

describe('톡캘린더 어댑터 [S69][V-25]', () => {
  it('일정 생성: 제목·시각·링크·미리 알림을 보내고 event_id를 돌려준다', async () => {
    const { client, calls } = build(200, { event_id: 'abc_1' });

    expect(await client.createEvent('token', EVENT)).toEqual({ eventId: 'abc_1' });

    expect(calls[0]).toMatchObject({
      url: 'https://kapi.kakao.com/v2/api/calendar/create/event',
      method: 'POST',
      authorization: 'Bearer token',
    });
    expect(JSON.parse(calls[0]!.form.get('event') ?? '')).toEqual({
      title: '테스트 서비스 해지 마감일',
      time: {
        start_at: '2026-12-04T01:00:00Z',
        end_at: '2026-12-04T01:30:00Z',
        time_zone: 'Asia/Seoul',
        all_day: false,
      },
      description:
        '안전하게 해지할 수 있는 마지막 날이에요.\n구독컷에서 확인하기: https://subcut.test/bridge/tr_1',
      reminders: [4320, 1440],
    });
  });

  it('제목은 50자를 넘지 않고 할 일은 남긴다', async () => {
    const { client, calls } = build(200, { event_id: 'abc_1' });

    await client.createEvent('token', { ...EVENT, catalogItemName: '가'.repeat(80) });

    const { title } = JSON.parse(calls[0]!.form.get('event') ?? '') as { title: string };
    expect(title).toHaveLength(50);
    expect(title).toMatch(/… 해지 마감일$/);
  });

  it('일정 수정과 삭제는 event_id로 보낸다', async () => {
    const { client, calls } = build(200, { event_id: 'abc_1' });

    expect(await client.updateEvent('token', 'abc_1', EVENT)).toBe('UPDATED');
    expect(await client.deleteEvent('token', 'abc_1')).toBe('DELETED');

    expect(calls[0]?.url).toBe('https://kapi.kakao.com/v2/api/calendar/update/event/host');
    expect(calls[0]?.form.get('event_id')).toBe('abc_1');
    expect(calls[1]).toMatchObject({
      url: 'https://kapi.kakao.com/v2/api/calendar/delete/event?event_id=abc_1',
      method: 'DELETE',
    });
  });

  it('없는 일정(-520)은 오류가 아니라 GONE이다', async () => {
    const { client, logs } = build(400, { code: -520, msg: 'Event or calendar is not found' });

    expect(await client.updateEvent('token', 'abc_1', EVENT)).toBe('GONE');
    expect(await client.deleteEvent('token', 'abc_1')).toBe('GONE');
    expect(logs).toEqual([]);
  });

  it('동의 없음(-402)은 동의 오류로 던진다', async () => {
    const { client } = build(403, { code: -402 });

    await expect(client.createEvent('token', EVENT)).rejects.toBeInstanceOf(
      CalendarConsentRequiredError,
    );
  });

  it('그 밖의 오류는 코드만 기록하고 토큰과 일정 내용을 남기지 않는다', async () => {
    const { client, logs } = build(403, { code: -5, msg: 'secret-token 테스트 서비스' });

    await expect(client.createEvent('secret-token', EVENT)).rejects.toThrow('HTTP 403 (code -5)');
    expect(logs).toEqual([
      { event: 'kakao_calendar_failed', operation: 'create', status: 403, code: -5 },
    ]);
  });

  it('실제 카카오를 쓰는 환경에서만 만든다', () => {
    const logger = { error: () => {} };
    const options = { appEnv: 'production', appOrigin: 'https://subcut.test' };

    expect(createCalendarClient('kakao_memo', logger, options)).toBeInstanceOf(KakaoCalendarClient);
    expect(createCalendarClient('log', logger, options)).toBeUndefined();
    expect(
      createCalendarClient('kakao_memo', logger, { ...options, appEnv: 'staging' }),
    ).toBeUndefined();
    expect(createCalendarClient('kakao_memo', logger, { appEnv: 'production' })).toBeUndefined();
  });
});
