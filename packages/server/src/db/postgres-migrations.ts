import type { PostgresMigration } from './postgres-migration-runner';
import initialSchemaSql from '../../../../migrations/postgres/0001_initial_schema.sql?raw';
import jobsClaimingSql from '../../../../migrations/postgres/0002_jobs_claiming.sql?raw';
import filesAndChunksSql from '../../../../migrations/postgres/0003_files_and_chunks.sql?raw';
import fileChunksScopeIntegritySql from '../../../../migrations/postgres/0004_file_chunks_scope_integrity.sql?raw';
import storyMemoryFoundationsSql from '../../../../migrations/postgres/0005_story_memory_foundations.sql?raw';
import observabilityJournalSql from '../../../../migrations/postgres/0006_observability_journal.sql?raw';
import providerModelIdentitySql from '../../../../migrations/postgres/0007_provider_model_identity.sql?raw';
import providerModelRerankerTypeSql from '../../../../migrations/postgres/0008_provider_model_reranker_type.sql?raw';
import projectRerankerModelSql from '../../../../migrations/postgres/0009_project_reranker_model.sql?raw';
import projectStatusLifecycleSql from '../../../../migrations/postgres/0010_project_status_lifecycle.sql?raw';
import providerModelTokenizerProfileSql from '../../../../migrations/postgres/0011_provider_model_tokenizer_profile.sql?raw';
import chatMessageTracesSql from '../../../../migrations/postgres/0012_chat_message_traces.sql?raw';
import providerModelSettingsSql from '../../../../migrations/postgres/0013_provider_model_settings.sql?raw';
import storyStateSql from '../../../../migrations/postgres/0014_story_state.sql?raw';
import storyCharacterAgentsSql from '../../../../migrations/postgres/0015_story_character_agents.sql?raw';
import projectAiChatSettingsSql from '../../../../migrations/postgres/0016_project_ai_chat_settings.sql?raw';
import storyProfileFieldsSql from '../../../../migrations/postgres/0017_story_profile_fields.sql?raw';
import storyEntitiesLabelGuardSql from '../../../../migrations/postgres/0018_story_entities_label_guard.sql?raw';
import storyEntityRefSlugSql from '../../../../migrations/postgres/0019_story_entity_ref_slug.sql?raw';
import storyEntityRefSlugRequiredSql from '../../../../migrations/postgres/0020_story_entity_ref_slug_required.sql?raw';
import storySubjectiveStateSql from '../../../../migrations/postgres/0021_story_subjective_state.sql?raw';
import storySubjectiveDriveSql from '../../../../migrations/postgres/0022_story_subjective_drive.sql?raw';
import storyProfileFieldGenderScopeSql from '../../../../migrations/postgres/0023_story_profile_field_gender_scope.sql?raw';
import storyProfileFieldVisibilitySql from '../../../../migrations/postgres/0024_story_profile_field_visibility.sql?raw';
import storyEntityAttributeVisibilitySql from '../../../../migrations/postgres/0025_story_entity_attribute_visibility.sql?raw';
import storySubjectiveScopeSql from '../../../../migrations/postgres/0026_story_subjective_scope.sql?raw';
import storyEntityRevisionsSql from '../../../../migrations/postgres/0027_story_entity_revisions.sql?raw';
import storyAttributeLibrarySql from '../../../../migrations/postgres/0028_story_attribute_library.sql?raw';
import dropProfileFieldAiEditableSql from '../../../../migrations/postgres/0029_drop_profile_field_ai_editable.sql?raw';
import dropCharacterAgentLegacyPersonaSql from '../../../../migrations/postgres/0030_drop_character_agent_legacy_persona.sql?raw';
import storyTimeSpineSql from '../../../../migrations/postgres/0031_story_time_spine.sql?raw';
import storyRelationsReachSql from '../../../../migrations/postgres/0032_story_relations_reach.sql?raw';
import storyRelationHistorySql from '../../../../migrations/postgres/0033_story_relation_history.sql?raw';
import memoryStoryTimeOrdinalSql from '../../../../migrations/postgres/0034_memory_story_time_ordinal.sql?raw';
import storyAttributeDefaultPrivateSql from '../../../../migrations/postgres/0035_story_attribute_default_private.sql?raw';
import memoryReachSql from '../../../../migrations/postgres/0036_memory_reach.sql?raw';
import copilotProposalsSql from '../../../../migrations/postgres/0037_copilot_proposals.sql?raw';
import storyProfileFieldGroupsSql from '../../../../migrations/postgres/0038_story_profile_field_groups.sql?raw';
import storyProfileFieldGroupsSystemSql from '../../../../migrations/postgres/0039_story_profile_field_groups_system.sql?raw';
import storyRelationsServiceTypeCleanupSql from '../../../../migrations/postgres/0040_story_relations_service_type_cleanup.sql?raw';
import storyAttributeLibraryGroupsSql from '../../../../migrations/postgres/0041_story_attribute_library_groups.sql?raw';
import storyItemProfileSeedsSql from '../../../../migrations/postgres/0042_story_item_profile_seeds.sql?raw';
import storySpeciesMagicSystemProfileSeedsSql from '../../../../migrations/postgres/0043_story_species_magic_system_profile_seeds.sql?raw';
import dropRelationsSummaryProfileFieldSql from '../../../../migrations/postgres/0044_drop_relations_summary_profile_field.sql?raw';
import seedCharacterBoundariesFieldSql from '../../../../migrations/postgres/0045_seed_character_boundaries_field.sql?raw';
import dropStoryCharacterAgentsSql from '../../../../migrations/postgres/0046_drop_story_character_agents.sql?raw';
import storyAttributeHistorySql from '../../../../migrations/postgres/0047_story_attribute_history.sql?raw';
import storySubjectivePreimagesSql from '../../../../migrations/postgres/0048_story_subjective_preimages.sql?raw';
import storyEventsReachSql from '../../../../migrations/postgres/0049_story_events_reach.sql?raw';

