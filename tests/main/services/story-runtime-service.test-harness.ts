import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMainBackend } from '@main/backend';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import type { ProviderAdapter, ProviderChatStreamEvent } from '@main/providers/types';
import type { StorySceneSessionSettings } from '@shared/story-settings';
import { createPostgresTestDb } from '../db/postgres-test-db';

export const LEGACY_CHARACTER_ID = '00000000-0000-4000-8000-000000000099';
export let currentDefaultParticipantId = '00000000-0000-4000-8000-000000000001';

type LegacyProviderAdapter = Omit<ProviderAdapter, 'completeChat'> &
  Partial<Pick<ProviderAdapter, 'completeChat'>>;

function withLegacyCompleteChat(adapter: LegacyProviderAdapter): ProviderAdapter {
  if (adapter.completeChat !== undefined) {
    return adapter as ProviderAdapter;
  }

  return {
    ...adapter,
    async completeChat(input) {
      return collectLegacyProviderCompletion(adapter.streamChat(input));
    },
  };
}

async function collectLegacyProviderCompletion(
  events: AsyncIterable<ProviderChatStreamEvent>,
): Promise<{ readonly content: string; readonly finishReason: string | null }> {
  let content = '';
  let finishReason: string | null = null;

  for await (const event of events) {
    if (event.type === 'delta') {
      content += event.delta;
    } else {
      finishReason = event.finishReason;
    }
  }

  return { content, finishReason };
}

function withLegacyCompleteChatRegistry(
  registry: ProviderAdapterRegistry,
): ProviderAdapterRegistry {
  return {
    get(kind) {
      return withLegacyCompleteChat(registry.get(kind) as LegacyProviderAdapter);
    },
  };
}

export function createTestProviderAdapterRegistry(
  get: ProviderAdapterRegistry['get'],
): ProviderAdapterRegistry {
  return withLegacyCompleteChatRegistry({ get });
}

export async function createBackendFixture(providerAdapters?: ProviderAdapterRegistry) {
  const userDataPath = join(tmpdir(), `infinity-story-runtime-${crypto.randomUUID()}`);
  await mkdir(userDataPath, { recursive: true });
  const postgres = await createPostgresTestDb();
  const backend = await createMainBackend({
    postgresPool: postgres.pool,
    userDataPath,
    ...(providerAdapters === undefined
      ? {}
      : { providerAdapters: withLegacyCompleteChatRegistry(providerAdapters) }),
  });

  return {
    backend,
    cleanup: async () => {
      await backend.dispose();
      await postgres.cleanup();
      await rm(userDataPath, { force: true, recursive: true });
    },
  };
}

export async function createMockStoryProject(
  backend: Awaited<ReturnType<typeof createMainBackend>>,
  settingsOverrides: { readonly memoryEnabled?: boolean } = {},
) {
  const provider = await backend.repositories.providers.createProvider({
    kind: 'mock',
    name: 'Story Mock Provider',
  });
  const chatModel = await backend.repositories.providers.createModel({
    modelType: 'chat',
    name: 'story-mock-chat',
    providerId: provider.id,
    supportsStreaming: true,
  });
  const storySettings = {
    genre: 'slice-of-life',
    premise: 'DISTINCTIVE_PREMISE двор хранит тайну старого фонтана.',
    tone: 'DISTINCTIVE_TONE теплый реализм с легкой тревогой.',
    playerRole: 'DISTINCTIVE_PLAYER_ROLE новый сосед и наблюдатель.',
    narration: 'second-person',
    responseMode: 'hybrid',
    choicesPerTurn: 3,
    showChoicesByDefault: true,
    mechanics: {
      profile: 'custom',
      templateId: 'slice-of-life',
      stats: [
        { id: 'curiosity', label: 'DISTINCTIVE_STAT Curious', min: -3, max: 3, value: 1 },
        { id: 'trust', label: 'DISTINCTIVE_STAT Trust', min: -3, max: 3, value: 0 },
      ],
    },
    characterAgentsEnabled: true,
    memoryEnabled: settingsOverrides.memoryEnabled ?? true,
    filesEnabled: true,
  } as const;

  const created = await backend.services.projects.createStory({
    title: 'История с двориком',
    providerId: provider.id,
    chatModelId: chatModel.id,
  });
  await backend.repositories.projects.updateProjectConfiguration({
    id: created.project.id,
    providerId: provider.id,
    chatModelId: chatModel.id,
    embeddingModelId: null,
    rerankerModelId: null,
    settings: {
      createdBy: 'test-story-runtime',
      settingsVersion: 2,
      story: storySettings,
    },
  });
  const project = await backend.services.projects.get({ id: created.project.id });
  const defaultSession = await backend.services.storyScenes.create({
    projectId: created.project.id,
    title: 'Сцена 1',
  });
  const defaultParticipantId = crypto.randomUUID();
  currentDefaultParticipantId = defaultParticipantId;
  await backend.db
    .insertInto('story_entities')
    .values({
      id: defaultParticipantId,
      project_id: created.project.id,
      kind_id: 'character',
      label: 'Игрок-сосед',
      summary: 'Базовый участник тестовой сцены.',
      visibility: 'assistant-visible',
      status: 'active',
      attributes_json: {},
      ref_slug: 'CH_DEFAULT_PARTICIPANT_1',
      created_at: '2026-05-25T10:00:00.000Z',
      updated_at: '2026-05-25T10:00:00.000Z',
    })
    .execute();

  return { defaultSession, project: project!, storySettings };
}

