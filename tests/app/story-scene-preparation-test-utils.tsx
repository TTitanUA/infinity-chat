import type { ComponentProps, ReactElement } from 'react';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { expect, vi } from 'vitest';
import { createInfinityQueryClient } from '@app/query';
import { StoryScenePreparationScreen } from '@features/projects/StoryScenePreparationScreen';
import { StorySceneScreen } from '@features/story/StorySceneScreen';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';

type FileDto = IpcResponse<'files:listProjectFiles'>[number];
type Project = NonNullable<IpcResponse<'projects:get'>>;
type Session = NonNullable<IpcResponse<'sessions:get'>>;
type CharacterAgent = IpcResponse<'storyCharacterAgents:list'>[number];
export type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];
type Deferred<T> = {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
};

export function session(overrides: Partial<Session> = {}): Session {
  return {
    createdAt: '2026-05-18T07:00:00.000Z',
    id: 'session-1',
    lastMessageAt: null,
    projectId: 'project-1',
    settings: {
      story: {
        sessionKind: 'scene',
        phase: 'draft',
        preparationRequired: true,
      },
    },
    status: 'active',
    title: 'Сцена 1',
    updatedAt: '2026-05-18T07:00:00.000Z',
    ...overrides,
  };
}

export function project(overrides: Partial<Project> = {}): Project {
  return {
    chatModelId: 'model-chat',
    createdAt: '2026-05-18T07:00:00.000Z',
    embeddingModelId: null,
    id: 'project-1',
    language: 'ru',
    lastOpenedAt: '2026-05-18T07:00:00.000Z',
    nsfw: false,
    providerId: 'provider-local',
    status: 'active',
    tags: [],
    title: 'История',
    type: 'interactive-story',
    updatedAt: '2026-05-18T07:00:00.000Z',
    storySetup: {
      setupPhase: 'drafting',
      templateId: 'slice-of-life',
      draftMarkdown: '',
    },
    ...overrides,
  };
}

export function file(overrides: Partial<FileDto> = {}): FileDto {
  return {
    id: 'file-1',
    projectId: 'project-1',
    sessionId: null,
    originalName: 'notes.md',
    mimeType: 'text/markdown',
    kind: 'rag-text',
    sha256: 'a'.repeat(64),
    sizeBytes: 2048,
    status: 'indexed',
    metadata: {},
    createdAt: '2026-05-18T07:00:00.000Z',
    updatedAt: '2026-05-18T07:00:00.000Z',
    ...overrides,
  };
}

export function characterAgent(overrides: Partial<CharacterAgent> = {}): CharacterAgent {
  return {
    id: 'agent-mila',
    projectId: 'project-1',
    entityId: 'mila',
    refSlug: 'CH_MILA_1',
    characterName: 'Мила',
    characterSummary: 'Соседка с утренним кофе.',
    enabled: true,
    displayName: 'Мила',
    publicPersona: 'Теплая и немного неловкая.',
    goals: ['поддержать разговор'],
    boundaries: ['не давить на игрока'],
    createdAt: '2026-05-18T07:00:00.000Z',
    updatedAt: '2026-05-18T07:00:00.000Z',
    ...overrides,
  };
}

export function storyEntity(overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity {
  return {
    id: 'mila',
    projectId: 'project-1',
    kindId: 'character',
    refSlug: 'CH_MILA_1',
    label: 'Мила',
    summary: 'Соседка с утренним кофе.',
    visibility: 'assistant-visible',
    status: 'active',
    attributes: {},
    createdAt: '2026-05-18T07:00:00.000Z',
    updatedAt: '2026-05-18T07:00:00.000Z',
    ...overrides,
  };
}

export function renderPreparation(
  props: Partial<ComponentProps<typeof StoryScenePreparationScreen>> = {},
): ReturnType<typeof render> & { readonly queryClient: QueryClient } {
  const queryClient = createInfinityQueryClient();
  const view = render(createPreparationRenderTree(queryClient, props));

  return { ...view, queryClient };
}

export function createPreparationRenderTree(
  queryClient: QueryClient,
  props: Partial<ComponentProps<typeof StoryScenePreparationScreen>> = {},
): ReactElement {
  return (
    <QueryClientProvider client={queryClient}>
      <StoryScenePreparationScreen projectId="project-1" sessionId="session-1" {...props} />
    </QueryClientProvider>
  );
}

export function renderStoryScene(
  props: Partial<ComponentProps<typeof StorySceneScreen>> = {},
): ReturnType<typeof render> {
  return render(
    <StorySceneScreen
      onBackToProject={vi.fn()}
      projectId="project-1"
      sceneId="session-1"
      {...props}
    />,
  );
}

export async function waitForPreparationReady(): Promise<void> {
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Начать сцену' })).toBeEnabled();
  });
}

