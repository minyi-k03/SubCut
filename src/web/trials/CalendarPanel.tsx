import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { toApiError } from '../api/client';
import buttons from '../ui/buttons.module.css';
import { ErrorNotice } from '../ui/ErrorNotice';
import { useCalendarCommand, useTrialCalendar, type TrialRecordView } from './api';
import {
  CALENDAR_PARAM,
  CONSENTED,
  calendarConsentPath,
  calendarErrorNotice,
  calendarPanel,
  consentReturnNotice,
  type CalendarNotice,
} from './calendar';
import styles from './CalendarPanel.module.css';

/**
 * 톡캘린더 알림 켜기·끄기 (SPEC §26, 스토리 69). 동의가 없으면 카카오 동의 화면에 다녀와 이어서 등록한다.
 * 상태를 읽지 못하면 그리지 않는다. 체험 상세의 나머지는 이 칸 없이도 쓸 수 있다.
 */
export function CalendarPanel({ record, ended }: { record: TrialRecordView; ended: boolean }) {
  const [params, setParams] = useSearchParams();
  const [returned] = useState(() => params.get(CALENDAR_PARAM));
  const [notice, setNotice] = useState<CalendarNotice | null>(() => consentReturnNotice(returned));
  const calendar = useTrialCalendar(record.id);
  const { mutate, isPending } = useCalendarCommand(record.id);

  const run = useCallback(
    (kind: 'register' | 'remove', mayAskConsent: boolean) => {
      setNotice(null);
      mutate(kind, {
        onError: (e) => {
          const error = toApiError(e);
          // 동의 화면에서 막 돌아왔는데도 동의가 없으면 다시 보내지 않는다 (같은 화면을 맴돌지 않게)
          if (error.code === 'CALENDAR_CONSENT_REQUIRED' && mayAskConsent) {
            window.location.assign(calendarConsentPath(record.id));
            return;
          }
          setNotice(calendarErrorNotice(error));
        },
      });
    },
    [mutate, record.id],
  );

  const handledReturn = useRef(false);
  useEffect(() => {
    if (returned === null || handledReturn.current) return;
    handledReturn.current = true;
    // 새로고침하거나 뒤로 왔을 때 다시 실행하지 않도록 주소에서 지운다
    setParams(
      (prev) => {
        prev.delete(CALENDAR_PARAM);
        return prev;
      },
      { replace: true },
    );
    if (returned === CONSENTED) run('register', false);
  }, [returned, run, setParams]);

  const view = calendar.data ? calendarPanel(calendar.data, ended) : null;
  if (!view) return null;
  const { label, kind, quiet } = view.action;

  return (
    <section className={styles.panel} aria-label="톡캘린더 알림">
      <h2 className={styles.title}>톡캘린더 알림</h2>
      <p className={styles.text} aria-live="polite">
        {view.text}
      </p>
      {notice ? <ErrorNotice title={notice.title} detail={notice.detail} /> : null}
      <button
        type="button"
        className={`${quiet ? buttons.link : buttons.secondary} ${styles.action}`}
        disabled={isPending}
        onClick={() => run(kind, true)}
      >
        {isPending ? '처리 중' : label}
      </button>
    </section>
  );
}
