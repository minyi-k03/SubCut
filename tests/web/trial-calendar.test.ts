import { describe, expect, it } from 'vitest';
import {
  calendarConsentPath,
  calendarErrorNotice,
  calendarPanel,
  consentReturnNotice,
  remindText,
} from '../../src/web/trials/calendar';

const D3 = '2026-12-01T01:00:00.000Z';
const D1 = '2026-12-03T01:00:00.000Z';

describe('톡캘린더 알림 칸 [S69][V-25]', () => {
  it('켜기 전에는 언제 알려 주는지 말하고 켜는 버튼을 둔다', () => {
    const view = calendarPanel({ state: 'AVAILABLE', remindAt: [D3, D1] }, false);

    expect(view?.text).toContain('12/01 화, 12/03 목 오전 10시');
    expect(view?.action).toMatchObject({ label: '톡캘린더로 알림 받기', kind: 'register' });
  });

  it('켠 뒤에는 끄는 버튼만 둔다', () => {
    const view = calendarPanel({ state: 'REGISTERED', remindAt: [D1] }, false);

    expect(view?.text).toContain('12/03 목 오전 10시');
    expect(view?.action.kind).toBe('remove');
  });

  it('남은 알림이 없으면 알려 주겠다고 말하지 않는다', () => {
    expect(calendarPanel({ state: 'REGISTERED', remindAt: [] }, false)?.text).toContain('지났어요');
  });

  it('켤 수 없는 기록에는 칸을 그리지 않는다', () => {
    expect(calendarPanel({ state: 'UNAVAILABLE', remindAt: [] }, true)).toBeNull();
  });

  it('반영이 덜 됐으면 끝난 체험과 날짜 변경을 구분해 말하고 다시 시도할 수 있다', () => {
    const outOfSync = { state: 'OUT_OF_SYNC', remindAt: [] } as const;

    expect(calendarPanel({ ...outOfSync, remindAt: [] }, true)?.text).toContain('지우고');
    expect(calendarPanel({ ...outOfSync, remindAt: [] }, false)?.text).toContain('바뀐 날짜');
    expect(calendarPanel({ ...outOfSync, remindAt: [] }, false)?.action.kind).toBe('register');
  });

  it.each([
    ['2026-12-01T01:00:00.000Z', '12/01 화 오전 10시'],
    ['2026-11-30T15:00:00.000Z', '12/01 화 오전 12시'],
    ['2026-12-01T03:30:00.000Z', '12/01 화 오후 12시 30분'],
  ])('%s은 한국 시각 %s로 보인다', (at, label) => {
    expect(remindText([at])).toBe(label);
  });

  it('동의 화면 주소에는 이 체험으로 돌아와 이어서 등록할 경로를 담는다', () => {
    const url = new URL(calendarConsentPath('tr_1'), 'https://subcut.test');

    expect(url.pathname).toBe('/auth/kakao/calendar');
    expect(url.searchParams.get('returnTo')).toBe('/trials/tr_1?calendar=consented');
  });

  it('동의를 거절해도 서비스를 쓸 수 있다고 알린다', () => {
    expect(consentReturnNotice('access_denied')?.detail).toContain('그대로 쓸 수 있어요');
    expect(consentReturnNotice('failed')?.title).toContain('연결하지 못했어요');
    expect(consentReturnNotice('consented')).toBeNull();
    expect(consentReturnNotice(null)).toBeNull();
  });

  it('오류를 구분해 안내한다', () => {
    const notice = (code: Parameters<typeof calendarErrorNotice>[0]['code']) =>
      calendarErrorNotice({ status: 0, code, title: '' }).title;

    expect(notice('CALENDAR_CONSENT_REQUIRED')).toContain('동의');
    expect(notice('SERVICE_UNAVAILABLE')).toContain('연결하지 못했어요');
    expect(notice('TRIAL_ALREADY_ENDED')).toContain('켤 수 없어요');
    expect(notice('CONFLICT')).toContain('처리하고 있어요');
  });
});
