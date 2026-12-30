import type { KstDate, UtcInstant } from '../../../../shared/kst-date';
import type { CalendarPlan } from '../domain/calendar-plan';
import { PAST_STATUSES } from '../domain/trial-view';
import type { TrialStatus } from './trial-repo';

// 끝난 상태 목록은 코드 상수라 SQL에 직접 적는다
const ENDED_IN = PAST_STATUSES.map((status) => `'${status}'`).join(', ');

/** 처리 중 표시가 이보다 오래되면 멈춘 실행으로 본다. 카카오 호출 제한 시간(10초)보다 넉넉히 길다 */
const LEASE_MS = 2 * 60 * 1000;

/** `trial_calendar_events` 한 행과 비교할 기록의 현재 값 */
export interface CalendarLink {
  trialRecordId: string;
  userId: string;
  catalogItemId: string;
  /** 톡캘린더에 등록된 값 */
  status: 'CREATING' | 'REGISTERED' | 'REMOVED_BY_USER';
  eventId: string | null;
  safeEndDate: KstDate;
  startAt: UtcInstant;
  reminderMinutes: number[];
  failures: number;
  /** 기록의 현재 값 */
  recordStatus: TrialStatus;
  recordSafeEndDate: KstDate;
}

const SELECT_LINK = `
  SELECT c.trial_record_id AS trialRecordId, r.user_id AS userId, r.catalog_item_id AS catalogItemId,
         c.status, c.event_id AS eventId, c.safe_end_date AS safeEndDate, c.start_at AS startAt,
         c.reminder_minutes AS reminderMinutes, c.failures,
         r.status AS recordStatus, r.safe_end_date AS recordSafeEndDate
    FROM trial_calendar_events c JOIN trial_records r ON r.id = c.trial_record_id`;

export async function findCalendarLink(
  db: D1Database,
  trialRecordId: string,
): Promise<CalendarLink | undefined> {
  const row = await db
    .prepare(`${SELECT_LINK} WHERE c.trial_record_id = ?`)
    .bind(trialRecordId)
    .first<Omit<CalendarLink, 'reminderMinutes'> & { reminderMinutes: string }>();
  return row === null
    ? undefined
    : { ...row, reminderMinutes: JSON.parse(row.reminderMinutes) as number[] };
}