export const postgresMigrations: readonly PostgresMigration[] = [
  {
    id: '0001_initial_schema',
    name: 'initial Postgres schema',
    sql: initialSchemaSql,
  },
  {
    id: '0002_jobs_claiming',
    name: 'durable Postgres job claiming',
    sql: jobsClaimingSql,
  },
  {
    id: '0003_files_and_chunks',
    name: 'files and RAG chunks',
    sql: filesAndChunksSql,
  },
  {
    id: '0004_file_chunks_scope_integrity',
    name: 'file chunks scope integrity',
    sql: fileChunksScopeIntegritySql,
  },
  {
    id: '0005_story_memory_foundations',
    name: 'story memory foundations',
    sql: storyMemoryFoundationsSql,
  },
  {
    id: '0006_observability_journal',
    name: 'observability journal',
    sql: observabilityJournalSql,
  },
  {
    id: '0007_provider_model_identity',
    name: 'provider model identity and display name',
    sql: providerModelIdentitySql,
  },
  {
    id: '0008_provider_model_reranker_type',
    name: 'provider model reranker type',
    sql: providerModelRerankerTypeSql,
  },
  {
    id: '0009_project_reranker_model',
    name: 'project reranker model selection',
    sql: projectRerankerModelSql,
  },
  {
    id: '0010_project_status_lifecycle',
    name: 'project status lifecycle',
    sql: projectStatusLifecycleSql,
  },
  {
    id: '0011_provider_model_tokenizer_profile',
    name: 'provider_model_tokenizer_profile',
    sql: providerModelTokenizerProfileSql,
  },
  {
    id: '0012_chat_message_traces',
    name: 'chat message traces',
    sql: chatMessageTracesSql,
  },
  {
    id: '0013_provider_model_settings',
    name: 'provider model settings',
    sql: providerModelSettingsSql,
  },
  {
    id: '0014_story_state',
    name: 'story mechanics state',
    sql: storyStateSql,
  },
  {
    id: '0015_story_character_agents',
    name: 'story character agents',
    sql: storyCharacterAgentsSql,
  },
  {
    id: '0016_project_ai_chat_settings',
    name: 'project AI chat settings',
    sql: projectAiChatSettingsSql,
  },
  {
    id: '0017_story_profile_fields',
    name: 'story profile fields',
    sql: storyProfileFieldsSql,
  },
  {
    id: '0018_story_entities_label_guard',
    name: 'story entities label guard',
    sql: storyEntitiesLabelGuardSql,
  },
  {
    id: '0019_story_entity_ref_slug',
    name: 'story entity ref slug',
    sql: storyEntityRefSlugSql,
  },
  {
    id: '0020_story_entity_ref_slug_required',
    name: 'story entity ref slug required',
    sql: storyEntityRefSlugRequiredSql,
  },
  {
    id: '0021_story_subjective_state',
    name: 'story subjective state',
    sql: storySubjectiveStateSql,
  },
  {
    id: '0022_story_subjective_drive',
    name: 'story subjective drive kind',
    sql: storySubjectiveDriveSql,
  },
  {
    id: '0023_story_profile_field_gender_scope',
    name: 'story profile field gender scope',
    sql: storyProfileFieldGenderScopeSql,
  },
  {
    id: '0024_story_profile_field_visibility',
    name: 'story profile field default visibility',
    sql: storyProfileFieldVisibilitySql,
  },
  {
    id: '0025_story_entity_attribute_visibility',
    name: 'story entity per-attribute visibility overrides',
    sql: storyEntityAttributeVisibilitySql,
  },
  {
    id: '0026_story_subjective_scope',
    name: 'story subjective durability scope',
    sql: storySubjectiveScopeSql,
  },
  {
    id: '0027_story_entity_revisions',
    name: 'story durable write-back revision log',
    sql: storyEntityRevisionsSql,
  },
  {
    id: '0028_story_attribute_library',
    name: 'global attribute library templates',
    sql: storyAttributeLibrarySql,
  },
  {
    id: '0029_drop_profile_field_ai_editable',
    name: 'drop profile field ai_editable flag',
    sql: dropProfileFieldAiEditableSql,
  },
  {
    id: '0030_drop_character_agent_legacy_persona',
    name: 'drop character agent legacy persona/notes columns',
    sql: dropCharacterAgentLegacyPersonaSql,
  },
  {
    id: '0031_story_time_spine',
    name: 'story-time spine: project clock + scene/event ordinals',
    sql: storyTimeSpineSql,
  },
  {
    id: '0032_story_relations_reach',
    name: 'story relations: reach replaces visibility, drop strength',
    sql: storyRelationsReachSql,
  },
  {
    id: '0033_story_relation_history',
    name: 'story relation history: append-on-change snapshots stamped with the time spine',
    sql: storyRelationHistorySql,
  },
  {
    id: '0034_memory_story_time_ordinal',
    name: 'memory items: story-time ordinal stamp for chronological history',
    sql: memoryStoryTimeOrdinalSql,
  },
  {
    id: '0035_story_attribute_default_private',
    name: 'story attributes: privacy-by-default flip (observable character fields stay public)',
    sql: storyAttributeDefaultPrivateSql,
  },
  {
    id: '0036_memory_reach',
    name: 'memory items + candidates: native reach (who-knows) for per-NPC isolation',
    sql: memoryReachSql,
  },
  {
    id: '0037_copilot_proposals',
    name: 'author copilot: typed proposals table (threads reuse sessions)',
    sql: copilotProposalsSql,
  },
  {
    id: '0038_story_profile_field_groups',
    name: 'story profile field groups: per-project category catalog replacing client-side dictionaries',
    sql: storyProfileFieldGroupsSql,
  },
  {
    id: '0039_story_profile_field_groups_system',
    name: 'story profile field groups: is_system flag protects default seeds from rename/delete',
    sql: storyProfileFieldGroupsSystemSql,
  },
  {
    id: '0040_story_relations_service_type_cleanup',
    name: 'story relations: archive active relations whose relation_type is a service delta word (extractor bug cleanup)',
    sql: storyRelationsServiceTypeCleanupSql,
  },
  {
    id: '0041_story_attribute_library_groups',
    name: 'story attribute library groups: global category catalog for the attribute library (character seeds)',
    sql: storyAttributeLibraryGroupsSql,
  },
  {
    id: '0042_story_item_profile_seeds',
    name: 'story item wiki: backfill default field groups and seed profile fields for the item kind',
    sql: storyItemProfileSeedsSql,
  },
  {
    id: '0043_story_species_magic_system_profile_seeds',
    name: 'story species/magic-system wiki: backfill default field groups and seed profile fields',
    sql: storySpeciesMagicSystemProfileSeedsSql,
  },
  {
    id: '0044_drop_relations_summary_profile_field',
    name: 'story codex: drop the redundant relations_summary prose profile field (relations live in the structural graph)',
    sql: dropRelationsSummaryProfileFieldSql,
  },
  {
    id: '0045_seed_character_boundaries_field',
    name: 'story character wiki: seed the standing «boundaries» profile field for existing projects',
    sql: seedCharacterBoundariesFieldSql,
  },
  {
    id: '0046_drop_story_character_agents',
    name: 'drop the durable per-character agent-card tables (orchestration moved to the scene actor + attributes)',
    sql: dropStoryCharacterAgentsSql,
  },
  {
    id: '0047_story_attribute_history',
    name: 'story attribute history: append-on-change value snapshots stamped with the time spine',
    sql: storyAttributeHistorySql,
  },
  {
    id: '0048_story_subjective_preimages',
    name: 'pre-image journal for durable subjective states: makes applied turn proposals revertible on turn regenerate',
    sql: storySubjectivePreimagesSql,
  },
  {
    id: '0049_story_events_reach',
    name: 'story events: native reach (who-knows) so scene-scoped canon stops leaking to every character',
    sql: storyEventsReachSql,
  },
];
