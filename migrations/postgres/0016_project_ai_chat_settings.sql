CREATE TABLE IF NOT EXISTS project_ai_chat_settings (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  chat_key text NOT NULL,
  provider_id text REFERENCES providers(id) ON DELETE SET NULL,
  chat_model_id text REFERENCES provider_models(id) ON DELETE SET NULL,
  temperature double precision NOT NULL DEFAULT 0.7
    CHECK (temperature >= 0 AND temperature <= 2),
  top_p double precision NOT NULL DEFAULT 1
    CHECK (top_p > 0 AND top_p <= 1),
  settings_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, chat_key),
  CHECK (provider_id IS NOT NULL OR chat_model_id IS NULL)
);

CREATE INDEX IF NOT EXISTS project_ai_chat_settings_project_idx
  ON project_ai_chat_settings(project_id, chat_key);

CREATE OR REPLACE FUNCTION validate_project_ai_chat_settings_model_scope()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.provider_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.chat_model_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM provider_models
    WHERE provider_models.id = NEW.chat_model_id
      AND provider_models.provider_id = NEW.provider_id
      AND provider_models.model_type = 'chat'
  )
  THEN
    RAISE EXCEPTION 'project_ai_chat_settings.chat_model_id provider mismatch'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS project_ai_chat_settings_validate_model_scope_insert
  ON project_ai_chat_settings;
DROP TRIGGER IF EXISTS project_ai_chat_settings_validate_model_scope_update
  ON project_ai_chat_settings;

CREATE TRIGGER project_ai_chat_settings_validate_model_scope_insert
BEFORE INSERT ON project_ai_chat_settings
FOR EACH ROW EXECUTE FUNCTION validate_project_ai_chat_settings_model_scope();

CREATE TRIGGER project_ai_chat_settings_validate_model_scope_update
BEFORE UPDATE OF provider_id, chat_model_id ON project_ai_chat_settings
FOR EACH ROW EXECUTE FUNCTION validate_project_ai_chat_settings_model_scope();
