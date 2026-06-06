import { describe, expect, it, vi } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import { getStoryHubLayerExtractionConfig } from '@features/story/story-project-hub-layer-extraction-config';
import { runStoryHubLayerCandidateExtraction } from '@features/story/story-project-hub-layer-candidate-runner';
import type { StoryCodexEntity } from '@features/story/story-project-hub-map-model';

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

describe('story-project-hub-layer-candidate-runner', () => {
  it('runs scout and validation passes through injected side effects', async () => {
    const config = getStoryHubLayerExtractionConfig('characters');
    const ensureAssistantSession = vi.fn(async () => ({ id: 'session-1' }));
    const updateSessionPrompt = vi.fn(async () => undefined);
    const onValidationFindingMessage = vi.fn();
    const sendToolMessage = vi
      .fn()
      .mockResolvedValueOnce({ assistantMessage: { content: 'scout text' } })
      .mockResolvedValueOnce({
        assistantMessage: {
          content: JSON.stringify({
            tool: 'characters.validate_candidates',
            candidates: [
              {
                evidence: 'Алиса спорит с Марком.',
                label: 'Алиса',
                name: 'Алиса',
              },
              {
                evidence: 'Уже есть.',
                label: 'Марк',
                name: 'Марк',
              },
            ],
          }),
        },
      });

    const result = await runStoryHubLayerCandidateExtraction({
      assistantSettings: assistantSettings(),
      config,
      createLowPrecisionRuntimeSettings: (settings) =>
        settings === undefined ? undefined : { ...settings, temperature: 0.2 },
      draftMarkdown: 'Алиса спорит с Марком.',
      ensureAssistantSession,
      entities: [
        storyEntity({
          attributes: { name: 'Марк' },
          label: 'Марк',
        }),
      ],
      onValidationFindingMessage,
      project: { title: 'Тихий город' },
      projectId: 'project-1',
      sendToolMessage,
      sessions: [{ id: 'session-existing' }],
      updateSessionPrompt,
    });

    expect(result).toEqual({
      candidates: [
        {
          evidence: 'Алиса спорит с Марком.',
          id: 'candidate-0-алиса',
          label: 'Алиса',
          name: 'Алиса',
        },
      ],
      status: 'candidates',
    });
    expect(ensureAssistantSession).toHaveBeenCalledWith(
      expect.objectContaining({
        layerId: 'characters',
        projectId: 'project-1',
        sessionKind: 'story-layer-characters',
        sessionTitle: 'AI слой: персонажи',
        sessions: [{ id: 'session-existing' }],
      }),
    );
    expect(updateSessionPrompt).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ sessionId: 'session-1' }),
    );
    expect(updateSessionPrompt).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ sessionId: 'session-1' }),
    );
    expect(onValidationFindingMessage).toHaveBeenCalledWith(
      'Проверяю и структурирую персонажей отдельным AI-проходом.',
    );
    expect(sendToolMessage).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        content: 'Найди возможных персонажей в черновике.',
        projectId: 'project-1',
        runtimeSettings: expect.objectContaining({ temperature: 0.2 }),
        sessionId: 'session-1',
      }),
    );
    expect(sendToolMessage).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        content: 'Провалидируй возможных персонажей и верни финальный JSON candidates.',
        projectId: 'project-1',
        runtimeSettings: expect.objectContaining({ temperature: 0.2 }),
        sessionId: 'session-1',
      }),
    );
  });

  it('returns the layer empty-tool-call message when validation does not include expected JSON', async () => {
    const config = getStoryHubLayerExtractionConfig('locations');
    const result = await runStoryHubLayerCandidateExtraction({
      assistantSettings: null,
      config,
      createLowPrecisionRuntimeSettings: (settings) => settings,
      draftMarkdown: 'Река шумит за деревней.',
      ensureAssistantSession: vi.fn(async () => ({ id: 'session-1' })),
      entities: [],
      project: { title: 'Тихий город' },
      projectId: 'project-1',
      sendToolMessage: vi
        .fn()
        .mockResolvedValueOnce({ assistantMessage: { content: 'scout text' } })
        .mockResolvedValueOnce({ assistantMessage: { content: 'без JSON' } }),
      sessions: [],
      updateSessionPrompt: vi.fn(async () => undefined),
    });

    expect(result).toEqual({
      message: 'AI не вернул JSON locations.validate_candidates.',
      status: 'empty',
    });
  });
});
