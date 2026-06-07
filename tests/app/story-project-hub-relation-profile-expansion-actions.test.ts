import { describe, expect, it, vi } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import type { StoryCodexEntity } from '@features/story/story-project-hub-map-model';
import { runStoryHubRelationProfileExpansionFlow } from '@features/story/story-project-hub-relation-profile-expansion-actions';
import type {
  StoryHubRelationProfile,
  StoryHubRelationProfileExpansionInput,
  StoryHubRelationProfileExpansionResult,
  StoryHubRelationProfileSession,
} from '@features/story/story-project-hub-relation-profile-runner';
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
  refSlug: 'CH_MAKSIM_1',
  status: 'active',
  summary: '',
  updatedAt: '2026-06-07T00:00:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const relationCandidate = (
  overrides: Partial<RelationExtractionCandidate> = {},
): RelationExtractionCandidate => ({
  evidence: 'Максим и Алина конфликтуют как брат и сестра.',
  id: 'relation-candidate-0-siblings',
  label: 'Максим (CH_MAKSIM_1) -> Алина (CH_ALINA_1): брат/сестра',
  name: 'брат/сестра',
  relationType: 'брат/сестра',
  sourceEntityId: 'character-maxim',
  sourceLabel: 'Максим (CH_MAKSIM_1)',
  sourceRefSlug: 'CH_MAKSIM_1',
  strength: -25,
  targetEntityId: 'character-alina',
  targetLabel: 'Алина (CH_ALINA_1)',
  targetRefSlug: 'CH_ALINA_1',
  ...overrides,
});

const relationProfile = (
  overrides: Partial<StoryHubRelationProfile> = {},
): StoryHubRelationProfile => ({
  attributes: { dynamics: 'проверяют доверие' },
  candidateId: 'relation-candidate-0-siblings',
  label: 'Максим (CH_MAKSIM_1) -> Алина (CH_ALINA_1): брат/сестра',
  profileProse: 'Связь держит семейный конфликт.',
  relationType: 'брат/сестра',
  sourceEntityId: 'character-maxim',
  strength: -30,
  summary: 'Брат и сестра близки, но конфликтуют.',
  targetEntityId: 'character-alina',
  ...overrides,
});

describe('story-project-hub-relation-profile-expansion-actions', () => {
  it('runs relation profile expansion dependencies and applies progress plus result states', async () => {
    const selectedCandidate = relationCandidate();
    const sessions: StoryHubRelationProfileSession[] = [{ id: 'session-existing' }];
    const entities = [
      storyEntity(),
      storyEntity({
        id: 'character-alina',
        label: 'Алина',
        refSlug: 'CH_ALINA_1',
      }),
    ];
    const calls: string[] = [];
    const setPipeline = vi.fn((value: unknown) => {
      calls.push(`pipeline:${JSON.stringify(value)}`);
    });
    const setIsBusy = vi.fn((value: false) => {
      calls.push(`busy:${String(value)}`);
    });
    const runProfileExpansion = vi.fn(
      async (
        input: StoryHubRelationProfileExpansionInput<StoryHubRelationProfileSession>,
      ): Promise<StoryHubRelationProfileExpansionResult> => {
        input.onProgress?.({
          candidate: selectedCandidate,
          done: 0,
          total: 1,
        });

        return {
          profiles: [relationProfile()],
          status: 'profiles',
        };
      },
    );

    await runStoryHubRelationProfileExpansionFlow({
      createCreativeRuntimeSettings: (settings) => settings,
      createLowPrecisionRuntimeSettings: (settings) => settings,
      draftMarkdown: 'Максим злится на Алину.',
      ensureAssistantSession: vi.fn(async () => ({ id: 'session-1' })),
      entities,
      getAssistantSettings: vi.fn(async () => assistantSettings()),
      listSessions: vi.fn(async () => sessions),
      pipelineState: {
        candidates: [selectedCandidate],
        selectedIds: [selectedCandidate.id],
      },
      project: { title: 'Летнее эхо' },
      projectId: 'project-1',
      runProfileExpansion,
      selectedCandidates: [selectedCandidate],
      sendToolMessage: vi.fn(),
      setIsBusy,
      setPipeline,
      updateSessionPrompt: vi.fn(async () => undefined),
    });

    expect(runProfileExpansion).toHaveBeenCalledWith(
      expect.objectContaining({
        assistantSettings: expect.objectContaining({ chatKey: 'story-relations' }),
        draftMarkdown: 'Максим злится на Алину.',
        entities,
        project: { title: 'Летнее эхо' },
        projectId: 'project-1',
        selectedCandidates: [selectedCandidate],
        sessions,
      }),
    );
    expect(setPipeline).toHaveBeenNthCalledWith(1, {
      candidates: [selectedCandidate],
      currentLabel: 'Максим (CH_MAKSIM_1) -> Алина (CH_ALINA_1): брат/сестра',
      done: 0,
      selectedIds: [selectedCandidate.id],
      stage: 'expanding',
      total: 1,
    });
    expect(setPipeline).toHaveBeenNthCalledWith(2, {
      profiles: [relationProfile()],
      selectedIds: ['relation-candidate-0-siblings'],
      stage: 'review',
    });
    expect(setIsBusy).toHaveBeenCalledWith(false);
    expect(calls.at(-1)).toBe('busy:false');
  });

  it('applies the relation profile failure state when expansion throws', async () => {
    const selectedCandidate = relationCandidate();
    const setPipeline = vi.fn();
    const setIsBusy = vi.fn();

    await runStoryHubRelationProfileExpansionFlow({
      createCreativeRuntimeSettings: (settings) => settings,
      createLowPrecisionRuntimeSettings: (settings) => settings,
      draftMarkdown: 'Максим злится на Алину.',
      ensureAssistantSession: vi.fn(async () => ({ id: 'session-1' })),
      entities: [],
      getAssistantSettings: vi.fn(async () => assistantSettings()),
      listSessions: vi.fn(async () => []),
      pipelineState: {
        candidates: [selectedCandidate],
        selectedIds: [selectedCandidate.id],
      },
      project: { title: 'Летнее эхо' },
      projectId: 'project-1',
      runProfileExpansion: vi.fn(async () => {
        throw new Error('runner failed');
      }),
      selectedCandidates: [selectedCandidate],
      sendToolMessage: vi.fn(),
      setIsBusy,
      setPipeline,
      updateSessionPrompt: vi.fn(async () => undefined),
    });

    expect(setPipeline).toHaveBeenCalledWith({
      message: 'Не удалось подготовить профили связей.',
      stage: 'error',
    });
    expect(setIsBusy).toHaveBeenCalledWith(false);
  });
});
