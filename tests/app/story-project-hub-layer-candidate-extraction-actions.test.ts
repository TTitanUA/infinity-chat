import { describe, expect, it, vi } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import { getStoryHubLayerExtractionConfig } from '@features/story/story-project-hub-layer-extraction-config';
import { runStoryHubLayerCandidateExtractionFlow } from '@features/story/story-project-hub-layer-candidate-extraction-actions';
import type {
  StoryHubLayerCandidateExtractionInput,
  StoryHubLayerCandidateExtractionResult,
  StoryHubLayerCandidateSession,
} from '@features/story/story-project-hub-layer-candidate-runner';
import type { StoryCodexEntity } from '@features/story/story-project-hub-map-model';
import type { StoryLayerExtractionCandidate } from '@features/story/story-project-hub-layer-prompts';

const assistantSettings = (
  overrides: Partial<IpcResponse<'projectAiChats:getSettings'>> = {},
): IpcResponse<'projectAiChats:getSettings'> => ({
  chatKey: 'story-layer-characters',
  chatModelId: 'model-chat',
  createdAt: '2026-06-07T00:00:00.000Z',
  id: 'settings-1',
  projectId: 'project-1',
  providerId: 'provider-local',
  settings: {},
  temperature: 0.7,
  topP: 1,
  updatedAt: '2026-06-07T00:00:00.000Z',
  ...overrides,
});

