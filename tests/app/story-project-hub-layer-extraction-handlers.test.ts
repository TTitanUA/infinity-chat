import { describe, expect, it, vi } from 'vitest';
import { createDefaultStoryExtractionRunConfig } from '@features/story/story-extraction-run-config';
import { createStoryHubLayerExtractionHandlers } from '@features/story/story-project-hub-layer-extraction-handlers';
import { getStoryHubLayerExtractionConfig } from '@features/story/story-project-hub-layer-extraction-config';
import type { StoryHubLayerProfile } from '@features/story/story-project-hub-layer-profile-runner';
import type { StoryLayerExtractionCandidate } from '@features/story/story-project-hub-layer-prompts';

const candidate = (
  overrides: Partial<StoryLayerExtractionCandidate> = {},
): StoryLayerExtractionCandidate => ({
  evidence: 'Алиса спорит с Марком.',
  id: 'candidate-alice',
  label: 'Алиса',
  name: 'Алиса',
  ...overrides,
});

const profile = (overrides: Partial<StoryHubLayerProfile> = {}): StoryHubLayerProfile => ({
  attributes: { name: 'Алиса' },
  candidateId: 'candidate-alice',
  label: 'Алиса',
  profileProse: 'Алиса держит конфликт сцены.',
  summary: 'держит конфликт',
  ...overrides,
});

