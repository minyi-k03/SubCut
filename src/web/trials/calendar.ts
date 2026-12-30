import type { components } from '../../shared/api-types';
import { kstDateOf, type UtcInstant } from '../../shared/kst-date';
import type { ApiError } from '../api/response';
import { shortDate } from '../ui/date-label';

export type TrialCalendar = components['schemas']['TrialCalendar'];

/** 동의 화면에서 돌아온 결과를 담는 쿼리. 값은 여기와 서버의 `/auth/kakao/callback`이 붙인다 */
export const CALENDAR_PARAM = 'calendar';
export const CONSENTED = 'consented';

export type CalendarPanelView = {
  text: string;
  action: { label: string; kind: 'register' | 'remove'; quiet: boolean };
};

/** 톡캘린더 알림 칸에 보일 문장과 버튼. 켤 수 없는 기록이면 칸을 그리지 않는다 */
export function calendarPanel(
  { state, remindAt }: TrialCalendar,
  ended: boolean,
): CalendarPanelView | null {
  const turnOn = { label: '톡캘린더로 알림 받기', kind: 'register', quiet: false } as const;
  const retry = { label: '다시 반영하기', kind: 'register', quiet: true } as const;
  switch (state) {
    case 'UNAVAILABLE':
      return null;
    case 'AVAILABLE':
      return {
        text: `내 톡캘린더에 해지 마감일을 넣고 ${remindText(remindAt)}에 카카오톡으로 알려 드려요.`,
        action: turnOn,
      };
    case 'REMOVED_BY_USER':
      return {
        text: `톡캘린더에서 일정을 지우셨어요. 다시 켜면 ${remindText(remindAt)}에 알려 드려요.`,
        action: turnOn,
      };
    case 'REGISTERED':
      return {
        text:
          remindAt.length > 0
            ? `톡캘린더에 해지 마감일을 넣었어요. ${remindText(remindAt)}에 알려 드려요.`
            : '톡캘린더에 해지 마감일을 넣었고, 예정된 알림 시각은 모두 지났어요.',
        action: { label: '톡캘린더 알림 끄기', kind: 'remove', quiet: true },
      };
    case 'OUT_OF_SYNC':
      return {
        text: ended
          ? '톡캘린더에 넣어 둔 일정을 지우고 있어요.'
          : '바뀐 날짜를 톡캘린더에 반영하고 있어요.',
        action: retry,
      };
  }
}

/** `12/01 화, 12/03 목 오전 10시`. 알림은 모두 같은 시각에 울린다 */
export function remindText(remindAt: readonly string[]): string {
  const days = remindAt.map((at) => shortDate(kstDateOf(at as UtcInstant))).join(', ');
  const first = remindAt[0];
  return first === undefined ? days : `${days} ${kstClock(first)}`;
}

function kstClock(instant: string): string {
  const kst = new Date(Date.parse(instant) + 9 * 60 * 60 * 1000);
  const hour = kst.getUTCHours();
  const minute = kst.getUTCMinutes();
  const label = `${hour < 12 ? '오전' : '오후'} ${hour % 12 === 0 ? 12 : hour % 12}시`;
  return minute === 0 ? label : `${label} ${minute}분`;
}

/** 톡캘린더 추가 동의 화면으로 가는 주소. 돌아오면 이어서 등록한다 */
export function calendarConsentPath(trialRecordId: string): string {
  const returnTo = `/trials/${encodeURIComponent(trialRecordId)}?${CALENDAR_PARAM}=${CONSENTED}`;
  return `/auth/kakao/calendar?${new URLSearchParams({ returnTo }).toString()}`;
}

export type CalendarNotice = { title: string; detail: string };

const NOT_CONSENTED: CalendarNotice = {
  title: '톡캘린더 동의를 받지 못했어요',
  detail: '동의하지 않아도 구독컷은 그대로 쓸 수 있어요. 알림을 받으려면 다시 눌러 동의해 주세요.',
};
const NOT_CONNECTED: CalendarNotice = {
  title: '톡캘린더에 연결하지 못했어요',
  detail: '잠시 뒤 다시 눌러 주세요.',
};

/** 동의 화면에서 오류로 돌아왔을 때의 안내 */
export function consentReturnNotice(param: string | null): CalendarNotice | null {
  if (param === 'access_denied') return NOT_CONSENTED;
  return param === 'failed' ? NOT_CONNECTED : null;
}

export function calendarErrorNotice(error: ApiError): CalendarNotice {
  switch (error.code) {
    case 'CALENDAR_CONSENT_REQUIRED':
      return NOT_CONSENTED;
    case 'CONFLICT':
      return { title: '이미 처리하고 있어요', detail: '잠시 뒤 상태를 다시 확인해 주세요.' };
    case 'INVALID_TRANSITION':
    case 'TRIAL_ALREADY_ENDED':
      return {
        title: '지금은 알림을 켤 수 없어요',
        detail: '체험이 끝났거나 알릴 시각이 지났어요.',
      };
    default:
      return NOT_CONNECTED;
  }
}
