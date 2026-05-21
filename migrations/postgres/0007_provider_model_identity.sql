ALTER TABLE provider_models
  ADD COLUMN IF NOT EXISTS provider_model_id text,
  ADD COLUMN IF NOT EXISTS display_name text;

UPDATE provider_models
SET provider_model_id = name,
    display_name = name
WHERE provider_model_id IS NULL
   OR display_name IS NULL;

ALTER TABLE provider_models
  ALTER COLUMN provider_model_id SET NOT NULL,
  ALTER COLUMN display_name SET NOT NULL;

ALTER TABLE provider_models
  DROP CONSTRAINT IF EXISTS provider_models_provider_id_name_key;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'provider_models_provider_id_provider_model_id_key'
      AND conrelid = 'provider_models'::regclass
  ) THEN
    ALTER TABLE provider_models
      ADD CONSTRAINT provider_models_provider_id_provider_model_id_key
      UNIQUE (provider_id, provider_model_id);
  END IF;
END;
$$;
