import type { components } from '../../../../shared/api-types';
import { toUtcInstant, type KstDate, type UtcInstant } from '../../../../shared/kst-date';
import { DomainError } from '../../../platform/errors';
import { CalendarConsentRequiredError, type CalendarClient } from '../../../ports/calendar-client';
import type { TrialTrackingDeps } from '../deps';
import { planCalendarEvent, upcomingReminders, type CalendarPlan } from '../domain/calendar-plan';
import { isTerminal } from '../domain/transitions';
import {
  abandonCreation,
  claimCreation,
  claimSync,
  deleteCalendarLink,
  findCalendarLink,
  finishCreation,
  finishUpdate,
  listOutOfSyncIds,
  markRemovedByUser,
  recordSyncFailure,
  type CalendarLink,
} from '../infra/calendar-repo';
import { readSendTime } from '../infra/notification-repo';
import type { TrialStatus } from '../infra/trial-repo';
import { conflict, loadOwned, type TrialRecordRef } from './trial-command-support';

// 톡캘린더 알림 (SPEC §26, 스토리 69). 만들기는 사용자가 누른 요청 안에서만 하고 저절로 다시 만들지 않는다.
// 카카오의 '만들기'는 같은 요청을 구분하지 못해, 자동으로 재시도하면 일정이 두 개 생길 수 있기 때문이다.
// 고치기와 지우기는 여러 번 해도 결과가 같으므로 응답 뒤에 반영하고, 실패하면 Cron이 다시 시도한다.

export type TrialCalendarView = components['schemas']['TrialCalendar'];

/** Cron 1회가 고치거나 지울 일정 수. 하나에 외부 호출이 2회(토큰 갱신, 일정)이고 알림 발송과 한도를 나눠 쓴다 */
const SYNC_LIMIT = 5;
/** 첫 재시도까지 10분, 이후 두 배씩 늘린다. 8번 실패하면(이틀쯤) 그만두고 사용자가 다시 누를 때 시도한다 */
const MAX_FAILURES = 8;
const RETRY_BASE_MS = 10 * 60 * 1000;
/** 반영하는 사이 날짜가 또 바뀐 경우에 이어서 맞추는 횟수 */
const MAX_PASSES = 3;

const canUseCalendar = (status: TrialStatus) =>
  status === 'TRACKING' || status === 'CANCEL_ATTEMPTED';

function isOutOfSync(link: CalendarLink): boolean {
  if (link.status !== 'REGISTERED') return false;
  if (isTerminal(link.recordStatus)) return true;
  return canUseCalendar(link.recordStatus) && link.safeEndDate !== link.recordSafeEndDate;
}

async function planFor(deps: TrialTrackingDeps, safeEndDate: KstDate, now: UtcInstant) {
  return planCalendarEvent(safeEndDate, await readSendTime(deps.db), now);
}

/** 저장된 상태만 읽는다. 카카오를 부르지 않는다 */
export async function getTrialCalendar(
  deps: TrialTrackingDeps,
  ref: TrialRecordRef,
): Promise<TrialCalendarView> {
  const record = await loadOwned(deps, ref);
  if (deps.calendar === undefined) return { state: 'UNAVAILABLE', remindAt: [] };
  const now = toUtcInstant(deps.clock.now());
  const link = await findCalendarLink(deps.db, record.id);
  const plan = await planFor(deps, record.safeEndDate, now);

  if (link !== undefined && isOutOfSync(link)) {
    return {
      state: 'OUT_OF_SYNC',
      remindAt: isTerminal(record.status) ? [] : upcomingReminders(plan, now),
    };
  }
  if (!canUseCalendar(record.status)) return { state: 'UNAVAILABLE', remindAt: [] };
  if (link?.status === 'REGISTERED') {
    return { state: 'REGISTERED', remindAt: upcomingReminders(link, now) };
  }
  if (plan.startAt <= now) return { state: 'UNAVAILABLE', remindAt: [] };
  return {
    state: link?.status === 'REMOVED_BY_USER' ? 'REMOVED_BY_USER' : 'AVAILABLE',
    remindAt: upcomingReminders(plan, now),
  };
}

