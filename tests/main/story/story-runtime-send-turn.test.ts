// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { TokenizerRuntime } from '@main/chat/tokenizer-runtime';
import { prepareStorySendTurn } from '@main/story/story-runtime-send-turn';
import {
  createBackendFixture,
  createMockStoryProject,
  currentDefaultParticipantId,
  readySceneSettings,
  setStorySettings,
} from '../services/story-runtime-service.test-harness';

type TestStoryChoice = {
  readonly id: string;
  readonly label: string;
  readonly actionText: string;
  readonly tags: readonly string[];
  readonly risk: string | null;
  readonly tone: string;
  readonly mechanicHooks: Record<string, unknown>;
  readonly rationale: string;
  readonly createdAt: string;
};

function createTokenizerRuntime(tokenCount = 17): TokenizerRuntime {
  return {
    countText: vi.fn(async (input) => ({
      tokens: tokenCount,
      source: 'exact',
      profile: input.profile ?? { kind: 'estimated' },
      tokenizer: {
        id: 'test-tokenizer',
        family: 'test',
        version: 1,
      },
    })),
    countMessages: vi.fn(async (input) => ({
      tokens: input.messages.length,
      source: 'exact',
      profile: input.profile ?? { kind: 'estimated' },
      tokenizer: {
        id: 'test-tokenizer',
        family: 'test',
        version: 1,
      },
    })),
  };
}

function storyChoice(overrides: Partial<TestStoryChoice> = {}): TestStoryChoice {
  return {
    id: 'choice-open-door',
    label: 'Открыть дверь',
    actionText: 'Я тихо открываю дверь.',
    tags: ['careful'],
    risk: null,
    tone: 'quiet',
    mechanicHooks: {},
    rationale: 'Продолжает сцену выбранным действием.',
    createdAt: '2026-05-25T10:00:00.000Z',
    ...overrides,
  };
}

async function appendAssistantWithChoices(
  fixture: Awaited<ReturnType<typeof createBackendFixture>>,
  project: Awaited<ReturnType<typeof createMockStoryProject>>,
  input: {
    readonly content?: string;
    readonly choices: readonly TestStoryChoice[];
  },
) {
  const assistant = await fixture.backend.repositories.messages.appendMessage({
    projectId: project.project.id,
    sessionId: project.defaultSession.id,
    role: 'assistant',
    content: input.content ?? 'За дверью тихо, но ручка чуть теплая.',
    metadata: {
      story: {
        mode: 'interactive-story',
        turnKind: 'narrator',
      },
    },
  });

  return fixture.backend.repositories.messages.updateMessage({
    id: assistant.id,
    metadata: {
      story: {
        mode: 'interactive-story',
        turnKind: 'narrator',
        choices: {
          sourceAssistantMessageId: assistant.id,
          stateSnapshotId: 'snapshot-after-turn',
          generatedAt: '2026-05-25T10:00:00.000Z',
          rawText: JSON.stringify({ choices: input.choices }),
          choices: input.choices,
        },
      },
    },
  });
}

async function listSessionMessages(
  fixture: Awaited<ReturnType<typeof createBackendFixture>>,
  sessionId: string,
) {
  return fixture.backend.repositories.messages.listRecentMessages(sessionId, 20);
}

async function expectNoNewMessages(
  fixture: Awaited<ReturnType<typeof createBackendFixture>>,
  sessionId: string,
  previousMessages: readonly { readonly id: string }[],
) {
  const currentMessages = await listSessionMessages(fixture, sessionId);

  expect(currentMessages.map((message) => message.id)).toEqual(
    previousMessages.map((message) => message.id),
  );

  return currentMessages;
}

