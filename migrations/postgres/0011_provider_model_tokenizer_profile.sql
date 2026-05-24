ALTER TABLE provider_models
ADD COLUMN tokenizer_profile_json jsonb NOT NULL DEFAULT '{"kind":"estimated"}'::jsonb;
