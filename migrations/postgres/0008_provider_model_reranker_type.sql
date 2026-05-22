ALTER TABLE provider_models
  DROP CONSTRAINT IF EXISTS provider_models_model_type_check;

ALTER TABLE provider_models
  ADD CONSTRAINT provider_models_model_type_check
  CHECK (model_type IN ('chat', 'embedding', 'vision', 'reranker'));
