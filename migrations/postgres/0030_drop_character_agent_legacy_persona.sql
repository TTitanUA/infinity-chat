-- Legacy character-agent persona channels. `public_persona`/`private_notes` were superseded by
-- entity attributes (public L1 reaches the agent via profileContextBlock; private L1 drives the
-- firewall redaction). Neither column has been fed to the runtime since Ф6.1, so drop the dead
-- weight. Orchestration knobs (enabled, display_name, initiative/voice in settings_json) and the
-- still-live goals_json/boundaries_json stay.
ALTER TABLE story_character_agents
  DROP COLUMN IF EXISTS public_persona,
  DROP COLUMN IF EXISTS private_notes;
