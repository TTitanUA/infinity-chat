-- Соавтор Ф4 (хранение): тред соавтора = существующая сессия (settings_json.kind = 'copilot-thread'),
-- предложения — новая таблица. id-конвенция проекта — text (см. projects/sessions), не uuid.
-- provenance_json — замена снесённой статусной модели: кто породил предложение (тред/операция/
-- источник) + applied_at ниже фиксируют происхождение и момент применения на самой строке.
CREATE TABLE IF NOT EXISTS copilot_proposals (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  thread_session_id text NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  message_id text NULL,                -- сообщение треда, породившее предложение (Ф5 начнёт заполнять)
  kind text NOT NULL,                  -- 'entity.patch' | 'entity.create' (расширяемо операциями Ф5)
  payload_json jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
  provenance_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  applied_at timestamptz NULL,
  error text NULL,                     -- причина последнего неудачного apply (диагностика)
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS copilot_proposals_project_status_idx ON copilot_proposals(project_id, status);
CREATE INDEX IF NOT EXISTS copilot_proposals_thread_idx ON copilot_proposals(thread_session_id);