const storyEntity = (overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity => ({
  attributes: {},
  createdAt: '2026-06-07T00:00:00.000Z',
  id: 'character-existing',
  kindId: 'character',
  label: 'Существующий',
  projectId: 'project-1',
  refSlug: 'CH_EXISTING_1',
  status: 'active',
  summary: '',
  updatedAt: '2026-06-07T00:00:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const candidate = (
  overrides: Partial<StoryLayerExtractionCandidate> = {},
): StoryLayerExtractionCandidate => ({
  evidence: 'Алиса спорит с Марком.',
  id: 'candidate-alice',
  label: 'Алиса',
  name: 'Алиса',
  ...overrides,
});

describe('story-project-hub-layer-candidate-extraction-actions', () => {
  it('runs layer candidate extraction dependencies and applies finding plus candidate result states', async () => {
    const config = getStoryHubLayerExtractionConfig('characters');
    const sessions: StoryHubLayerCandidateSession[] = [{ id: 'session-existing' }];
    const entities = [storyEntity()];
    const foundCandidate = candidate();
    const calls: string[] = [];
    const setPipeline = vi.fn((value: unknown) => {
      calls.push(`pipeline:${JSON.stringify(value)}`);
    });
    const setIsBusy = vi.fn((value: false) => {
      calls.push(`busy:${String(value)}`);
    });
    const setActionStatus = vi.fn((value: unknown) => {
      calls.push(`status:${JSON.stringify(value)}`);
    });
    const runCandidateExtraction = vi.fn(
      async (
        input: StoryHubLayerCandidateExtractionInput<StoryHubLayerCandidateSession>,
      ): Promise<StoryHubLayerCandidateExtractionResult> => {
        input.onValidationFindingMessage?.('Проверяю персонажей.');

        return {
          candidates: [foundCandidate],
          status: 'candidates',
        };
      },
    );

    await runStoryHubLayerCandidateExtractionFlow({
      actionFailureMessage: 'Не удалось создать персонажей из черновика.',
      config,
      createLowPrecisionRuntimeSettings: (settings) => settings,
      draftMarkdown: 'Алиса спорит с Марком.',
      ensureAssistantSession: vi.fn(async () => ({ id: 'session-1' })),
      entities,
      getAssistantSettings: vi.fn(async () => assistantSettings()),
      listSessions: vi.fn(async () => sessions),
      pipelineFailureMessage: 'Не удалось найти персонажей в черновике.',
      project: { title: 'Летнее эхо' },
      projectId: 'project-1',
      runCandidateExtraction,
      sendToolMessage: vi.fn(),
      setActionStatus,
      setIsBusy,
      setPipeline,
      updateSessionPrompt: vi.fn(async () => undefined),
    });

    expect(runCandidateExtraction).toHaveBeenCalledWith(
      expect.objectContaining({
        assistantSettings: expect.objectContaining({ chatKey: 'story-layer-characters' }),
        config,
        draftMarkdown: 'Алиса спорит с Марком.',
        entities,
        project: { title: 'Летнее эхо' },
        projectId: 'project-1',
        sessions,
      }),
    );
    expect(setPipeline).toHaveBeenNthCalledWith(1, {
      message: 'Проверяю персонажей.',
      stage: 'finding',
    });
    expect(setPipeline).toHaveBeenNthCalledWith(2, {
      candidates: [foundCandidate],
      selectedIds: ['candidate-alice'],
      stage: 'selecting',
    });
    expect(setIsBusy).toHaveBeenCalledWith(false);
    expect(setActionStatus).not.toHaveBeenCalled();
    expect(calls.at(-1)).toBe('busy:false');
  });

  it('applies candidate extraction failure state when the runner throws', async () => {
    const config = getStoryHubLayerExtractionConfig('groups');
    const setPipeline = vi.fn();
    const setIsBusy = vi.fn();
    const setActionStatus = vi.fn();

    await runStoryHubLayerCandidateExtractionFlow({
      actionFailureMessage: 'Не удалось создать группы из черновика.',
      config,
      createLowPrecisionRuntimeSettings: (settings) => settings,
      draftMarkdown: 'Семья спорит из-за тайны.',
      ensureAssistantSession: vi.fn(async () => ({ id: 'session-1' })),
      entities: [],
      getAssistantSettings: vi.fn(async () => assistantSettings({ chatKey: config.chatKey })),
      listSessions: vi.fn(async () => []),
      pipelineFailureMessage: 'Не удалось найти группы в черновике.',
      project: { title: 'Летнее эхо' },
      projectId: 'project-1',
      runCandidateExtraction: vi.fn(async () => {
        throw new Error('runner failed');
      }),
      sendToolMessage: vi.fn(),
      setActionStatus,
      setIsBusy,
      setPipeline,
      updateSessionPrompt: vi.fn(async () => undefined),
    });

    expect(setActionStatus).toHaveBeenCalledWith({
      message: 'Не удалось создать группы из черновика.',
      tone: 'danger',
    });
    expect(setPipeline).toHaveBeenCalledWith({
      message: 'Не удалось найти группы в черновике.',
      stage: 'error',
    });
    expect(setIsBusy).toHaveBeenCalledWith(false);
  });

  it('applies candidate extraction failure state when source entity loading throws', async () => {
    const config = getStoryHubLayerExtractionConfig('canon');
    const setPipeline = vi.fn();
    const setIsBusy = vi.fn();
    const setActionStatus = vi.fn();
    const runCandidateExtraction = vi.fn();

    await runStoryHubLayerCandidateExtractionFlow({
      actionFailureMessage: 'Не удалось создать факты канона из черновика.',
      config,
      createLowPrecisionRuntimeSettings: (settings) => settings,
      draftMarkdown: 'Старый договор запрещает магию.',
      ensureAssistantSession: vi.fn(async () => ({ id: 'session-1' })),
      entities: async () => {
        throw new Error('entities failed');
      },
      getAssistantSettings: vi.fn(async () => assistantSettings({ chatKey: config.chatKey })),
      listSessions: vi.fn(async () => []),
      pipelineFailureMessage: 'Не удалось найти факты канона в черновике.',
      project: { title: 'Летнее эхо' },
      projectId: 'project-1',
      runCandidateExtraction,
      sendToolMessage: vi.fn(),
      setActionStatus,
      setIsBusy,
      setPipeline,
      updateSessionPrompt: vi.fn(async () => undefined),
    });

    expect(runCandidateExtraction).not.toHaveBeenCalled();
    expect(setActionStatus).toHaveBeenCalledWith({
      message: 'Не удалось создать факты канона из черновика.',
      tone: 'danger',
    });
    expect(setPipeline).toHaveBeenCalledWith({
      message: 'Не удалось найти факты канона в черновике.',
      stage: 'error',
    });
    expect(setIsBusy).toHaveBeenCalledWith(false);
  });
});