export function deferred<T>(): Deferred<T> {
  let resolve: ((value: T) => void) | undefined;
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve;
  });

  return {
    promise,
    resolve: (value: T) => resolve?.(value),
  };
}

export function mockBridge({
  characterAgents = [],
  characterEntities = [storyEntity({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' })],
  files = [],
  loadedSession = session(),
  locationEntities = [
    storyEntity({
      id: 'location-kitchen',
      kindId: 'location',
      label: 'Кухня',
      refSlug: 'LC_KITCHEN_1',
    }),
  ],
}: {
  readonly characterAgents?: CharacterAgent[];
  readonly characterEntities?: StoryCodexEntity[];
  readonly files?: FileDto[];
  readonly loadedSession?: Session;
  readonly locationEntities?: StoryCodexEntity[];
} = {}): void {
  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      projects: {
        get: vi.fn(async () => project()),
      },
      projectAiChats: {
        getSettings: vi.fn(async () => ({
          chatKey: 'story-scene-session-1',
          chatModelId: 'model-chat',
          createdAt: '2026-05-18T07:00:00.000Z',
          id: 'project-ai-chat-settings-1',
          projectId: 'project-1',
          providerId: 'provider-local',
          settings: {},
          temperature: 0.7,
          topP: 1,
          updatedAt: '2026-05-18T07:00:00.000Z',
        })),
        updateSettings: vi.fn(),
      },
      providers: {
        list: vi.fn(async () => [
          {
            baseUrl: 'http://127.0.0.1:1234/v1',
            createdAt: '2026-05-18T07:00:00.000Z',
            enabled: true,
            id: 'provider-local',
            kind: 'openai-compatible',
            name: 'Local Provider',
            settings: {},
            updatedAt: '2026-05-18T07:00:00.000Z',
          },
        ]),
      },
      models: {
        getProviderSelections: vi.fn(async () => ({
          providerId: 'provider-local',
          selectedModels: [
            {
              contextWindow: 8192,
              createdAt: '2026-05-18T07:00:00.000Z',
              displayName: 'Local Chat',
              id: 'model-chat',
              modelType: 'chat',
              name: 'Local Chat',
              providerId: 'provider-local',
              providerModelId: 'local-chat',
              supportsEmbeddings: false,
              supportsStreaming: true,
              supportsVision: false,
              tokenizerProfile: { kind: 'estimated' },
              updatedAt: '2026-05-18T07:00:00.000Z',
            },
          ],
        })),
      },
      chatRuntime: {
        onStreamEvent: vi.fn(() => vi.fn()),
        regenerateAssistantMessage: vi.fn(),
        sendMessage: vi.fn(),
      },
      files: {
        listProjectFiles: vi.fn(async () => files),
      },
      messages: {
        listRecent: vi.fn(),
        listPage: vi.fn(),
        getAround: vi.fn(),
      },
      sessions: {
        create: vi.fn(async (input: IpcRequest<'sessions:create'>) =>
          session({
            id: 'scene-assistant-session',
            title: input.title,
            settings: input.settings,
          }),
        ),
        delete: vi.fn(),
        get: vi.fn(async () => loadedSession),
        list: vi.fn(async () => []),
        update: vi.fn(async (input: IpcRequest<'sessions:update'>) =>
          session({
            id: input.id,
            settings: input.settings ?? loadedSession.settings,
            title: input.title ?? loadedSession.title,
          }),
        ),
      },
      storyScenes: {
        create: vi.fn(),
        resetGenerated: vi.fn(async () =>
          session({
            settings: {
              story: {
                sessionKind: 'scene',
                phase: 'draft',
                preparationRequired: true,
              },
            },
          }),
        ),
        updatePreparation: vi.fn(
          async ({ preparation }: IpcRequest<'storyScenes:updatePreparation'>) =>
            session({
              settings: {
                story: {
                  sessionKind: 'scene',
                  phase: 'draft',
                  preparationRequired: true,
                  sceneSetup: {
                    ...preparation,
                    confirmed: false,
                    confirmedAt: null,
                  },
                },
              },
            }),
        ),
        confirmPreparation: vi.fn(async () =>
          session({
            settings: {
              story: {
                sessionKind: 'scene',
                phase: 'ready',
                preparationRequired: false,
                readyAt: '2026-05-18T08:00:00.000Z',
              },
            },
          }),
        ),
      },
      storyCharacterAgents: {
        list: vi.fn(async () => characterAgents),
        update: vi.fn(),
      },
      storyCodex: {
        listEntities: vi.fn(async (input: IpcRequest<'storyCodex:listEntities'>) =>
          input.kindId === 'location' ? locationEntities : characterEntities,
        ),
      },
    } satisfies Partial<ElectronBridge>,
  });
}
