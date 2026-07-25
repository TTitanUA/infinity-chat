import type { Kysely } from 'kysely';
import { createAppSettingsRepository } from './app-settings';
import { createCopilotProposalsRepository } from './copilot-proposals';
import { createFilesRepository } from './files';
import { createJournalRepository } from './journal';
import { createJobsRepository } from './jobs';
import { createMemoryRepository } from './memory';
import { createMessageTracesRepository } from './message-traces';
import { createMessagesRepository } from './messages';
import { createProjectAiChatSettingsRepository } from './project-ai-chat-settings';
import { createProjectsRepository } from './projects';
import { createProvidersRepository } from './providers';
import { createStoryAttributeHistoryRepository } from './story-attribute-history';
import { createStoryAttributeLibraryRepository } from './story-attribute-library';
import { createStoryAttributeLibraryGroupsRepository } from './story-attribute-library-groups';
import { createStoryCodexRepository } from './story-codex';
import { createStoryCompletionRepository } from './story-completion';
import { createStoryEntityRevisionsRepository } from './story-entity-revisions';
import { createStoryRelationHistoryRepository } from './story-relation-history';
import { createStoryProfileFieldsRepository } from './story-profile-fields';
import { createStoryProfileFieldGroupsRepository } from './story-profile-field-groups';
import { createStorySceneResetRepository } from './story-scene-reset';
import { createStorySubjectiveRepository } from './story-subjective';
import { createStoryStateRepository } from './story-state';
import { createSummariesRepository } from './summaries';
import { createSessionsRepository } from './sessions';
import type { InfinityDatabase } from '../schema';

export function createRepositories(db: Kysely<InfinityDatabase>) {
  return {
    appSettings: createAppSettingsRepository(db),
    copilotProposals: createCopilotProposalsRepository(db),
    files: createFilesRepository(db),
    journal: createJournalRepository(db),
    jobs: createJobsRepository(db),
    memory: createMemoryRepository(db),
    messageTraces: createMessageTracesRepository(db),
    messages: createMessagesRepository(db),
    projectAiChatSettings: createProjectAiChatSettingsRepository(db),
    projects: createProjectsRepository(db),
    providers: createProvidersRepository(db),
    storyAttributeHistory: createStoryAttributeHistoryRepository(db),
    storyAttributeLibrary: createStoryAttributeLibraryRepository(db),
    storyAttributeLibraryGroups: createStoryAttributeLibraryGroupsRepository(db),
    storyCodex: createStoryCodexRepository(db),
    storyCompletion: createStoryCompletionRepository(db),
    storyEntityRevisions: createStoryEntityRevisionsRepository(db),
    storyRelationHistory: createStoryRelationHistoryRepository(db),
    storyProfileFields: createStoryProfileFieldsRepository(db),
    storyProfileFieldGroups: createStoryProfileFieldGroupsRepository(db),
    storySceneReset: createStorySceneResetRepository(db),
    storySubjective: createStorySubjectiveRepository(db),
    storyState: createStoryStateRepository(db),
    summaries: createSummariesRepository(db),
    sessions: createSessionsRepository(db),
  };
}

export type Repositories = ReturnType<typeof createRepositories>;

