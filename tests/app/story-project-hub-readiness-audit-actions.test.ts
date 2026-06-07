import { describe, expect, it, vi } from 'vitest';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import { runStoryHubReadinessAuditFlow } from '@features/story/story-project-hub-readiness-audit-actions';
import type {
  StoryCodexEntity,
  StoryCodexRelation,
  StorySetup,
} from '@features/story/story-project-hub-map-model';

type Session = IpcResponse<'sessions:list'>[number];
type AssistantSettings = IpcResponse<'projectAiChats:getSettings'>;

const storySetup = (overrides: Partial<StorySetup> = {}): StorySetup => ({
  draftMarkdown: 'Ника приезжает в дом у реки.',
  setupPhase: 'template-selected',
  templateId: 'slice-of-life',
  ...overrides,
});

const assistantSettings = (
  overrides: Partial<AssistantSettings> = {},
): AssistantSettings => ({
  chatKey: 'story-readiness-audit',
  chatModelId: 'model-chat',
  createdAt: '2026-06-07T00:00:00.000Z',
  id: 'settings-readiness',
  projectId: 'project-1',
  providerId: 'provider-local',
  settings: {},
  temperature: 0.7,
  topP: 1,
  updatedAt: '2026-06-07T00:00:00.000Z',
  ...overrides,
});

const session = (overrides: Partial<Session> = {}): Session => ({
  createdAt: '2026-06-07T00:00:00.000Z',
  id: 'session-readiness',
  lastMessageAt: '2026-06-07T00:00:00.000Z',
  projectId: 'project-1',
  settings: {
    storyReadinessAudit: {
      kind: 'story-readiness-audit',
      version: 1,
    },
  },
  status: 'active',
  title: 'AI аудит: готовность к сценам',
  updatedAt: '2026-06-07T00:00:00.000Z',
  ...overrides,
});

