-- Где зритель остановился в записи эфира — для «Продолжить просмотр».
CREATE TABLE watch_progress (
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  session_id bigint NOT NULL REFERENCES stream_sessions ON DELETE CASCADE,
  position_seconds integer NOT NULL CHECK (position_seconds >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, session_id)
);
CREATE INDEX watch_progress_recent_idx ON watch_progress (user_id, updated_at DESC);
