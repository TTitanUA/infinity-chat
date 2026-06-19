import { describe, expect, it, vi } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import { createDefaultStoryExtractionRunConfig } from '@features/story/story-extraction-run-config';
import { createStoryHubRelationExtractionHandlers } from '@features/story/story-project-hub-relation-extraction-handlers';
import type {
  StoryCodexEntity,
  StoryCodexRelation,
} from '@features/story/story-project-hub-map-model';
import type { StoryMapLoadState } from '@features/story/story-project-hub-map-state';
import type { StoryHubRelationProfile } from '@features/story/story-project-hub-relation-profile-runner';
import type { RelationExtractionCandidate } from '@features/story/story-relation-ai-tools';

type StoryHubSession = IpcResponse<'sessions:list'>[number];

const relationCandidate = (
  overrides: Partial<RelationExtractionCandidate> = {},
): RelationExtractionCandidate => ({
  evidence: 'Максим и Алина прикрывают друг друга.',
  id: 'relation-candidate-maxim-alina',
  label: 'Максим -> Алина: брат и сестра',
  name: 'брат и сестра',
  relationType: 'брат и сестра',
  sourceEntityId: 'character-maxim',
  sourceLabel: 'Максим',
  sourceRefSlug: 'CH_MAXIM_1',
  strength: 65,
  targetEntityId: 'character-alina',
  targetLabel: 'Алина',
  targetRefSlug: 'CH_ALINA_1',
  ...overrides,
});

const relationProfile = (
  overrides: Partial<StoryHubRelationProfile> = {},
): StoryHubRelationProfile => ({
  attributes: { dynamics: 'семейная поддержка через спор' },
  candidateId: 'relation-candidate-maxim-alina',
  label: 'Максим -> Алина: брат и сестра',
  profileProse: 'Связь держит семейный конфликт.',
  relationType: 'брат и сестра',
  sourceEntityId: 'character-maxim',
  strength: 65,
  summary: 'Близкие родственники, которые спорят и защищают друг друга.',
  targetEntityId: 'character-alina',
  ...overrides,
});