export function readySceneSettings(
  overrides: Partial<StorySceneSessionSettings> = {},
): StorySceneSessionSettings {
  return {
    sessionKind: 'scene',
    phase: 'ready',
    preparationRequired: false,
    sceneSetup: {
      confirmed: true,
      confirmedAt: '2026-05-25T10:00:00.000Z',
      location: 'DISTINCTIVE_LOCATION коммунальный двор у фонтана',
      participants: [currentDefaultParticipantId],
      actors: [],
      npcAgents: [],
      openingSituation: 'DISTINCTIVE_OPENING игрок замечает свет в пустой квартире.',
      possibleDevelopments: [
        'DISTINCTIVE_DEVELOPMENT соседка признается, что слышала шаги.',
        'Можно проверить фонтан до дождя.',
      ],
      softLengthTarget: { unit: 'words', value: 180, note: 'DISTINCTIVE_LENGTH около 180 слов' },
      references: {
        fileIds: ['file-ref-1'],
        memoryItemIds: ['memory-ref-1'],
        storyEntityIds: [],
        storyEventIds: ['event-ref-1'],
      },
    },
    readyAt: '2026-05-25T10:00:00.000Z',
    ...overrides,
  };
}

export async function setStorySettings(
  backend: Awaited<ReturnType<typeof createMainBackend>>,
  sessionId: string,
  story: unknown,
) {
  return backend.repositories.sessions.updateSession({
    id: sessionId,
    settings: {
      createdBy: 'test',
      settingsVersion: 2,
      story,
    },
  });
}

export function readStoryMechanicsMetadata(message: { metadata: unknown }) {
  const metadata = message.metadata;

  if (typeof metadata !== 'object' || metadata === null || !('story' in metadata)) {
    return undefined;
  }

  const story = metadata.story;

  if (typeof story !== 'object' || story === null || !('mechanics' in story)) {
    return undefined;
  }

  return story.mechanics as Record<string, unknown> | undefined;
}

export function readStoryChoicesMetadata(message: { metadata: unknown }) {
  const metadata = message.metadata;

  if (typeof metadata !== 'object' || metadata === null || !('story' in metadata)) {
    return undefined;
  }

  const story = metadata.story;

  if (typeof story !== 'object' || story === null || !('choices' in story)) {
    return undefined;
  }

  return story.choices as Record<string, unknown> | undefined;
}

export function readStorySubjectiveProposalsMetadata(message: { metadata: unknown }) {
  const metadata = message.metadata;

  if (typeof metadata !== 'object' || metadata === null || !('story' in metadata)) {
    return undefined;
  }

  const story = metadata.story;

  if (typeof story !== 'object' || story === null || !('subjectiveProposals' in story)) {
    return undefined;
  }

  return story.subjectiveProposals as Record<string, unknown> | undefined;
}

export function subjectiveValue(
  overrides: Partial<{
    readonly summary: string;
    readonly evidence: string[];
    readonly confidence: number;
    readonly polarity: number;
    readonly band: number | null;
    readonly details: Record<string, unknown>;
  }> = {},
) {
  return {
    summary: 'Max quietly updates his image of the hero.',
    evidence: ['The hero kept the promise in front of Max.'],
    confidence: 0.72,
    polarity: 0.4,
    band: 1,
    details: {},
    ...overrides,
  };
}
