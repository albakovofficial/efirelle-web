-- «Сохранять эфиры» в студии: выключено — после эфира записи нет (зрители не могут пересмотреть).
-- Решение запоминается для каждого эфира: включили до или во время эфира — этот эфир сохранится.
ALTER TABLE channels ADD COLUMN save_recordings boolean NOT NULL DEFAULT false;
ALTER TABLE stream_sessions ADD COLUMN save_recording boolean NOT NULL DEFAULT false;
-- Автор удалил запись: её больше не видно, файлы медиасервер сотрёт сам по сроку хранения.
ALTER TABLE stream_sessions ADD COLUMN recording_deleted_at timestamptz;
-- Уже сохранённые записи остаются.
UPDATE stream_sessions SET save_recording = true WHERE ended_at IS NOT NULL;