const storyEntity = (overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity => ({
  attributes: {},
  createdAt: '2026-06-09T10:00:00.000Z',
  id: 'character-maxim',
  kindId: 'character',
  label: 'Максим',
  projectId: 'project-1',
  refSlug: 'CH_MAXIM_1',
  status: 'active',
  summary: '',
  updatedAt: '2026-06-09T10:00:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const storyRelation = (overrides: Partial<StoryCodexRelation> = {}): StoryCodexRelation => ({
  attributes: {},
  createdAt: '2026-06-09T10:00:00.000Z',
  id: 'relation-existing',
  projectId: 'project-1',
  relationType: 'знакомы',
  sourceEntityId: 'character-maxim',
  status: 'active',
  strength: 20,
  targetEntityId: 'character-alina',
  updatedAt: '2026-06-09T10:00:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

describe('story-project-hub-relation-extraction-handlers', () => {
  it('opens the configuring stage for the chosen relation tool when preconditions hold', () => {
    const shared = createSharedInput();

    createStoryHubRelationExtractionHandlers({
      ...shared,
      isBusy: false,
      pipeline: null,
    }).openConfig('characters');

    expect(shared.setActionStatus).toHaveBeenCalledWith(null);
    expect(shared.setPipeline).toHaveBeenCalledWith({ stage: 'configuring', toolId: 'characters' });
  });

  it('runs relation candidate extraction flow from the configuring stage', async () => {
    const runCandidateExtractionFlow = vi.fn(async () => undefined);
    const shared = createSharedInput();

    const handlers = createStoryHubRelationExtractionHandlers({
      ...shared,
      isBusy: false,
      pipeline: { stage: 'configuring', toolId: 'characters' },
      runCandidateExtractionFlow,
    });

    await handlers.startExtraction();

    expect(runCandidateExtractionFlow).toHaveBeenCalledWith(
      expect.objectContaining({
        draftMarkdown: 'Максим и Алина спорят, но прикрывают друг друга.',
        entities: shared.entities,
        isBusy: false,
        project: { title: 'Летнее эхо' },
        projectId: 'project-1',
        relations: shared.relations,
        runConfig: shared.runConfig,
        setActionStatus: shared.setActionStatus,
        setIsBusy: shared.setIsBusy,
        setPipeline: shared.setPipeline,
        toolId: 'characters',
      }),
    );
  });

  it('continues selected relation candidates through profile expansion flow', async () => {
    const selectedCandidate = relationCandidate();
    const pipeline = {
      candidates: [selectedCandidate],
      selectedIds: [selectedCandidate.id],
      stage: 'selecting' as const,
    };
    const startCandidateExpansion = vi.fn(() => [selectedCandidate]);
    const runProfileExpansionFlow = vi.fn(async () => undefined);
    const shared = createSharedInput();

    const handlers = createStoryHubRelationExtractionHandlers({
      ...shared,
      isBusy: false,
      pipeline,
      runProfileExpansionFlow,
      startCandidateExpansion,
    });

    await handlers.continueExtraction();

    expect(startCandidateExpansion).toHaveBeenCalledWith(
      pipeline,
      'Выберите хотя бы одну связь.',
      shared.setPipeline,
      shared.setIsBusy,
    );
    expect(runProfileExpansionFlow).toHaveBeenCalledWith(
      expect.objectContaining({
        draftMarkdown: 'Максим и Алина спорят, но прикрывают друг друга.',
        entities: shared.entities,
        pipelineState: pipeline,
        project: { title: 'Летнее эхо' },
        projectId: 'project-1',
        selectedCandidates: [selectedCandidate],
        setIsBusy: shared.setIsBusy,
        setPipeline: shared.setPipeline,
      }),
    );
  });

  it('persists selected relation profiles through profile persistence flow', async () => {
    const selectedProfile = relationProfile();
    const pipeline = {
      profiles: [selectedProfile],
      selectedIds: [selectedProfile.candidateId],
      stage: 'review' as const,
    };
    const startProfilePersistence = vi.fn(() => [selectedProfile]);
    const runProfilePersistenceFlow = vi.fn(async () => undefined);
    const shared = createSharedInput();

    const handlers = createStoryHubRelationExtractionHandlers({
      ...shared,
      isBusy: false,
      pipeline,
      runProfilePersistenceFlow,
      startProfilePersistence,
    });

    await handlers.createSelectedProfiles();

    expect(startProfilePersistence).toHaveBeenCalledWith(
      pipeline,
      'Выберите хотя бы одну связь.',
      shared.setPipeline,
      shared.setIsBusy,
    );
    expect(runProfilePersistenceFlow).toHaveBeenCalledWith(
      expect.objectContaining({
        createRelation: shared.createRelation,
        profiles: [selectedProfile],
        projectId: 'project-1',
        setActionStatus: shared.setActionStatus,
        setIsBusy: shared.setIsBusy,
        setMapLoadState: shared.setMapLoadState,
        setPipeline: shared.setPipeline,
      }),
    );
  });

  it('keeps guarded relation handlers quiet when pipeline state cannot run that step', async () => {
    const runProfileExpansionFlow = vi.fn();
    const runProfilePersistenceFlow = vi.fn();
    const shared = createSharedInput();

    await createStoryHubRelationExtractionHandlers({
      ...shared,
      isBusy: false,
      pipeline: null,
      runProfileExpansionFlow,
    }).continueExtraction();
    await createStoryHubRelationExtractionHandlers({
      ...shared,
      isBusy: false,
      pipeline: {
        candidates: [relationCandidate()],
        selectedIds: ['relation-candidate-maxim-alina'],
        stage: 'selecting',
      },
      runProfilePersistenceFlow,
    }).createSelectedProfiles();

    expect(runProfileExpansionFlow).not.toHaveBeenCalled();
    expect(runProfilePersistenceFlow).not.toHaveBeenCalled();
  });
});

function createSharedInput() {
  return {
    createLowPrecisionRuntimeSettings: vi.fn((settings) => settings),
    createRelation: vi.fn(),
    draftMarkdown: 'Максим и Алина спорят, но прикрывают друг друга.',
    ensureAssistantSession: vi.fn(async () => ({ id: 'session-1' })),
    entities: [
      storyEntity(),
      storyEntity({ id: 'character-alina', label: 'Алина', refSlug: 'CH_ALINA_1' }),
    ],
    getAssistantSettings: vi.fn(),
    listSessions: vi.fn(async (): Promise<readonly StoryHubSession[]> => []),
    project: { title: 'Летнее эхо' },
    projectId: 'project-1',
    relations: [storyRelation()],
    runConfig: createDefaultStoryExtractionRunConfig(),
    sendToolMessage: vi.fn(),
    setActionStatus: vi.fn(),
    setIsBusy: vi.fn(),
    setMapLoadState: vi.fn((updater: (current: StoryMapLoadState) => StoryMapLoadState) => updater),
    setPipeline: vi.fn(),
    updateSessionPrompt: vi.fn(),
  };
}
