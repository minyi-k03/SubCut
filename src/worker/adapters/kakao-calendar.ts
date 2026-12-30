import type { Logger } from '../http/logger';
import type { NotificationMode } from '../platform/notification-mode';
import {
  CalendarConsentRequiredError,
  type CalendarClient,
  type CalendarEventInput,
} from '../ports/calendar-client';
import { parseAppOrigin } from './kakao-memo';

const BASE_URL = 'https://kapi.kakao.com/v2/api/calendar';
/** 카카오 오류 코드: 동의하지 않은 동의 항목 (`talk_calendar`) */
const INSUFFICIENT_SCOPES = -402;
/** 카카오 오류 코드: 없는 일정 또는 캘린더 */
const EVENT_NOT_FOUND = -520;
const MAX_TITLE_LENGTH = 50;
const TITLE_SUFFIX = ' 해지 마감일';
const TIMEOUT_MS = 10_000;

interface Options {
  /** 일정 설명에 넣을 링크의 도메인 */
  appOrigin: string;
  logger: Pick<Logger, 'error'>;
  fetch?: typeof fetch;
}

/**
 * 톡캘린더 REST API 어댑터 (SPEC §26). 사용자 본인의 기본 캘린더에 일정을 만들고 고치고 지운다.
 * https://developers.kakao.com/docs/latest/ko/talkcalendar/rest-api
 * 오류와 로그에는 상태 코드와 카카오 오류 코드만 담는다. 토큰·일정 내용은 남기지 않는다 (AGENTS §6).
 */
export class KakaoCalendarClient implements CalendarClient {
  private readonly appOrigin: string;
  private readonly logger: Pick<Logger, 'error'>;
  private readonly fetchImpl: typeof fetch;

  constructor({ appOrigin, logger, fetch: fetchImpl }: Options) {
    const origin = parseAppOrigin(appOrigin);
    if (origin === null) throw new Error('톡캘린더 앱 주소가 올바른 origin이 아닙니다');
    this.appOrigin = origin;
    this.logger = logger;
    // 전역 fetch를 필드에 담아 this.fetchImpl()로 부르면 Workers에서 "Illegal invocation"이 난다
    this.fetchImpl = fetchImpl ?? ((input, init) => fetch(input, init));
  }

  async createEvent(accessToken: string, event: CalendarEventInput): Promise<{ eventId: string }> {
    const res = await this.post(accessToken, '/create/event', { event: this.toEventJson(event) });
    if (!res.ok) throw await this.failure('create', res);
    const body = (await res.json().catch(() => null)) as { event_id?: unknown } | null;
    if (typeof body?.event_id !== 'string' || body.event_id === '') {
      throw new Error('톡캘린더 등록 응답에 event_id가 없습니다');
    }
    return { eventId: body.event_id };
  }

  async updateEvent(
    accessToken: string,
    eventId: string,
    event: CalendarEventInput,
  ): Promise<'UPDATED' | 'GONE'> {
    const res = await this.post(accessToken, '/update/event/host', {
      event_id: eventId,
      event: this.toEventJson(event),
    });
    return this.outcome('update', res, 'UPDATED');
  }

  async deleteEvent(accessToken: string, eventId: string): Promise<'DELETED' | 'GONE'> {
    const res = await this.fetchImpl(
      `${BASE_URL}/delete/event?${new URLSearchParams({ event_id: eventId }).toString()}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
    return this.outcome('delete', res, 'DELETED');
  }

  private post(accessToken: string, path: string, form: Record<string, string>) {
    return this.fetchImpl(`${BASE_URL}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8',
      },
      body: new URLSearchParams(form).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  }

  private toEventJson(event: CalendarEventInput): string {
    return JSON.stringify({
      title: eventTitle(event.catalogItemName),
      time: {
        start_at: toKakaoTime(event.startAt),
        end_at: toKakaoTime(event.endAt),
        time_zone: 'Asia/Seoul',
        all_day: false,
      },
      description: `안전하게 해지할 수 있는 마지막 날이에요.\n구독컷에서 확인하기: ${this.appOrigin}${event.link}`,
      reminders: event.reminderMinutes,
    });
  }

  private async outcome<T>(operation: string, res: Response, success: T): Promise<T | 'GONE'> {
    if (res.ok) {
      // 본문을 읽어 연결을 놓아 준다
      await res.text().catch(() => '');
      return success;
    }
    const code = await kakaoErrorCode(res);
    if (code === EVENT_NOT_FOUND) return 'GONE';
    throw this.toError(operation, res.status, code);
  }

  private async failure(operation: string, res: Response): Promise<Error> {
    return this.toError(operation, res.status, await kakaoErrorCode(res));
  }

  private toError(operation: string, status: number, code: number | undefined): Error {
    this.logger.error('kakao_calendar_failed', { operation, status, code });
    if (code === INSUFFICIENT_SCOPES) return new CalendarConsentRequiredError();
    return new Error(`톡캘린더 ${operation} 실패: HTTP ${status} (code ${code ?? '없음'})`);
  }
}

/** 제목은 50자까지다. 이름이 길면 이름만 말줄임하고 '해지 마감일'은 줄이지 않는다 */
function eventTitle(name: string): string {
  if (name.length + TITLE_SUFFIX.length <= MAX_TITLE_LENGTH) return name + TITLE_SUFFIX;
  let short = '';
  for (const char of name) {
    if (short.length + char.length + 1 + TITLE_SUFFIX.length > MAX_TITLE_LENGTH) break;
    short += char;
  }
  return `${short}…${TITLE_SUFFIX}`;
}

/** 카카오 문서의 예시 형식(`2026-12-30T01:00:00Z`)에 맞춰 밀리초를 뺀다 */
const toKakaoTime = (instant: string) => instant.replace(/\.\d{3}Z$/, 'Z');

async function kakaoErrorCode(res: Response): Promise<number | undefined> {
  const body = (await res.json().catch(() => null)) as { code?: unknown } | null;
  return typeof body?.code === 'number' ? body.code : undefined;
}

/**
 * 실제 카카오를 부르는 환경(`kakao_memo`, staging 제외)에서만 만든다. 그 밖에는 `undefined`이고
 * 화면에 톡캘린더 버튼이 나오지 않는다. 설정 오류가 전체 API를 멈추지 않게 던지지 않는다.
 */
export function createCalendarClient(
  mode: NotificationMode,
  logger: Pick<Logger, 'error'>,
  { appEnv, appOrigin }: { appEnv?: string; appOrigin?: string } = {},
): CalendarClient | undefined {
  if (mode !== 'kakao_memo' || appEnv === 'staging') return undefined;
  const origin = appOrigin === undefined ? null : parseAppOrigin(appOrigin);
  return origin === null ? undefined : new KakaoCalendarClient({ appOrigin: origin, logger });
}
