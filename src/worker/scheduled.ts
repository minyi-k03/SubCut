import type { Logger } from './http/logger';
import type { TrialTrackingService } from './modules/trial-tracking';

/** 10분 주기 알림 발송 (wrangler.jsonc `triggers.crons`와 같은 표현식) */
export const DISPATCH_CRON = '*/10 * * * *';
/** 매일 15:10 UTC(KST 00:10) `MISSED_BILLED` 배치 (SPEC §17, architecture §5.7) */
export const MISSED_BILLED_CRON = '10 15 * * *';

export interface ScheduledDeps {
  trialTracking: Pick<
    TrialTrackingService,
    'dispatchDueNotifications' | 'runMissedBilledBatch' | 'syncTrialCalendars'
  >;
  logger: Pick<Logger, 'info' | 'error'>;
  /** 현재 `NOTIFICATION_MODE`의 발송 어댑터가 구현돼 있는지 */
  canSend: boolean;
}

/**
 * Cron Trigger 하나를 처리한다 (architecture §5.6·§5.7). 표현식으로 작업을 가른다.
 * 예기치 않은 오류는 던지지 않고 종류만 기록한다. 디스패치는 선점하지 못한 슬롯이 `PENDING`이고 선점하고 죽은
 * 슬롯은 15분 뒤 복구되므로 다음 회차가 이어받고, 배치는 몇 번 실행해도 결과가 같아 다음 날 실행이 이어받는다.
 */
export async function runScheduled(cron: string, deps: ScheduledDeps): Promise<void> {
  if (cron === DISPATCH_CRON) {
    await runDispatch(deps);
    // 알림 발송과 외부 호출 한도를 나눠 쓰므로 발송이 끝난 뒤에 적은 수만 처리한다
    return runCalendarSync(deps);
  }
  if (cron === MISSED_BILLED_CRON) return runMissedBilled(deps);
}

async function runDispatch(deps: ScheduledDeps): Promise<void> {
  if (!deps.canSend) {
    deps.logger.error('notification_sender_unavailable');
    return;
  }
  try {
    const result = await deps.trialTracking.dispatchDueNotifications();
    deps.logger.info('notification_dispatch', { ...result });
  } catch (e) {
    // 오류 메시지에는 수신처 정보가 섞일 수 있어 종류만 남긴다 (SPEC §15)
    deps.logger.error('notification_dispatch_failed', {
      name: e instanceof Error ? e.name : 'unknown',
    });
  }
}

/** 응답 뒤에 반영하지 못한 톡캘린더 일정을 다시 맞춘다 (SPEC §26) */
async function runCalendarSync(deps: ScheduledDeps): Promise<void> {
  try {
    const result = await deps.trialTracking.syncTrialCalendars();
    if (result.synced + result.failed > 0) deps.logger.info('calendar_sync', { ...result });
  } catch (e) {
    deps.logger.error('calendar_sync_failed', { name: e instanceof Error ? e.name : 'unknown' });
  }
}

/** 전이·예약은 발송과 무관하므로 발송 어댑터가 없어도(`canSend = false`) 돈다. 알림 자체는 보내지 않는다 */
async function runMissedBilled(deps: ScheduledDeps): Promise<void> {
  try {
    const result = await deps.trialTracking.runMissedBilledBatch();
    deps.logger.info('missed_billed_batch', { ...result });
  } catch (e) {
    deps.logger.error('missed_billed_batch_failed', {
      name: e instanceof Error ? e.name : 'unknown',
    });
  }
}
