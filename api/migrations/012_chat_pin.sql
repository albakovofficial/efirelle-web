-- Закреплённое сообщение чата: одно на канал. Закрепляет автор эфира или модератор;
-- pinned_until = NULL — до конца эфира (снимается вместе с концом эфира).
ALTER TABLE channels
  ADD COLUMN pinned_message_id bigint REFERENCES chat_messages ON DELETE SET NULL,
  ADD COLUMN pinned_by uuid REFERENCES users ON DELETE SET NULL,
  ADD COLUMN pinned_at timestamptz,
  ADD COLUMN pinned_until timestamptz;
