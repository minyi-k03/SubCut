import type { UtcInstant } from '../../shared/kst-date';

/** 사용자의 캘린더에 넣을 해지 마감일 일정. 문구는 어댑터가 만들며 정보성 내용만 담는다 (SPEC §26) */
export interface CalendarEventInput {
  catalogItemName: string;
  /** 기록 ID만 담은 구독컷 내부 경로 (ADR-0001) */
  link: string;
  startAt: UtcInstant;
  endAt: UtcInstant;
  /** 시작 몇 분 전에 알릴지. 1개 또는 2개 */
  reminderMinutes: readonly number[];
}

/** 사용자가 캘린더 권한에 동의하지 않았거나 동의를 철회했다. 다시 동의받기 전에는 재시도해도 소용없다 */
export class CalendarConsentRequiredError extends Error {
  constructor(message = '캘린더 동의가 없습니다') {
    super(message);
    this.name = 'CalendarConsentRequiredError';
  }
}

/** 외부 캘린더(톡캘린더). 실패하면 던지고 재시도는 호출한 쪽이 맡는다 */
export interface CalendarClient {
  createEvent(accessToken: string, event: CalendarEventInput): Promise<{ eventId: string }>;
  /** `GONE`이면 사용자가 캘린더에서 이미 지운 일정이다 */
  updateEvent(
    accessToken: string,
    eventId: string,
    event: CalendarEventInput,
  ): Promise<'UPDATED' | 'GONE'>;
  deleteEvent(accessToken: string, eventId: string): Promise<'DELETED' | 'GONE'>;
}