export type { AppSettingsRepository } from './app-settings';
export type {
  CopilotProposalsRepository,
  CreateCopilotProposalInput,
  ListCopilotProposalsInput,
  UpdateCopilotProposalStatusInput,
} from './copilot-proposals';
export type {
  ListStoryAttributeLibraryInput,
  StoryAttributeLibraryCreateInput,
  StoryAttributeLibraryRepository,
  StoryAttributeLibraryUpdateInput,
} from './story-attribute-library';
export type {
  ClearStoryAttributeLibraryGroupReferencesInput,
  CreateStoryAttributeLibraryGroupInput,
  DeleteStoryAttributeLibraryGroupInput,
  DeleteStoryAttributeLibraryGroupResult,
  GetStoryAttributeLibraryGroupInput,
  ListStoryAttributeLibraryGroupsInput,
  SetStoryAttributeLibraryGroupOrderInput,
  StoryAttributeLibraryGroupsRepository,
  UpdateStoryAttributeLibraryGroupLabelInput,
} from './story-attribute-library-groups';
export type {
  FilesRepository,
  RegisterFileInput,
  ReplaceFileChunkInput,
  RetrievedFileChunkRow,
} from './files';
export type {
  ClearJournalEntriesInput,
  InsertJournalEntryInput,
  JournalRepository,
  ListJournalEntriesInput,
} from './journal';
export type { CreateJobInput, JobsRepository, UpdateJobInput } from './jobs';
export type {
  AddMemoryEventInput,
  ApproveMemoryCandidateInput,
  CreateMemoryCandidateInput,
  CreateMemoryCandidatesFromExtractionResult,
  CreateMemoryItemInput,
  CreateMemoryItemWithEventResult,
  ListActiveMemoryInput,
  ListMemoryCandidatesInput,
  ListMemoryEventsInput,
  ListMemoryItemHistoryInput,
  ListMemoryItemsForReindexInput,
  ListProjectMemoryInput,
  MemoryRepository,
  RejectMemoryCandidateInput,
  SoftDeleteMemoryItemWithEventResult,
  UpdateMemoryItemInput,
  UpdateMemoryItemWithEventsResult,
} from './memory';
export type {
  GetMessageTraceInput,
  MessageTracesRepository,
  UpsertMessageTraceInput,
} from './message-traces';
export type {
  AppendMessageInput,
  CreateStreamingAssistantMessageInput,
  ListCompletedMessagesBeforeRecentWindowInput,
  MessagesRepository,
  SearchMessagesInput,
  UpdateMessageInput,
} from './messages';
export type {
  CreateChatProjectWithDefaultSessionInput,
  CreateProjectInput,
  DeleteProjectWithExternalCleanupInput,
  ProjectDeletionTargets,
  ProjectsRepository,
} from './projects';
export type {
  GetProjectAiChatSettingsInput,
  ProjectAiChatSettingsRepository,
  UpsertProjectAiChatSettingsInput,
} from './project-ai-chat-settings';
export type {
  CreateProviderInput,
  CreateProviderModelInput,
  ProvidersRepository,
  ReplaceProviderModelsInput,
  UpdateProviderInput,
} from './providers';
export type {
  ArchiveStoryCodexRecordInput,
  CreateStoryCodexEntityInput,
  CreateStoryCodexEventInput,
  CreateStoryCodexRelationInput,
  ListStoryCodexEntitiesInput,
  ListStoryCodexEventsInput,
  ListStoryCodexRelationsInput,
  StoryCodexEventLinkInput,
  StoryCodexEventWithLinks,
  StoryCodexRepository,
  UpdateStoryCodexEntityInput,
  UpdateStoryCodexEventInput,
  UpdateStoryCodexRelationInput,
} from './story-codex';
export type {
  ListStoryProfileFieldsInput,
  StoryProfileFieldInput,
  StoryProfileFieldsRepository,
  UpdateStoryProfileFieldInput,
  UpsertStoryProfileFieldsInput,
} from './story-profile-fields';
export type {
  ClearStoryProfileFieldGroupReferencesInput,
  CreateStoryProfileFieldGroupInput,
  DeleteStoryProfileFieldGroupInput,
  DeleteStoryProfileFieldGroupResult,
  GetStoryProfileFieldGroupInput,
  ListStoryProfileFieldGroupsInput,
  SetStoryProfileFieldGroupOrderInput,
  StoryProfileFieldGroupInput,
  StoryProfileFieldGroupsRepository,
  UpdateStoryProfileFieldGroupLabelInput,
  UpsertStoryProfileFieldGroupsInput,
} from './story-profile-field-groups';
export type {
  CreateStorySubjectiveProposalInput,
  CreateStorySubjectiveProposalsForAssistantMessageInput,
  CreateStorySubjectiveProposalsForAssistantMessageResult,
  ListPendingStorySubjectiveProposalsInput,
  ListStorySubjectiveStatesForHoldersInput,
  ResolveStorySubjectiveProposalInput,
  StorySubjectiveRepository,
  UpsertStorySubjectiveStateInput,
} from './story-subjective';
export type {
  ApplyStoryCompletionReviewPersistenceInput,
  ApplyStoryCompletionReviewPersistenceResult,
  StoryCompletionAttributeHistoryInput,
  StoryCompletionEventInput,
  StoryCompletionMemoryPromotionInput,
  StoryCompletionRelationHistoryInput,
  StoryCompletionRepository,
} from './story-completion';
export type {
  ListStorySceneRevisionsInput,
  ListStorySceneRevisionSummariesInput,
  ListStoryTargetRevisionsInput,
  RecordStoryRevisionInput,
  RevertStorySceneInput,
  RevertStorySceneResult,
  RevertStorySceneRevisionsFilter,
  RevertStorySceneRevisionsInput,
  StoryEntityRevisionsRepository,
  StorySceneRevisionSummary,
  StoryRevisionOp,
  StoryRevisionSlice,
  StoryRevisionTargetKind,
} from './story-entity-revisions';
export type {
  AppendStoryRelationHistoryInput,
  DeleteStoryRelationHistoryForSceneInput,
  ListStoryRelationHistoryInput,
  StoryRelationHistoryRepository,
} from './story-relation-history';
export type {
  AppendStoryAttributeHistoryInput,
  DeleteStoryAttributeHistoryForSceneInput,
  ListStoryAttributeHistoryInput,
  StoryAttributeHistoryRepository,
} from './story-attribute-history';
export type {
  ResetStorySceneGeneratedDataInput,
  ResetStorySceneGeneratedDataResult,
  StorySceneResetRepository,
} from './story-scene-reset';
export type {
  ApplyStoryMechanicsStateDeltaInput,
  ApplyStoryMechanicsStateDeltaRepositoryResult,
  GetCurrentSnapshotInput,
  GetOrCreateInitialSnapshotInput,
  StoryStateRepository,
} from './story-state';
export type { CreateSessionInput, SessionsRepository } from './sessions';
export type {
  CreateSummaryInput,
  GetStorySceneCheckpointInput,
  ReplaceActiveSessionSummaryInput,
  StorySceneCheckpointScopeInput,
  SummariesRepository,
  UpdateStorySceneCheckpointInput,
} from './summaries';
