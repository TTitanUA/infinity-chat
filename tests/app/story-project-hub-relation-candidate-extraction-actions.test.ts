import { describe, expect, it, vi } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import { runStoryHubRelationCandidateExtractionFlow } from '@features/story/story-project-hub-relation-candidate-extraction-actions';
import type {
  StoryHubRelationCandidateExtractionInput,
  StoryHubRelationCandidateExtractionResult,
  StoryHubRelationCandidateSession,
} from '@features/story/story-project-hub-relation-candidate-runner';
import type {
  StoryCodexEntity,
  StoryCodexRelation,
} from '@features/story/story-project-hub-map-model';
import type { RelationExtractionCandidate } from '@features/story/story-relation-ai-tools';

const assistantSettings = (
  overrides: Partial<IpcResponse<'projectAiChats:getSettings'>> = {},
): IpcResponse<'projectAiChats:getSettings'> => ({
  chatKey: 'story-relations',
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
  id: 'character-maxim',
  kindId: 'character',
  label: 'Максим',
  projectId: 'project-1',
  refSlug: 'CH_MAXIM_1',
  status: 'active',
  summary: '',
  updatedAt: '2026-06-07T00:00:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const storyRelation = (overrides: Partial<StoryCodexRelation> = {}): StoryCodexRelation => ({
  attributes: {},
  createdAt: '2026-06-07T00:00:00.000Z',
  id: 'relation-existing',
  projectId: 'project-1',
  relationType: 'знакомы',
  sourceEntityId: 'character-maxim',
  status: 'active',
  strength: 20,
  targetEntityId: 'character-alina',
  updatedAt: '2026-06-07T00:00:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const relationCandidate = (
  overrides: Partial<RelationExtractionCandidate> = {},
): RelationExtractionCandidate => ({
  evidence: 'Максим и Алина действуют вместе.',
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

describe('story-project-hub-relation-candidate-extraction-actions', () => {
  it('runs relation candidate extraction dependencies and applies finding plus candidate result states', async () => {
    const sessions: StoryHubRelationCandidateSession[] = [{ id: 'session-existing' }];
    const activeEntities = [
      storyEntity(),
      storyEntity({ id: 'character-alina', label: 'Алина', refSlug: 'CH_ALINA_1' }),
    ];
    const entities = [
      ...activeEntities,
      storyEntity({
        id: 'character-archived',
        label: 'Архивный',
        refSlug: 'CH_ARCHIVED_1',
        status: 'archived',
      }),
    ];
    const relations = [storyRelation()];
    const foundCandidate = relationCandidate();
    const calls: string[] = [];
    const setPipeline = vi.fn((value: unknown) => {
      calls.push(`pipeline:${JSON.stringify(value)}`);
    });
    const setIsBusy = vi.fn((value: boolean) => {
      calls.push(`busy:${String(value)}`);
    });
    const setActionStatus = vi.fn((value: unknown) => {
      calls.push(`status:${JSON.stringify(value)}`);
    });
    const runCandidateExtraction = vi.fn(
      async (
        input: StoryHubRelationCandidateExtractionInput<StoryHubRelationCandidateSession>,
      ): Promise<StoryHubRelationCandidateExtractionResult> => {
        input.onFindingMessage?.('Проверяю связи.');

        return {
          candidates: [foundCandidate],
          status: 'candidates',
        };
      },
    );

    await runStoryHubRelationCandidateExtractionFlow({
      createLowPrecisionRuntimeSettings: (settings) => settings,
      draftMarkdown: 'Максим и Алина спорят, но прикрывают друг друга.',
      ensureAssistantSession: vi.fn(async () => ({ id: 'session-1' })),
      entities,
      getAssistantSettings: vi.fn(async () => assistantSettings()),
      isBusy: false,
      listSessions: vi.fn(async () => sessions),
      project: { title: 'Летнее эхо' },
      projectId: 'project-1',
      relations,
      runCandidateExtraction,
      sendToolMessage: vi.fn(),
      setActionStatus,
      setIsBusy,
      setPipeline,
      toolId: 'characters',
      updateSessionPrompt: vi.fn(async () => undefined),
    });

    expect(runCandidateExtraction).toHaveBeenCalledWith(
      expect.objectContaining({
        assistantSettings: expect.objectContaining({ chatKey: 'story-relations' }),
        draftMarkdown: 'Максим и Алина спорят, но прикрывают друг друга.',
        entities: activeEntities,
        project: { title: 'Летнее эхо' },
        projectId: 'project-1',
        relationTool: expect.objectContaining({ id: 'characters' }),
        relations,
        sessions,
      }),
    );
    expect(setPipeline).toHaveBeenNthCalledWith(1, {
      message: 'Ищу связи: создать связи персонажей.',
      stage: 'finding',
    });
    expect(setPipeline).toHaveBeenNthCalledWith(2, {
      message: 'Проверяю связи.',
      stage: 'finding',
    });
    expect(setPipeline).toHaveBeenNthCalledWith(3, {
      candidates: [foundCandidate],
      selectedIds: ['relation-candidate-maxim-alina'],
      stage: 'selecting',
    });
    expect(setActionStatus).toHaveBeenCalledWith(null);
    expect(calls.at(-1)).toBe('busy:false');
  });

  it('applies relation tool preflight warnings before starting extraction', async () => {
    const setPipeline = vi.fn();
    const setIsBusy = vi.fn();
    const setActionStatus = vi.fn();
    const runCandidateExtraction = vi.fn();

    await runStoryHubRelationCandidateExtractionFlow({
      createLowPrecisionRuntimeSettings: (settings) => settings,
      draftMarkdown: 'Максим живет рядом с парком.',
      ensureAssistantSession: vi.fn(async () => ({ id: 'session-1' })),
      entities: [
        storyEntity(),
        storyEntity({
          id: 'location-park',
          kindId: 'location',
          label: 'Парк',
          refSlug: 'LC_PARK_1',
        }),
      ],
      getAssistantSettings: vi.fn(async () => assistantSettings()),
      isBusy: false,
      listSessions: vi.fn(async () => []),
      project: { title: 'Летнее эхо' },
      projectId: 'project-1',
      relations: [],
      runCandidateExtraction,
      sendToolMessage: vi.fn(),
      setActionStatus,
      setIsBusy,
      setPipeline,
      toolId: 'characters',
      updateSessionPrompt: vi.fn(async () => undefined),
    });

    expect(setActionStatus).toHaveBeenCalledWith({
      message: 'Для связей персонажей нужно хотя бы два персонажа.',
      tone: 'warning',
    });
    expect(setIsBusy).not.toHaveBeenCalled();
    expect(setPipeline).not.toHaveBeenCalled();
    expect(runCandidateExtraction).not.toHaveBeenCalled();
  });

  it('applies relation candidate extraction failure state when the runner throws', async () => {
    const setPipeline = vi.fn();
    const setIsBusy = vi.fn();
    const setActionStatus = vi.fn();

    await runStoryHubRelationCandidateExtractionFlow({
      createLowPrecisionRuntimeSettings: (settings) => settings,
      draftMarkdown: 'Максим и Алина спорят.',
      ensureAssistantSession: vi.fn(async () => ({ id: 'session-1' })),
      entities: [
        storyEntity(),
        storyEntity({ id: 'character-alina', label: 'Алина', refSlug: 'CH_ALINA_1' }),
      ],
      getAssistantSettings: vi.fn(async () => assistantSettings()),
      isBusy: false,
      listSessions: vi.fn(async () => []),
      project: { title: 'Летнее эхо' },
      projectId: 'project-1',
      relations: [],
      runCandidateExtraction: vi.fn(async () => {
        throw new Error('runner failed');
      }),
      sendToolMessage: vi.fn(),
      setActionStatus,
      setIsBusy,
      setPipeline,
      toolId: 'characters',
      updateSessionPrompt: vi.fn(async () => undefined),
    });

    expect(setActionStatus).toHaveBeenLastCalledWith({
      message: 'Не удалось создать связи из черновика.',
      tone: 'danger',
    });
    expect(setPipeline).toHaveBeenLastCalledWith({
      message: 'Не удалось найти связи в черновике.',
      stage: 'error',
    });
    expect(setIsBusy).toHaveBeenLastCalledWith(false);
  });
});
