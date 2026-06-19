import { describe, expect, it, vi } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import { createDefaultStoryExtractionRunConfig } from '@features/story/story-extraction-run-config';
import { getStoryHubLayerExtractionConfig } from '@features/story/story-project-hub-layer-extraction-config';
import {
  createStoryHubLayerExtractionHandlerSet,
  type StoryHubLayerExtractionHandlerSet,
} from '@features/story/story-project-hub-layer-extraction-handler-set';
import type {
  StoryHubLayerExtractionHandlers,
  StoryHubLayerExtractionHandlersInput,
} from '@features/story/story-project-hub-layer-extraction-handlers';
import type { StoryCodexEntity } from '@features/story/story-project-hub-map-model';

type StoryHubSession = IpcResponse<'sessions:list'>[number];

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

describe('story-project-hub-layer-extraction-handler-set', () => {
  it('builds all non-relation layer handlers with stable configs, messages and source policy', () => {
    const currentEntities = [storyEntity()];
    const listEntities = vi.fn(async () => [storyEntity({ id: 'fresh-canon-entity' })]);
    const handlers = {
      canon: createHandlers('canon'),
      characters: createHandlers('characters'),
      groups: createHandlers('groups'),
      locations: createHandlers('locations'),
      storylines: createHandlers('storylines'),
    } satisfies StoryHubLayerExtractionHandlerSet;
    const createHandlersForLayer = vi.fn(
      (input: StoryHubLayerExtractionHandlersInput<StoryHubSession>) =>
        handlers[input.config.layerId],
    );
    const shared = createSharedInput();
    const runConfig = createDefaultStoryExtractionRunConfig();

    const handlerSet = createStoryHubLayerExtractionHandlerSet<StoryHubSession>({
      ...shared,
      canon: {
        isBusy: false,
        pipeline: null,
        runConfig,
        setIsBusy: vi.fn(),
        setPipeline: vi.fn(),
      },
      character: {
        isBusy: true,
        pipeline: null,
        runConfig,
        setIsBusy: vi.fn(),
        setPipeline: vi.fn(),
      },
      createHandlers: createHandlersForLayer,
      entities: currentEntities,
      group: {
        isBusy: false,
        pipeline: null,
        runConfig,
        setIsBusy: vi.fn(),
        setPipeline: vi.fn(),
      },
      listEntities,
      location: {
        isBusy: false,
        pipeline: null,
        runConfig,
        setIsBusy: vi.fn(),
        setPipeline: vi.fn(),
      },
      storyline: {
        isBusy: false,
        pipeline: null,
        runConfig,
        setIsBusy: vi.fn(),
        setPipeline: vi.fn(),
      },
    });

    expect(handlerSet).toEqual(handlers);
    expect(createHandlersForLayer).toHaveBeenCalledTimes(5);
    expect(createHandlersForLayer.mock.calls.map(([input]) => input.config)).toEqual([
      getStoryHubLayerExtractionConfig('characters'),
      getStoryHubLayerExtractionConfig('locations'),
      getStoryHubLayerExtractionConfig('groups'),
      getStoryHubLayerExtractionConfig('canon'),
      getStoryHubLayerExtractionConfig('storylines'),
    ]);

    const callsByLayer = new Map(
      createHandlersForLayer.mock.calls.map(([input]) => [input.config.layerId, input]),
    );
    expect(callsByLayer.get('characters')).toEqual(
      expect.objectContaining({
        entities: currentEntities,
        isBusy: true,
        messages: {
          actionFailure: 'Не удалось создать персонажей из черновика.',
          candidateSelectionEmpty: 'Выберите хотя бы одного кандидата.',
          draftEmpty: 'Сначала заполните черновик истории.',
          pipelineFailure: 'Не удалось найти персонажей в черновике.',
          profileSelectionEmpty: 'Выберите хотя бы одну карточку.',
        },
      }),
    );
    expect(callsByLayer.get('locations')).toEqual(
      expect.objectContaining({
        entities: currentEntities,
        messages: expect.objectContaining({
          actionFailure: 'Не удалось создать локации из черновика.',
          candidateSelectionEmpty: 'Выберите хотя бы одну локацию.',
          pipelineFailure: 'Не удалось найти локации в черновике.',
        }),
      }),
    );
    expect(callsByLayer.get('groups')).toEqual(
      expect.objectContaining({
        entities: currentEntities,
        messages: expect.objectContaining({
          actionFailure: 'Не удалось создать группы из черновика.',
          candidateSelectionEmpty: 'Выберите хотя бы одну группу.',
          pipelineFailure: 'Не удалось найти группы в черновике.',
        }),
      }),
    );
    expect(callsByLayer.get('canon')).toEqual(
      expect.objectContaining({
        entities: listEntities,
        messages: expect.objectContaining({
          actionFailure: 'Не удалось создать факты канона из черновика.',
          candidateSelectionEmpty: 'Выберите хотя бы один факт канона.',
          pipelineFailure: 'Не удалось найти факты канона в черновике.',
        }),
      }),
    );
    expect(callsByLayer.get('storylines')).toEqual(
      expect.objectContaining({
        entities: listEntities,
        messages: expect.objectContaining({
          actionFailure: 'Не удалось создать линии истории из черновика.',
          candidateSelectionEmpty: 'Выберите хотя бы одну линию истории.',
          pipelineFailure: 'Не удалось найти линии истории в черновике.',
        }),
      }),
    );

    expect(callsByLayer.get('characters')).toEqual(
      expect.objectContaining({
        createEntity: shared.createEntity,
        createLowPrecisionRuntimeSettings: shared.createLowPrecisionRuntimeSettings,
        draftMarkdown: 'Алиса спорит с Марком.',
        ensureAssistantSession: shared.ensureAssistantSession,
        getAssistantSettings: shared.getAssistantSettings,
        listProfileFields: shared.listProfileFields,
        listSessions: shared.listSessions,
        project: { title: 'Тихий город' },
        projectId: 'project-1',
        runConfig,
        sendToolMessage: shared.sendToolMessage,
        setActionStatus: shared.setActionStatus,
        setMapLoadState: shared.setMapLoadState,
        updateSessionPrompt: shared.updateSessionPrompt,
      }),
    );
  });
});

function createHandlers(label: string): StoryHubLayerExtractionHandlers {
  return {
    continueExtraction: vi.fn(async () => undefined),
    createSelectedProfiles: vi.fn(async () => undefined),
    label,
    openConfig: vi.fn(),
    startExtraction: vi.fn(async () => undefined),
  } as StoryHubLayerExtractionHandlers & { readonly label: string };
}

function createSharedInput() {
  return {
    createEntity: vi.fn(),
    createLowPrecisionRuntimeSettings: vi.fn((settings) => settings),
    draftMarkdown: 'Алиса спорит с Марком.',
    ensureAssistantSession: vi.fn(async () => ({ id: 'session-1' })),
    getAssistantSettings: vi.fn(),
    listProfileFields: vi.fn(),
    listSessions: vi.fn(),
    project: { title: 'Тихий город' },
    projectId: 'project-1',
    sendToolMessage: vi.fn(),
    setActionStatus: vi.fn(),
    setMapLoadState: vi.fn(),
    updateSessionPrompt: vi.fn(),
  };
}
