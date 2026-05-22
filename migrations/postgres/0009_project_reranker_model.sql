ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS reranker_model_id text REFERENCES provider_models(id) ON DELETE SET NULL;
