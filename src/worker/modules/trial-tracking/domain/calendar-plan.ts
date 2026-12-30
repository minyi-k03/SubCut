import {
  addDays,
  kstAt,
  toUtcInstant,
  type KstDate,
  type UtcInstant,
} from '../../../../shared/kst-date';

// 톡캘린더 일정 계획: 안전 만료일 하나에 일정 하나, 미리 알림 최대 2개 (SPEC §26)

const MINUTE_MS = 60 * 1000;
const DAY_MINUTES = 24 * 60;
const EVENT_MINUTES = 30;
/** 톡캘린더는 시각과 미리 알림을 5분 단위로만 받는다 */
const STEP_MS = 5 * MINUTE_MS;
const REMINDER_DAYS = [3, 1] as const;

export interface CalendarPlan {
  startAt: UtcInstant;
  endAt: UtcInstant;
  reminderMinutes: number[];
}

/**
 * 안전 만료일의 기본 발송 시각에 일정을 두고 3일 전·1일 전에 알린다. 이미 지난 알림은 빼고, 둘 다 지났으면
 * 일정 시각에 한 번 알린다. 빈 목록을 보내면 카카오가 사용자의 캘린더 기본 알림을 대신 넣으므로 비우지 않는다.
 */
export function planCalendarEvent(
  safeEndDate: KstDate,
  sendTime: string,
  now: UtcInstant,
): CalendarPlan {
  const startMs = Math.floor(Date.parse(kstAt(safeEndDate, sendTime)) / STEP_MS) * STEP_MS;
  const future = REMINDER_DAYS.filter((days) => kstAt(addDays(safeEndDate, -days), sendTime) > now);
  return {
    startAt: instant(startMs),
    endAt: instant(startMs + EVENT_MINUTES * MINUTE_MS),
    reminderMinutes: future.length > 0 ? future.map((days) => days * DAY_MINUTES) : [0],
  };
}

/** 아직 울리지 않은 미리 알림 시각 (이른 순) */
export function upcomingReminders(
  { startAt, reminderMinutes }: Pick<CalendarPlan, 'startAt' | 'reminderMinutes'>,
  now: UtcInstant,
): UtcInstant[] {
  return reminderMinutes
    .map((minutes) => instant(Date.parse(startAt) - minutes * MINUTE_MS))
    .filter((at) => at > now)
    .sort();
}

const instant = (ms: number) => toUtcInstant(new Date(ms));
