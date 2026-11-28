-- Сбои и простая аналитика приложения: без рекламы и отслеживания, только чтобы знать о проблемах раньше пользователей.
-- install_id — случайный идентификатор установки (не рекламный, не IDFA), генерируется приложением.

-- События воронки: запуск, регистрация, первый эфир и т. п. Хранятся 180 дней.
CREATE TABLE app_events (
  id bigserial PRIMARY KEY,
  install_id uuid NOT NULL,
  user_id uuid REFERENCES users ON DELETE SET NULL,
  name text NOT NULL,
  props jsonb NOT NULL DEFAULT '{}',
  platform text NOT NULL,
  app_version text NOT NULL,
  occurred_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX app_events_name_idx ON app_events (name, occurred_at DESC);
CREATE INDEX app_events_install_idx ON app_events (install_id);

-- Отчёты о сбоях и зависаниях (MetricKit на iPhone): как прислала система, плюс версия и устройство.
CREATE TABLE app_diagnostics (
  id bigserial PRIMARY KEY,
  install_id uuid NOT NULL,
  user_id uuid REFERENCES users ON DELETE SET NULL,
  kind text NOT NULL,
  summary text NOT NULL,
  payload jsonb NOT NULL,
  platform text NOT NULL,
  app_version text NOT NULL,
  os_version text NOT NULL,
  device text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX app_diagnostics_recent_idx ON app_diagnostics (received_at DESC);