describe('story-project-hub-layer-extraction-handlers', () => {
  it('opens the configuring stage from openConfig when the draft is ready', () => {
    const config = getStoryHubLayerExtractionConfig('characters');
    const shared = createSharedInput();

    createStoryHubLayerExtractionHandlers({
      ...shared,
      config,
      isBusy: false,
      messages: {
        actionFailure: 'Не удалось создать персонажей из черновика.',
        candidateSelectionEmpty: 'Выберите хотя бы одного кандидата.',
        draftEmpty: 'Сначала заполните черновик истории.',
        pipelineFailure: 'Не удалось найти персонажей в черновике.',
        profileSelectionEmpty: 'Выберите хотя бы одну карточку.',
      },
      pipeline: null,
    }).openConfig();

    expect(shared.setActionStatus).toHaveBeenCalledWith(null);
    expect(shared.setPipeline).toHaveBeenCalledWith({ stage: 'configuring' });
  });

  it('warns instead of opening the configuring stage when the draft is empty', () => {
    const config = getStoryHubLayerExtractionConfig('characters');
    const shared = createSharedInput();

    createStoryHubLayerExtractionHandlers({
      ...shared,
      config,
      draftMarkdown: '   ',
      isBusy: false,
      messages: {
        actionFailure: 'Не удалось создать персонажей из черновика.',
        candidateSelectionEmpty: 'Выберите хотя бы одного кандидата.',
        draftEmpty: 'Сначала заполните черновик истории.',
        pipelineFailure: 'Не удалось найти персонажей в черновике.',
        profileSelectionEmpty: 'Выберите хотя бы одну карточку.',
      },
      pipeline: null,
    }).openConfig();

    expect(shared.setActionStatus).toHaveBeenCalledWith({
      message: 'Сначала заполните черновик истории.',
      tone: 'warning',
    });
    expect(shared.setPipeline).not.toHaveBeenCalled();
  });

  it('starts candidate discovery and runs the layer candidate flow from the configuring stage', async () => {
    const config = getStoryHubLayerExtractionConfig('characters');
    const startCandidateDiscovery = vi.fn(() => true);
    const runCandidateExtractionFlow = vi.fn(async () => undefined);
    const shared = createSharedInput();

    const handlers = createStoryHubLayerExtractionHandlers({
      ...shared,
      config,
      isBusy: false,
      messages: {
        actionFailure: 'Не удалось создать персонажей из черновика.',
        candidateSelectionEmpty: 'Выберите хотя бы одного кандидата.',
        draftEmpty: 'Сначала заполните черновик истории.',
        pipelineFailure: 'Не удалось найти персонажей в черновике.',
        profileSelectionEmpty: 'Выберите хотя бы одну карточку.',
      },
      pipeline: { stage: 'configuring' },
      runCandidateExtractionFlow,
      startCandidateDiscovery,
    });

    await handlers.startExtraction();

    expect(startCandidateDiscovery).toHaveBeenCalledWith({
      draftMarkdown: 'Алиса спорит с Марком.',
      emptyDraftMessage: 'Сначала заполните черновик истории.',
      findingMessage: config.findingMessage,
      setActionStatus: shared.setActionStatus,
      setIsBusy: shared.setIsBusy,
      setPipeline: shared.setPipeline,
    });
    expect(runCandidateExtractionFlow).toHaveBeenCalledWith(
      expect.objectContaining({
        actionFailureMessage: 'Не удалось создать персонажей из черновика.',
        config,
        draftMarkdown: 'Алиса спорит с Марком.',
        entities: shared.entities,
        pipelineFailureMessage: 'Не удалось найти персонажей в черновике.',
        project: { title: 'Тихий город' },
        projectId: 'project-1',
        runConfig: shared.runConfig,
        setActionStatus: shared.setActionStatus,
        setIsBusy: shared.setIsBusy,
        setPipeline: shared.setPipeline,
      }),
    );
  });

  it('continues selected candidates through the layer profile expansion flow', async () => {
    const config = getStoryHubLayerExtractionConfig('locations');
    const selectedCandidate = candidate({ id: 'candidate-park', label: 'Старый парк' });
    const pipeline = {
      candidates: [selectedCandidate],
      selectedIds: [selectedCandidate.id],
      stage: 'selecting' as const,
    };
    const startCandidateExpansion = vi.fn(() => [selectedCandidate]);
    const runProfileExpansionFlow = vi.fn(async () => undefined);
    const shared = createSharedInput();

    const handlers = createStoryHubLayerExtractionHandlers({
      ...shared,
      config,
      isBusy: false,
      messages: {
        actionFailure: 'Не удалось создать локации из черновика.',
        candidateSelectionEmpty: 'Выберите хотя бы одну локацию.',
        draftEmpty: 'Сначала заполните черновик истории.',
        pipelineFailure: 'Не удалось найти локации в черновике.',
        profileSelectionEmpty: 'Выберите хотя бы одну карточку.',
      },
      pipeline,
      runProfileExpansionFlow,
      startCandidateExpansion,
    });

    await handlers.continueExtraction();

    expect(startCandidateExpansion).toHaveBeenCalledWith(
      pipeline,
      'Выберите хотя бы одну локацию.',
      shared.setPipeline,
      shared.setIsBusy,
    );
    expect(runProfileExpansionFlow).toHaveBeenCalledWith(
      expect.objectContaining({
        config,
        draftMarkdown: 'Алиса спорит с Марком.',
        pipelineState: pipeline,
        project: { title: 'Тихий город' },
        projectId: 'project-1',
        selectedCandidates: [selectedCandidate],
        setIsBusy: shared.setIsBusy,
        setPipeline: shared.setPipeline,
      }),
    );
  });

  it('persists selected profiles through the layer profile persistence flow', async () => {
    const config = getStoryHubLayerExtractionConfig('canon');
    const selectedProfile = profile({ candidateId: 'candidate-rule', label: 'Старый договор' });
    const pipeline = {
      profiles: [selectedProfile],
      selectedIds: [selectedProfile.candidateId],
      stage: 'review' as const,
    };
    const startProfilePersistence = vi.fn(() => [selectedProfile]);
    const runProfilePersistenceFlow = vi.fn(async () => undefined);
    const shared = createSharedInput();

    const handlers = createStoryHubLayerExtractionHandlers({
      ...shared,
      config,
      isBusy: false,
      messages: {
        actionFailure: 'Не удалось создать факты канона из черновика.',
        candidateSelectionEmpty: 'Выберите хотя бы один факт канона.',
        draftEmpty: 'Сначала заполните черновик истории.',
        pipelineFailure: 'Не удалось найти факты канона в черновике.',
        profileSelectionEmpty: 'Выберите хотя бы одну карточку.',
      },
      pipeline,
      runProfilePersistenceFlow,
      startProfilePersistence,
    });

    await handlers.createSelectedProfiles();

    expect(startProfilePersistence).toHaveBeenCalledWith(
      pipeline,
      'Выберите хотя бы одну карточку.',
      shared.setPipeline,
      shared.setIsBusy,
    );
    expect(runProfilePersistenceFlow).toHaveBeenCalledWith(
      expect.objectContaining({
        config,
        createEntity: shared.createEntity,
        profiles: [selectedProfile],
        projectId: 'project-1',
        setActionStatus: shared.setActionStatus,
        setIsBusy: shared.setIsBusy,
        setMapLoadState: shared.setMapLoadState,
        setPipeline: shared.setPipeline,
      }),
    );
  });

  it('keeps guarded handlers quiet when the current state cannot run that step', async () => {
    const config = getStoryHubLayerExtractionConfig('groups');
    const runCandidateExtractionFlow = vi.fn();
    const runProfileExpansionFlow = vi.fn();
    const runProfilePersistenceFlow = vi.fn();
    const shared = createSharedInput();
    const messages = {
      actionFailure: 'Не удалось создать группы из черновика.',
      candidateSelectionEmpty: 'Выберите хотя бы одну группу.',
      draftEmpty: 'Сначала заполните черновик истории.',
      pipelineFailure: 'Не удалось найти группы в черновике.',
      profileSelectionEmpty: 'Выберите хотя бы одну карточку.',
    };

    await createStoryHubLayerExtractionHandlers({
      ...shared,
      config,
      isBusy: false,
      messages,
      pipeline: null,
      runCandidateExtractionFlow,
    }).startExtraction();
    await createStoryHubLayerExtractionHandlers({
      ...shared,
      config,
      isBusy: false,
      messages,
      pipeline: null,
      runProfileExpansionFlow,
    }).continueExtraction();
    await createStoryHubLayerExtractionHandlers({
      ...shared,
      config,
      isBusy: false,
      messages,
      pipeline: {
        candidates: [candidate()],
        selectedIds: ['candidate-alice'],
        stage: 'selecting',
      },
      runProfilePersistenceFlow,
    }).createSelectedProfiles();

    expect(runCandidateExtractionFlow).not.toHaveBeenCalled();
    expect(runProfileExpansionFlow).not.toHaveBeenCalled();
    expect(runProfilePersistenceFlow).not.toHaveBeenCalled();
  });
});

function createSharedInput() {
  return {
    createEntity: vi.fn(),
    createLowPrecisionRuntimeSettings: vi.fn((settings) => settings),
    draftMarkdown: 'Алиса спорит с Марком.',
    ensureAssistantSession: vi.fn(async () => ({ id: 'session-1' })),
    entities: [],
    getAssistantSettings: vi.fn(),
    listProfileFields: vi.fn(),
    listSessions: vi.fn(),
    project: { title: 'Тихий город' },
    projectId: 'project-1',
    runConfig: createDefaultStoryExtractionRunConfig(),
    sendToolMessage: vi.fn(),
    setActionStatus: vi.fn(),
    setIsBusy: vi.fn(),
    setMapLoadState: vi.fn(),
    setPipeline: vi.fn(),
    updateSessionPrompt: vi.fn(),
  };
}
