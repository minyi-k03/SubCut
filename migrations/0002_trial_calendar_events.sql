-- 0002_trial_calendar_events: 톡캘린더 일정 연결 (SPEC §26, 스토리 69)
-- 체험 기록 하나에 톡캘린더 일정 하나. 기존 표는 바꾸지 않는다.
-- 기록의 상태·안전 만료일과 이 행이 어긋난 것이 곧 '반영할 일'이므로 따로 대기열을 두지 않는다.
CREATE TABLE trial_calendar_events (
  trial_record_id TEXT PRIMARY KEY REFERENCES trial_records (id) ON DELETE CASCADE,
  -- CREATING: 등록 요청이 처리 중(두 번 눌러도 하나만 만든다), REMOVED_BY_USER: 사용자가 톡캘린더에서 직접 지움
  status TEXT NOT NULL CHECK (status IN ('CREATING', 'REGISTERED', 'REMOVED_BY_USER')),
  event_id TEXT,
  -- 톡캘린더에 실제로 등록된 값
  safe_end_date TEXT NOT NULL,
  start_at TEXT NOT NULL,
  reminder_minutes TEXT NOT NULL,
  -- 처리 중 표시(시작 시각). 오래되면 멈춘 것으로 보고 다시 잡는다
  leased_at TEXT,
  failures INTEGER NOT NULL DEFAULT 0 CHECK (failures >= 0),
  next_attempt_at TEXT,
  CHECK (status <> 'REGISTERED' OR event_id IS NOT NULL)
);
