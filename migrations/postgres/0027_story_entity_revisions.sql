-- Durable write-back provenance log (Ф5). Each row records ONE durable mutation a scene applied
-- to a project-scoped target (entity attributes/relation/L2 belief): the slice before and after.
-- The target row holds the current merged value; this log holds the per-scene history so a scene's
-- contribution can be reverted (inversion of deltas). Targets are polymorphic (entity/relation/
-- subjective), so target_id has no FK; revertScene resolves it within project scope.
CREATE TABLE IF NOT EXISTS story_entity_revisions (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source_session_id text NOT NULL,
  source_scene_key text NOT NULL,
  target_kind text NOT NULL CHECK (target_kind IN ('entity', 'relation', 'subjective')),
  target_id text NOT NULL,
  op text NOT NULL CHECK (op IN ('create', 'update')),
  delta_json jsonb NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (source_session_id, project_id)
    REFERENCES sessions(id, project_id)
    ON DELETE CASCADE
);

-- revertScene scans by (project, scene) newest-first.
CREATE INDEX IF NOT EXISTS story_entity_revisions_scene_idx
  ON story_entity_revisions(project_id, source_scene_key, applied_at DESC, id DESC);

-- Per-entity review/history lookups (Ф5.3) group by target.
CREATE INDEX IF NOT EXISTS story_entity_revisions_target_idx
  ON story_entity_revisions(project_id, target_kind, target_id);