/** '톡캘린더로 알림 받기'. 이미 켰으면 새로 만들지 않고, 기록과 어긋나 있으면 지금 맞춘다 */
export async function registerTrialCalendar(
  deps: TrialTrackingDeps,
  ref: TrialRecordRef,
): Promise<TrialCalendarView> {
  const calendar = requireCalendar(deps);
  const record = await loadOwned(deps, ref);
  const link = await findCalendarLink(deps.db, record.id);
  if (link?.status === 'REGISTERED') {
    if (isOutOfSync(link)) await userFacing(() => syncOne(deps, calendar, record.id));
    return getTrialCalendar(deps, ref);
  }

  if (!canUseCalendar(record.status)) {
    throw new DomainError('INVALID_TRANSITION', '진행 중인 체험만 톡캘린더 알림을 켤 수 있습니다');
  }
  const now = toUtcInstant(deps.clock.now());
  const plan = await planFor(deps, record.safeEndDate, now);
  if (plan.startAt <= now) {
    throw new DomainError('TRIAL_ALREADY_ENDED', '알림을 넣을 시각이 이미 지났습니다');
  }
  const terms = await deps.catalog.getTrackingTerms(record.catalogItemId);
  const accessToken = await userFacing(() => requireToken(deps, record.userId));
  if (!(await claimCreation(deps.db, record.id, record.safeEndDate, plan, now))) {
    // 두 번 눌러 먼저 온 요청이 처리 중이거나 방금 끝났다
    const latest = await findCalendarLink(deps.db, record.id);
    if (latest?.status !== 'REGISTERED') throw conflict();
    return getTrialCalendar(deps, ref);
  }

  let eventId: string;
  try {
    ({ eventId } = await userFacing(() =>
      calendar.createEvent(accessToken, eventInput(record.id, terms.name, plan)),
    ));
  } catch (e) {
    await abandonCreation(deps.db, record.id, now);
    throw e;
  }
  await saveOrUndo(deps, calendar, { recordId: record.id, eventId, accessToken, claimedAt: now });

  // 만드는 사이 날짜를 고치거나 해지를 마쳤으면 이어서 맞춘다. 실패해도 등록은 끝났고 Cron이 다시 시도한다
  await syncOne(deps, calendar, record.id).catch(() => undefined);
  return getTrialCalendar(deps, ref);
}

/** ID를 저장하지 못하면 나중에 고치거나 지울 수 없는 일정이 남으므로 방금 만든 일정을 되돌린다 */
async function saveOrUndo(
  deps: TrialTrackingDeps,
  calendar: CalendarClient,
  created: { recordId: string; eventId: string; accessToken: string; claimedAt: UtcInstant },
): Promise<void> {
  const { recordId, eventId, accessToken, claimedAt } = created;
  const saved = await finishCreation(deps.db, recordId, eventId, claimedAt).catch(() => false);
  if (saved) return;
  await calendar.deleteEvent(accessToken, eventId).catch(() => undefined);
  throw conflict();
}

/** '알림 끄기'. 톡캘린더의 일정을 지운다. 켠 적이 없어도 성공한다 */
export async function removeTrialCalendar(
  deps: TrialTrackingDeps,
  ref: TrialRecordRef,
): Promise<TrialCalendarView> {
  const calendar = requireCalendar(deps);
  const record = await loadOwned(deps, ref);
  const link = await findCalendarLink(deps.db, record.id);
  if (link?.status === 'CREATING') throw conflict();
  if (link?.status === 'REGISTERED') {
    await userFacing(async () => {
      const accessToken = await requireToken(deps, record.userId);
      await calendar.deleteEvent(accessToken, eventIdOf(link));
    });
  }
  if (link !== undefined) await deleteCalendarLink(deps.db, record.id);
  return getTrialCalendar(deps, ref);
}

export interface SyncCalendarsCommand {
  /** 이 기록만 맞춘다. 생략하면 어긋난 일정을 정해진 수만큼 처리한다(Cron) */
  trialRecordId?: string;
}

export interface SyncCalendarsResult {
  synced: number;
  failed: number;
}

