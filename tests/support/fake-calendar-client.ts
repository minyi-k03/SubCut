import type { CalendarClient, CalendarEventInput } from '../../src/worker/ports/calendar-client';

/** 톡캘린더 대신 쓰는 테스트 더블. 사용자의 캘린더에 지금 있는 일정을 `events`로 보여 준다 */
export class FakeCalendarClient implements CalendarClient {
  readonly events = new Map<string, CalendarEventInput>();
  readonly calls: string[] = [];
  /** 정해 두면 다음 호출 한 번이 이 오류로 실패한다 */
  failNext: Error | undefined;
  /** 외부 호출이 처리되는 사이에 끼어드는 일을 한 번 실행한다 */
  duringNext: (() => Promise<unknown>) | undefined;
  private seq = 0;

  private async enter(name: string) {
    this.calls.push(name);
    const run = this.duringNext;
    this.duringNext = undefined;
    if (run) await run();
    const error = this.failNext;
    this.failNext = undefined;
    if (error) throw error;
  }

  async createEvent(_accessToken: string, event: CalendarEventInput) {
    await this.enter('create');
    const eventId = `event-${++this.seq}`;
    this.events.set(eventId, event);
    return { eventId };
  }

  async updateEvent(_accessToken: string, eventId: string, event: CalendarEventInput) {
    await this.enter('update');
    if (!this.events.has(eventId)) return 'GONE' as const;
    this.events.set(eventId, event);
    return 'UPDATED' as const;
  }

  async deleteEvent(_accessToken: string, eventId: string) {
    await this.enter('delete');
    return this.events.delete(eventId) ? ('DELETED' as const) : ('GONE' as const);
  }
}
