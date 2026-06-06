import { describe, expect, it, vi } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import type {
  StoryCodexEntity,
  StoryCodexRelation,
} from '@features/story/story-project-hub-map-model';
import { runStoryHubRelationCandidateExtraction } from '@features/story/story-project-hub-relation-candidate-runner';
import { getRelationToolConfig } from '@features/story/story-project-hub-relation-tools';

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

const storyRelation = (overrides: Partial<StoryCodexRelation> = {}): StoryCodexRelation => ({
  attributes: {},
  createdAt: '2026-06-07T00:00:00.000Z',
  id: 'relation-existing',
  projectId: 'project-1',
  relationType: 'старый конфликт',
  sourceEntityId: 'character-maxim',
  status: 'active',
  strength: -20,
  summary: '',
  targetEntityId: 'character-alina',
  updatedAt: '2026-06-07T00:00:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

describe('story-project-hub-relation-candidate-runner', () => {
  it('runs relation scout passes and validation through injected side effects', async () => {
    const relationTool = getRelationToolConfig('characters');
    const ensureAssistantSession = vi.fn(async () => ({ id: 'session-1' }));
    const updateSessionPrompt = vi.fn(async () => undefined);
    const onFindingMessage = vi.fn();
    const sendToolMessage = vi
      .fn()
      .mockResolvedValueOnce({ assistantMessage: { content: 'social scout text' } })
      .mockResolvedValueOnce({ assistantMessage: { content: 'family scout text' } })
      .mockResolvedValueOnce({ assistantMessage: { content: 'pair scout text' } })
      .mockResolvedValueOnce({
        assistantMessage: {
          content: JSON.stringify({
            tool: 'relations.validate_candidates',
            summary: 'Собрал связи персонажей.',
            candidates: [
              {
                evidence: 'Максим и Алина конфликтуют как брат и сестра.',
                relationType: 'брат/сестра',
                sourceRefSlug: 'CH_MAKSIM_1',
                strength: -25,
                targetRefSlug: 'CH_ALINA_1',
              },
              {
                evidence: 'Дом не относится к тулу персонажей.',
                relationType: 'живет летом',
                sourceRefSlug: 'CH_MAKSIM_1',
                strength: 30,
                targetRefSlug: 'LOC_HOUSE_1',
              },
            ],
          }),
        },
      });

    const result = await runStoryHubRelationCandidateExtraction({
      assistantSettings: assistantSettings(),
      createLowPrecisionRuntimeSettings: (settings) =>
        settings === undefined ? undefined : { ...settings, temperature: 0.2 },
      draftMarkdown: 'Максим злится на Алину. Летом они живут в доме бабушки.',
      ensureAssistantSession,
      entities: [
        storyEntity(),
        storyEntity({
          id: 'character-alina',
          label: 'Алина',
          refSlug: 'CH_ALINA_1',
        }),
        storyEntity({
          id: 'location-house',
          kindId: 'location',
          label: 'Дом бабушки',
          refSlug: 'LOC_HOUSE_1',
        }),
      ],
      onFindingMessage,
      project: { title: 'Летнее эхо' },
      projectId: 'project-1',
      relationTool,
      relations: [storyRelation({ status: 'archived' })],
      sendToolMessage,
      sessions: [{ id: 'session-existing' }],
      updateSessionPrompt,
    });

    expect(result).toMatchObject({
      candidates: [
        {
          evidence: 'Максим и Алина конфликтуют как брат и сестра.',
          label: 'Максим (CH_MAKSIM_1) -> Алина (CH_ALINA_1): брат/сестра',
          relationType: 'брат/сестра',
          sourceEntityId: 'character-maxim',
          sourceRefSlug: 'CH_MAKSIM_1',
          strength: -25,
          targetEntityId: 'character-alina',
          targetRefSlug: 'CH_ALINA_1',
        },
      ],
      status: 'candidates',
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
    expect(onFindingMessage.mock.calls.map(([message]) => message)).toEqual([
      'Ищу социальные связи персонажей, групп и семьи.',
      'Проверяю родственную сетку персонажей.',
      'Проверяю матрицу пар персонажей.',
      'Проверяю связи и привязываю их к refSlug отдельным AI-проходом.',
    ]);
    expect(updateSessionPrompt).toHaveBeenCalledTimes(5);
    expect(sendToolMessage).toHaveBeenCalledTimes(4);
    expect(sendToolMessage).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        content: expect.stringContaining('Категория прохода: social_relations'),
        projectId: 'project-1',
        runtimeSettings: expect.objectContaining({ temperature: 0.2 }),
        sessionId: 'session-1',
      }),
    );
    expect(sendToolMessage).toHaveBeenNthCalledWith(
      4,
      expect.objectContaining({
        content: expect.stringContaining('relations.validate_candidates'),
        runtimeSettings: expect.objectContaining({ temperature: 0.2 }),
      }),
    );
  });

  it('returns the relation empty-tool-call message when validation does not include expected JSON', async () => {
    const result = await runStoryHubRelationCandidateExtraction({
      assistantSettings: null,
      createLowPrecisionRuntimeSettings: (settings) => settings,
      draftMarkdown: 'Максим злится на Алину.',
      ensureAssistantSession: vi.fn(async () => ({ id: 'session-1' })),
      entities: [
        storyEntity(),
        storyEntity({
          id: 'character-alina',
          label: 'Алина',
          refSlug: 'CH_ALINA_1',
        }),
      ],
      project: { title: 'Летнее эхо' },
      projectId: 'project-1',
      relationTool: getRelationToolConfig('characters'),
      relations: [],
      sendToolMessage: vi
        .fn()
        .mockResolvedValueOnce({ assistantMessage: { content: 'social scout text' } })
        .mockResolvedValueOnce({ assistantMessage: { content: 'family scout text' } })
        .mockResolvedValueOnce({ assistantMessage: { content: 'pair scout text' } })
        .mockResolvedValueOnce({ assistantMessage: { content: 'без JSON' } }),
      sessions: [],
      updateSessionPrompt: vi.fn(async () => undefined),
    });

    expect(result).toEqual({
      message: 'AI не вернул JSON relations.validate_candidates.',
      status: 'empty',
    });
  });
});
