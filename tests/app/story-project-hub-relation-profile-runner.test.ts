import { describe, expect, it, vi } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  STORY_EXTRACTION_LANGUAGE_RULE,
  applyStoryExtractionRunConfigPatch,
  createDefaultStoryExtractionRunConfig,
} from '@features/story/story-extraction-run-config';
import type { StoryCodexEntity } from '@features/story/story-project-hub-map-model';
import type { RelationExtractionCandidate } from '@features/story/story-relation-ai-tools';
import { runStoryHubRelationProfileExpansion } from '@features/story/story-project-hub-relation-profile-runner';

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

describe('story-project-hub-relation-profile-runner', () => {
  it('runs prose and normalization passes while preserving relation candidate identity', async () => {
    const selectedCandidate = relationCandidate();
    const ensureAssistantSession = vi.fn(async () => ({ id: 'session-1' }));
    const updateSessionPrompt = vi.fn(async () => undefined);
    const onProgress = vi.fn();
    const sendToolMessage = vi
      .fn()
      .mockResolvedValueOnce({
        assistantMessage: {
          content:
            'Максим и Алина остаются близкими, но обида превращает связь в открытый конфликт.',
        },
      })
      .mockResolvedValueOnce({
        assistantMessage: {
          content: JSON.stringify({
            tool: 'relations.normalize_profile',
            relation: {
              dynamics: 'они проверяют доверие друг друга в каждой семейной сцене',
              evidence: 'в черновике Максим злится на Алину',
              relationType: 'брат/сестра',
              sourceEntityId: 'wrong-source',
              strength: -30,
              summary: 'Брат и сестра близки, но сейчас конфликтуют.',
              targetEntityId: 'wrong-target',
              tension: 'обида Максима на внимание родителей к Алине',
            },
          }),
        },
      });

    const runConfig = applyStoryExtractionRunConfigPatch(createDefaultStoryExtractionRunConfig(), {
      customInstruction: 'Пиши связь только по-русски.',
      temperature: 0.6,
    });
    const result = await runStoryHubRelationProfileExpansion({
      assistantSettings: assistantSettings(),
      createLowPrecisionRuntimeSettings: (settings) =>
        settings === undefined ? undefined : { ...settings, temperature: 0.2 },
      draftMarkdown: 'Максим злится на Алину, потому что родители уделяют ей больше внимания.',
      ensureAssistantSession,
      entities: [
        storyEntity(),
        storyEntity({
          id: 'character-alina',
          label: 'Алина',
          refSlug: 'CH_ALINA_1',
        }),
      ],
      onProgress,
      project: { title: 'Летнее эхо' },
      projectId: 'project-1',
      runConfig,
      selectedCandidates: [selectedCandidate],
      sendToolMessage,
      sessions: [{ id: 'session-existing' }],
      updateSessionPrompt,
    });

    expect(result).toMatchObject({
      profiles: [
        {
          candidateId: 'relation-candidate-0-siblings',
          label: 'Максим (CH_MAKSIM_1) -> Алина (CH_ALINA_1): брат/сестра',
          profileProse:
            'Максим и Алина остаются близкими, но обида превращает связь в открытый конфликт.',
          relationType: 'брат/сестра',
          sourceEntityId: 'character-maxim',
          strength: -30,
          summary: 'Брат и сестра близки, но сейчас конфликтуют.',
          targetEntityId: 'character-alina',
        },
      ],
      status: 'profiles',
    });
    expect(result.status === 'profiles' ? result.profiles[0]?.attributes : {}).toMatchObject({
      sourceNodeId: 'relation-candidate-0-siblings',
      storyRelationProfileVersion: 1,
      // Only summary is stored now — dynamics/tension are no longer persisted.
      summary: 'Брат и сестра близки, но сейчас конфликтуют.',
    });
    expect(ensureAssistantSession).toHaveBeenCalledWith(
      expect.objectContaining({
        layerId: 'relations',
        projectId: 'project-1',
        sessionKind: 'story-relations',
        sessionTitle: 'AI связи',
        sessions: [{ id: 'session-existing' }],
      }),
    );
    expect(onProgress).toHaveBeenCalledWith({
      candidate: selectedCandidate,
      done: 0,
      total: 1,
    });
    expect(updateSessionPrompt).toHaveBeenCalledTimes(2);
    expect(sendToolMessage).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        content: 'Составь профиль связи: Максим (CH_MAKSIM_1) -> Алина (CH_ALINA_1): брат/сестра',
        runtimeSettings: expect.objectContaining({ temperature: 0.6 }),
        sessionId: 'session-1',
      }),
    );
    expect(sendToolMessage).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        content:
          'Нормализуй профиль связи: Максим (CH_MAKSIM_1) -> Алина (CH_ALINA_1): брат/сестра',
        runtimeSettings: expect.objectContaining({ temperature: 0.2 }),
        sessionId: 'session-1',
      }),
    );

    const proseSystemPrompt = updateSessionPrompt.mock.calls[0]?.[0]?.systemPrompt ?? '';
    const normalizeSystemPrompt = updateSessionPrompt.mock.calls[1]?.[0]?.systemPrompt ?? '';

    expect(proseSystemPrompt).toContain(STORY_EXTRACTION_LANGUAGE_RULE);
    expect(proseSystemPrompt).toContain('Пиши связь только по-русски.');
    expect(normalizeSystemPrompt).toContain(STORY_EXTRACTION_LANGUAGE_RULE);
    expect(normalizeSystemPrompt).not.toContain('Пиши связь только по-русски.');
  });

  it('returns the relation empty-profile message when normalization yields no profiles', async () => {
    const result = await runStoryHubRelationProfileExpansion({
      assistantSettings: null,
      createLowPrecisionRuntimeSettings: (settings) => settings,
      draftMarkdown: 'Максим злится на Алину.',
      ensureAssistantSession: vi.fn(async () => ({ id: 'session-1' })),
      entities: [],
      project: { title: 'Летнее эхо' },
      projectId: 'project-1',
      selectedCandidates: [relationCandidate()],
      sendToolMessage: vi
        .fn()
        .mockResolvedValueOnce({ assistantMessage: { content: 'profile prose' } })
        .mockResolvedValueOnce({ assistantMessage: { content: 'без JSON' } }),
      sessions: [],
      updateSessionPrompt: vi.fn(async () => undefined),
    });

    expect(result).toEqual({
      message: 'AI не вернул структурированные карточки связей.',
      status: 'empty',
    });
  });
});