/** 기록의 바뀐 날짜와 상태를 톡캘린더에 반영한다. 한 건의 실패가 나머지를 막지 않는다 */
export async function syncTrialCalendars(
  deps: TrialTrackingDeps,
  { trialRecordId }: SyncCalendarsCommand = {},
): Promise<SyncCalendarsResult> {
  const result: SyncCalendarsResult = { synced: 0, failed: 0 };
  const { calendar } = deps;
  if (calendar === undefined) return result;
  const ids =
    trialRecordId !== undefined
      ? [trialRecordId]
      : await listOutOfSyncIds(deps.db, toUtcInstant(deps.clock.now()), {
          limit: SYNC_LIMIT,
          maxFailures: MAX_FAILURES,
        });
  for (const id of ids) {
    try {
      if (await syncOne(deps, calendar, id)) result.synced += 1;
    } catch {
      // 이유는 어댑터가 기록하고 다음 시도 시각은 저장돼 있다
      result.failed += 1;
    }
  }
  return result;
}

/**
 * 한 기록의 일정을 기록에 맞춘다. 끝난 기록이면 지우고, 날짜가 다르면 고친다. 맞출 것이 없거나 다른 실행이
 * 처리 중이면 `false`다. 실패하면 다음 시도 시각을 저장하고 던진다.
 */
async function syncOne(
  deps: TrialTrackingDeps,
  calendar: CalendarClient,
  trialRecordId: string,
): Promise<boolean> {
  let changed = false;
  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    const before = await findCalendarLink(deps.db, trialRecordId);
    if (before === undefined || !isOutOfSync(before)) return changed;
    const now = toUtcInstant(deps.clock.now());
    if (!(await claimSync(deps.db, trialRecordId, now))) return changed;
    // 차례를 잡은 뒤의 값으로 반영한다. 잡기 전에 읽은 날짜는 그 사이 옛것이 됐을 수 있다
    const link = (await findCalendarLink(deps.db, trialRecordId)) ?? before;
    try {
      await applyToCalendar(deps, calendar, link, now);
    } catch (e) {
      const waitMs = RETRY_BASE_MS * 2 ** link.failures;
      await recordSyncFailure(
        deps.db,
        trialRecordId,
        toUtcInstant(new Date(Date.parse(now) + waitMs)),
      );
      throw e;
    }
    changed = true;
  }
  return changed;
}

async function applyToCalendar(
  deps: TrialTrackingDeps,
  calendar: CalendarClient,
  link: CalendarLink,
  now: UtcInstant,
): Promise<void> {
  const accessToken = await requireToken(deps, link.userId);
  if (isTerminal(link.recordStatus)) {
    await calendar.deleteEvent(accessToken, eventIdOf(link));
    await deleteCalendarLink(deps.db, link.trialRecordId);
    return;
  }
  const plan = await planFor(deps, link.recordSafeEndDate, now);
  const terms = await deps.catalog.getTrackingTerms(link.catalogItemId);
  const outcome = await calendar.updateEvent(
    accessToken,
    eventIdOf(link),
    eventInput(link.trialRecordId, terms.name, plan),
  );
  if (outcome === 'GONE') await markRemovedByUser(deps.db, link.trialRecordId);
  else await finishUpdate(deps.db, link.trialRecordId, link.recordSafeEndDate, plan);
}

const eventInput = (trialRecordId: string, catalogItemName: string, plan: CalendarPlan) => ({
  catalogItemName,
  link: `/bridge/${trialRecordId}`,
  ...plan,
});

function eventIdOf(link: CalendarLink): string {
  if (link.eventId === null) throw new Error('등록된 톡캘린더 일정에 ID가 없습니다');
  return link.eventId;
}

function requireCalendar(deps: TrialTrackingDeps): CalendarClient {
  if (deps.calendar === undefined) {
    throw new DomainError('SERVICE_UNAVAILABLE', '지금은 톡캘린더 알림을 쓸 수 없습니다');
  }
  return deps.calendar;
}

async function requireToken(deps: TrialTrackingDeps, userId: string): Promise<string> {
  const token = await deps.identity.getKakaoCalendarAccessToken(userId);
  if (token === null) throw new CalendarConsentRequiredError();
  return token;
}

/** 사용자가 기다리는 요청에서 난 카카오 오류를 화면이 구분할 수 있는 오류로 바꾼다 */
async function userFacing<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof DomainError) throw e;
    if (e instanceof CalendarConsentRequiredError) {
      throw new DomainError('CALENDAR_CONSENT_REQUIRED', '톡캘린더 동의가 필요합니다');
    }
    throw new DomainError(
      'SERVICE_UNAVAILABLE',
      '톡캘린더에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요',
    );
  }
}