/** 등록된 일정이 기록과 어긋난 기록 ID. 자주 실패한 것은 쉬었다가, `maxFailures`에 닿으면 그만둔다 */
export async function listOutOfSyncIds(
  db: D1Database,
  now: UtcInstant,
  { limit, maxFailures }: { limit: number; maxFailures: number },
): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT c.trial_record_id AS id
         FROM trial_calendar_events c JOIN trial_records r ON r.id = c.trial_record_id
        WHERE c.status = 'REGISTERED' AND c.failures < ?
          AND (c.next_attempt_at IS NULL OR c.next_attempt_at <= ?)
          AND (r.status IN (${ENDED_IN})
               OR (r.status IN ('TRACKING', 'CANCEL_ATTEMPTED')
                   AND r.safe_end_date <> c.safe_end_date))
        ORDER BY c.next_attempt_at, r.safe_end_date
        LIMIT ?`,
    )
    .bind(maxFailures, now, limit)
    .all<{ id: string }>();
  return results.map((row) => row.id);
}

const leaseExpiry = (now: UtcInstant) => new Date(Date.parse(now) - LEASE_MS).toISOString();

/**
 * 새 일정을 만들 자리를 잡는다. 두 번 누르거나 두 화면에서 눌러도 한 요청만 `true`를 받는다.
 * 사용자가 톡캘린더에서 지운 일정은 사용자가 다시 켤 때만 새로 만든다.
 */
export async function claimCreation(
  db: D1Database,
  trialRecordId: string,
  safeEndDate: KstDate,
  plan: CalendarPlan,
  now: UtcInstant,
): Promise<boolean> {
  const result = await db
    .prepare(
      `INSERT INTO trial_calendar_events
         (trial_record_id, status, safe_end_date, start_at, reminder_minutes, leased_at)
       VALUES (?, 'CREATING', ?, ?, ?, ?)
       ON CONFLICT (trial_record_id) DO UPDATE
         SET status = 'CREATING', event_id = NULL, safe_end_date = excluded.safe_end_date,
             start_at = excluded.start_at, reminder_minutes = excluded.reminder_minutes,
             leased_at = excluded.leased_at, failures = 0, next_attempt_at = NULL
       WHERE trial_calendar_events.status = 'REMOVED_BY_USER'
          OR (trial_calendar_events.status = 'CREATING' AND trial_calendar_events.leased_at < ?)`,
    )
    .bind(
      trialRecordId,
      safeEndDate,
      plan.startAt,
      JSON.stringify(plan.reminderMinutes),
      now,
      leaseExpiry(now),
    )
    .run();
  return result.meta.changes === 1;
}

/** 만든 일정의 ID를 저장한다. 그 사이 자리를 잃었으면 `false`다 */
export async function finishCreation(
  db: D1Database,
  trialRecordId: string,
  eventId: string,
  claimedAt: UtcInstant,
): Promise<boolean> {
  const result = await db
    .prepare(
      `UPDATE trial_calendar_events SET status = 'REGISTERED', event_id = ?, leased_at = NULL
        WHERE trial_record_id = ? AND status = 'CREATING' AND leased_at = ?`,
    )
    .bind(eventId, trialRecordId, claimedAt)
    .run();
  return result.meta.changes === 1;
}

export async function abandonCreation(
  db: D1Database,
  trialRecordId: string,
  claimedAt: UtcInstant,
): Promise<void> {
  await db
    .prepare(
      `DELETE FROM trial_calendar_events
        WHERE trial_record_id = ? AND status = 'CREATING' AND leased_at = ?`,
    )
    .bind(trialRecordId, claimedAt)
    .run();
}

/** 등록된 일정을 고치거나 지울 차례를 잡는다. 다른 실행이 처리 중이면 `false`다 */
export async function claimSync(
  db: D1Database,
  trialRecordId: string,
  now: UtcInstant,
): Promise<boolean> {
  const result = await db
    .prepare(
      `UPDATE trial_calendar_events SET leased_at = ?
        WHERE trial_record_id = ? AND status = 'REGISTERED'
          AND (leased_at IS NULL OR leased_at < ?)`,
    )
    .bind(now, trialRecordId, leaseExpiry(now))
    .run();
  return result.meta.changes === 1;
}

export async function finishUpdate(
  db: D1Database,
  trialRecordId: string,
  safeEndDate: KstDate,
  plan: CalendarPlan,
): Promise<void> {
  await db
    .prepare(
      `UPDATE trial_calendar_events
          SET safe_end_date = ?, start_at = ?, reminder_minutes = ?,
              leased_at = NULL, failures = 0, next_attempt_at = NULL
        WHERE trial_record_id = ? AND status = 'REGISTERED'`,
    )
    .bind(safeEndDate, plan.startAt, JSON.stringify(plan.reminderMinutes), trialRecordId)
    .run();
}

export async function markRemovedByUser(db: D1Database, trialRecordId: string): Promise<void> {
  await db
    .prepare(
      `UPDATE trial_calendar_events
          SET status = 'REMOVED_BY_USER', event_id = NULL, leased_at = NULL
        WHERE trial_record_id = ? AND status = 'REGISTERED'`,
    )
    .bind(trialRecordId)
    .run();
}

export async function deleteCalendarLink(db: D1Database, trialRecordId: string): Promise<void> {
  await db
    .prepare('DELETE FROM trial_calendar_events WHERE trial_record_id = ?')
    .bind(trialRecordId)
    .run();
}

export async function recordSyncFailure(
  db: D1Database,
  trialRecordId: string,
  nextAttemptAt: UtcInstant,
): Promise<void> {
  await db
    .prepare(
      `UPDATE trial_calendar_events
          SET leased_at = NULL, failures = failures + 1, next_attempt_at = ?
        WHERE trial_record_id = ?`,
    )
    .bind(nextAttemptAt, trialRecordId)
    .run();
}