const storyEntity = (overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity => ({
  attributes: {},
  createdAt: '2026-06-07T00:00:00.000Z',
  id: 'character-nika',
  kindId: 'character',
  label: 'Ника',
  projectId: 'project-1',
  refSlug: 'CH_NIKA_1',
  status: 'active',
  summary: 'Ищет тайну старого дома.',
  updatedAt: '2026-06-07T00:00:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const storyRelation = (overrides: Partial<StoryCodexRelation> = {}): StoryCodexRelation => ({
  attributes: {},
  createdAt: '2026-06-07T00:00:00.000Z',
  id: 'relation-nika-house',
  projectId: 'project-1',
  relationType: 'место каникул',
  sourceEntityId: 'character-nika',
  status: 'active',
  strength: 45,
  targetEntityId: 'location-house',
  updatedAt: '2026-06-07T00:00:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

describe('story-project-hub-readiness-audit-actions', () => {
  it('runs readiness audit dependencies and applies running plus done states', async () => {
    const existingSession = session();
    const currentEntities = [
      storyEntity(),
      storyEntity({
        id: 'location-house',
        kindId: 'location',
        label: 'Дом',
        refSlug: 'LOC_HOUSE_1',
        summary: 'Дом у реки.',
      }),
    ];
    const relations = [storyRelation()];
    const calls: string[] = [];
    const setIsBusy = vi.fn((value: boolean) => {
      calls.push(`busy:${String(value)}`);
    });
    const setActionStatus = vi.fn((value: unknown) => {
      calls.push(`status:${JSON.stringify(value)}`);
    });
    const setReadinessAuditState = vi.fn((value: unknown) => {
      calls.push(`state:${JSON.stringify(value)}`);
    });
    const createSession = vi.fn<
      [IpcRequest<'sessions:create'>],
      Promise<IpcResponse<'sessions:create'>>
    >();
    const updateSessionPrompt = vi.fn(async () => undefined);
    const sendToolMessage = vi.fn(async (input) => {
      expect(input.content).toContain('Ника приезжает в дом у реки.');
      expect(input.content).toContain('Ника (CH_NIKA_1)');
      expect(input.content).toContain('Ника (CH_NIKA_1) -> Дом (LOC_HOUSE_1): место каникул');

      return {
        assistantMessage: {
          content: '  Готовность к сценам: средняя.\n- Добавить цель первой сцены.  ',
        },
      };
    });

    await runStoryHubReadinessAuditFlow({
      createLowPrecisionRuntimeSettings: (settings) =>
        settings === undefined ? undefined : { ...settings, temperature: 0.2 },
      createSession,
      getAssistantSettings: vi.fn(async () => assistantSettings()),
      isBusy: false,
      listEntities: vi.fn(async () => currentEntities),
      listSessions: vi.fn(async () => [existingSession]),
      project: { title: 'Лето у реки' },
      projectId: 'project-1',
      relations,
      sendToolMessage,
      setActionStatus,
      setIsBusy,
      setReadinessAuditState,
      storySetup: storySetup(),
      updateSessionPrompt,
    });

    expect(createSession).not.toHaveBeenCalled();
    expect(updateSessionPrompt).toHaveBeenCalledWith({
      sessionId: existingSession.id,
      systemPrompt: expect.stringContaining('аудитор готовности интерактивной истории'),
    });
    expect(sendToolMessage).toHaveBeenCalledWith({
      content: expect.stringContaining('Проверь, готова ли эта интерактивная история'),
      projectId: 'project-1',
      runtimeSettings: expect.objectContaining({
        chatModelId: 'model-chat',
        providerId: 'provider-local',
        temperature: 0.2,
      }),
      sessionId: existingSession.id,
    });
    expect(calls).toEqual([
      'busy:true',
      'status:null',
      'state:{"message":"Проверяю готовность истории к первым сценам.","stage":"running"}',
      'state:{"content":"Готовность к сценам: средняя.\\n- Добавить цель первой сцены.","stage":"done"}',
      'busy:false',
    ]);
  });

  it('creates a readiness audit assistant session when one is missing', async () => {
    const createSession = vi.fn<
      [IpcRequest<'sessions:create'>],
      Promise<IpcResponse<'sessions:create'>>
    >(async (input) =>
      session({
        id: 'session-created',
        settings: input.settings,
        title: input.title,
      }),
    );

    await runStoryHubReadinessAuditFlow({
      createLowPrecisionRuntimeSettings: (settings) => settings,
      createSession,
      getAssistantSettings: vi.fn(async () => assistantSettings()),
      isBusy: false,
      listEntities: vi.fn(async () => []),
      listSessions: vi.fn(async () => []),
      project: { title: 'Лето у реки' },
      projectId: 'project-1',
      relations: [],
      sendToolMessage: vi.fn(async () => ({ assistantMessage: { content: 'Готово.' } })),
      setActionStatus: vi.fn(),
      setIsBusy: vi.fn(),
      setReadinessAuditState: vi.fn(),
      storySetup: storySetup(),
      updateSessionPrompt: vi.fn(async () => undefined),
    });

    expect(createSession).toHaveBeenCalledWith({
      projectId: 'project-1',
      settings: {
        createdBy: 'story-hub',
        prompts: {
          systemPrompt: expect.stringContaining('аудитор готовности интерактивной истории'),
        },
        settingsVersion: 1,
        storyReadinessAudit: {
          kind: 'story-readiness-audit',
          version: 1,
        },
      },
      title: 'AI аудит: готовность к сценам',
    });
  });

  it('applies readiness audit failure state and skips work while busy', async () => {
    const setIsBusy = vi.fn();
    const setActionStatus = vi.fn();
    const setReadinessAuditState = vi.fn();
    const listSessions = vi.fn(async () => {
      throw new Error('sessions unavailable');
    });

    await runStoryHubReadinessAuditFlow({
      createLowPrecisionRuntimeSettings: (settings) => settings,
      createSession: vi.fn(),
      getAssistantSettings: vi.fn(async () => assistantSettings()),
      isBusy: false,
      listEntities: vi.fn(async () => []),
      listSessions,
      project: { title: 'Лето у реки' },
      projectId: 'project-1',
      relations: [],
      sendToolMessage: vi.fn(),
      setActionStatus,
      setIsBusy,
      setReadinessAuditState,
      storySetup: storySetup(),
      updateSessionPrompt: vi.fn(async () => undefined),
    });

    expect(setReadinessAuditState).toHaveBeenLastCalledWith({
      message: 'Не удалось выполнить аудит готовности к сценам.',
      stage: 'error',
    });
    expect(setActionStatus).toHaveBeenLastCalledWith({
      message: 'Не удалось выполнить аудит готовности к сценам.',
      tone: 'danger',
    });
    expect(setIsBusy).toHaveBeenLastCalledWith(false);

    await runStoryHubReadinessAuditFlow({
      createLowPrecisionRuntimeSettings: (settings) => settings,
      createSession: vi.fn(),
      getAssistantSettings: vi.fn(async () => assistantSettings()),
      isBusy: true,
      listEntities: vi.fn(async () => []),
      listSessions,
      project: { title: 'Лето у реки' },
      projectId: 'project-1',
      relations: [],
      sendToolMessage: vi.fn(),
      setActionStatus,
      setIsBusy,
      setReadinessAuditState,
      storySetup: storySetup(),
      updateSessionPrompt: vi.fn(async () => undefined),
    });

    expect(listSessions).toHaveBeenCalledTimes(1);
  });
});