describe('story runtime send turn setup', () => {
  it('accepts draft story project settings created by the story wizard', async () => {
    const fixture = await createBackendFixture();

    try {
      const provider = await fixture.backend.repositories.providers.createProvider({
        kind: 'mock',
        name: 'Story Wizard Mock Provider',
      });
      const chatModel = await fixture.backend.repositories.providers.createModel({
        modelType: 'chat',
        name: 'story-wizard-mock-chat',
        providerId: provider.id,
        supportsStreaming: true,
      });
      const created = await fixture.backend.services.projects.createStory({
        title: 'Лето в деревне',
        providerId: provider.id,
        chatModelId: chatModel.id,
      });
      const scene = await fixture.backend.services.storyScenes.create({
        projectId: created.project.id,
        title: 'Путь к неизвестности',
      });

      await fixture.backend.services.projects.selectStoryTemplate({
        projectId: created.project.id,
        templateId: 'slice-of-life',
      });
      await fixture.backend.services.projects.updateStoryDraft({
        projectId: created.project.id,
        draftMarkdown: 'Максим и Алина едут в деревню к дедушке и бабушке.',
      });
      await fixture.backend.db
        .insertInto('story_entities')
        .values({
          id: currentDefaultParticipantId,
          project_id: created.project.id,
          kind_id: 'character',
          label: 'Максим',
          summary: 'Главный герой едет в деревню.',
          visibility: 'assistant-visible',
          status: 'active',
          attributes_json: {},
          ref_slug: 'CH_DEFAULT_PARTICIPANT_1',
          created_at: '2026-05-25T10:00:00.000Z',
          updated_at: '2026-05-25T10:00:00.000Z',
        })
        .execute();
      await setStorySettings(fixture.backend, scene.id, readySceneSettings());

      const result = await prepareStorySendTurn({
        repositories: fixture.backend.repositories,
        projectId: created.project.id,
        sessionId: scene.id,
        content: 'Я смотрю в окно поезда.',
      });

      expect(result.project.id).toBe(created.project.id);
      expect(result.responsePlan.modelSelection.chatModel.id).toBe(chatModel.id);
      expect(result.userMessage).toMatchObject({
        content: 'Я смотрю в окно поезда.',
        project_id: created.project.id,
        session_id: scene.id,
        role: 'user',
        status: 'complete',
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('appends a complete player-action message with split metadata and response context', async () => {
    const tokenizerRuntime = createTokenizerRuntime();
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);

      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      await appendAssistantWithChoices(fixture, project, {
        choices: [
          storyChoice({
            id: 'choice-smile-anna',
            label: 'Улыбнуться Анне',
            actionText: 'Я улыбаюсь Анне.',
            tags: ['social'],
            tone: 'warm',
          }),
        ],
      });

      const result = await prepareStorySendTurn({
        repositories: fixture.backend.repositories,
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        content:
          'Я улыбаюсь Анне.\n(Я: Я скрываю, что начинаю ей доверять.)\n(OOC: Держи тихое напряжение.)',
        selectedChoiceId: 'choice-smile-anna',
        tokenizerRuntime,
      });

      expect(tokenizerRuntime.countText).toHaveBeenCalledWith({
        text: 'Я улыбаюсь Анне.\n(Я: Я скрываю, что начинаю ей доверять.)\n(OOC: Держи тихое напряжение.)',
        profile: { kind: 'estimated' },
      });
      expect(result.project.id).toBe(project.project.id);
      expect(result.session.id).toBe(project.defaultSession.id);
      expect(result.responsePlan.modelSelection.chatModel.id).toBe(project.project.chatModelId);
      expect(result.storyEntities).toHaveLength(1);
      expect(result.storyEntityRefs).toEqual([
        expect.objectContaining({
          id: expect.any(String),
          refSlug: 'CH_DEFAULT_PARTICIPANT_1',
        }),
      ]);
      expect(result.userMessage).toMatchObject({
        project_id: project.project.id,
        session_id: project.defaultSession.id,
        role: 'user',
        status: 'complete',
        token_count: 17,
      });
      expect(result.userMessage.metadata_json).toMatchObject({
        runId: result.runId,
        story: {
          mode: 'interactive-story',
          turnKind: 'player-action',
          selectedChoiceId: 'choice-smile-anna',
          inputSplit: {
            playerAction: 'Я улыбаюсь Анне.',
            playerSelfReport: 'Я скрываю, что начинаю ей доверять.',
            oocDirective: 'Держи тихое напряжение.',
          },
        },
      });
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects unknown or stale selected choice ids before appending a player turn', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);

      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      await appendAssistantWithChoices(fixture, project, {
        content: 'Старый ответ про фонтан.',
        choices: [
          storyChoice({
            id: 'choice-check-fountain',
            label: 'Проверить фонтан',
            actionText: 'Я проверяю фонтан.',
          }),
        ],
      });
      await appendAssistantWithChoices(fixture, project, {
        content: 'Последний ответ про дверь.',
        choices: [
          storyChoice({
            id: 'choice-open-door',
            label: 'Открыть дверь',
            actionText: 'Я тихо открываю дверь.',
          }),
        ],
      });

      const messagesBeforeUnknownChoice = await listSessionMessages(
        fixture,
        project.defaultSession.id,
      );

      await expect(
        prepareStorySendTurn({
          repositories: fixture.backend.repositories,
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я тихо открываю дверь.',
          selectedChoiceId: 'choice-missing',
        }),
      ).rejects.toThrow('Выбранный вариант действия больше недоступен.');

      const messagesAfterUnknownChoice = await expectNoNewMessages(
        fixture,
        project.defaultSession.id,
        messagesBeforeUnknownChoice,
      );

      await expect(
        prepareStorySendTurn({
          repositories: fixture.backend.repositories,
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я проверяю фонтан.',
          selectedChoiceId: 'choice-check-fountain',
        }),
      ).rejects.toThrow('Выбранный вариант действия больше недоступен.');

      await expectNoNewMessages(fixture, project.defaultSession.id, messagesAfterUnknownChoice);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects unavailable latest narrator choices before appending a player turn', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);

      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const assistant = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        status: 'streaming',
        content: 'Черновик ответа без доступных вариантов.',
        metadata: {
          story: {
            choices: {
              sourceAssistantMessageId: 'other-message',
              choices: [
                storyChoice({
                  id: 'choice-open-door',
                  actionText: 'Я тихо открываю дверь.',
                }),
              ],
            },
          },
        },
      });

      const messagesBeforeStreaming = await listSessionMessages(fixture, project.defaultSession.id);

      await expect(
        prepareStorySendTurn({
          repositories: fixture.backend.repositories,
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я тихо открываю дверь.',
          selectedChoiceId: 'choice-open-door',
        }),
      ).rejects.toThrow('Выбранный вариант действия больше недоступен.');

      await expectNoNewMessages(fixture, project.defaultSession.id, messagesBeforeStreaming);

      await fixture.backend.repositories.messages.updateMessage({
        id: assistant.id,
        status: 'complete',
      });

      const messagesBeforeMalformedChoices = await listSessionMessages(
        fixture,
        project.defaultSession.id,
      );

      await expect(
        prepareStorySendTurn({
          repositories: fixture.backend.repositories,
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я тихо открываю дверь.',
          selectedChoiceId: 'choice-open-door',
        }),
      ).rejects.toThrow('Выбранный вариант действия больше недоступен.');

      await expectNoNewMessages(fixture, project.defaultSession.id, messagesBeforeMalformedChoices);

      await fixture.backend.repositories.messages.updateMessage({
        id: assistant.id,
        metadata: {
          story: {
            choices: {
              sourceAssistantMessageId: assistant.id,
              choices: [{ id: 'choice-open-door' }],
            },
          },
        },
      });

      const messagesBeforeInvalidChoiceDto = await listSessionMessages(
        fixture,
        project.defaultSession.id,
      );

      await expect(
        prepareStorySendTurn({
          repositories: fixture.backend.repositories,
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я тихо открываю дверь.',
          selectedChoiceId: 'choice-open-door',
        }),
      ).rejects.toThrow('Выбранный вариант действия больше недоступен.');

      await expectNoNewMessages(fixture, project.defaultSession.id, messagesBeforeInvalidChoiceDto);
    } finally {
      await fixture.cleanup();
    }
  });

  it('rejects selected choice action text mismatches before appending a player turn', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);

      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      await appendAssistantWithChoices(fixture, project, {
        choices: [
          storyChoice({
            id: 'choice-open-door',
            label: 'Открыть дверь',
            actionText: 'Я тихо открываю дверь.',
          }),
        ],
      });

      const messagesBeforeMismatch = await listSessionMessages(fixture, project.defaultSession.id);

      await expect(
        prepareStorySendTurn({
          repositories: fixture.backend.repositories,
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я распахиваю дверь с шумом.',
          selectedChoiceId: 'choice-open-door',
        }),
      ).rejects.toThrow('Выбранный вариант не совпадает с действием игрока.');

      await expectNoNewMessages(fixture, project.defaultSession.id, messagesBeforeMismatch);
    } finally {
      await fixture.cleanup();
    }
  });

  it('keeps freeform player turns appendable when no choice is selected', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);

      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      await appendAssistantWithChoices(fixture, project, {
        choices: [
          storyChoice({
            id: 'choice-open-door',
            label: 'Открыть дверь',
            actionText: 'Я тихо открываю дверь.',
          }),
        ],
      });

      const result = await prepareStorySendTurn({
        repositories: fixture.backend.repositories,
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        content: 'Я вместо этого остаюсь у окна.',
      });

      expect(result.userMessage.metadata_json).toMatchObject({
        story: {
          mode: 'interactive-story',
          turnKind: 'player-action',
          inputSplit: {
            playerAction: 'Я вместо этого остаюсь у окна.',
          },
        },
      });
      expect(
        (result.userMessage.metadata_json as { story?: { selectedChoiceId?: unknown } }).story
          ?.selectedChoiceId,
      ).toBeUndefined();
    } finally {
      await fixture.cleanup();
    }
  });
});
