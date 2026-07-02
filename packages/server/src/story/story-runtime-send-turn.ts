import {
  createEstimatedTokenizerRuntime,
  type TokenizerRuntime,
} from '@main/chat/tokenizer-runtime';
import { createId } from '@main/db/ids';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { MessageRow, ProjectRow, SessionRow, StoryEntityRow } from '@main/db/schema';
import { storyChoiceDtoSchema, type IpcResponse } from '@shared/ipc';
import { splitStoryAgenticInput } from '@shared/story-agentic-input';
import { hasStoryAiPersonalActors } from './story-agentic-runtime';
import {
  validatePreparedStoryScene,
  validatePreparedStorySceneEntityRefs,
  type StoryRuntimeEntityRef,
} from './story-runtime-context';
import {
  loadPreparedStoryScene,
  loadProjectStoryEntities,
  mapStoryEntityRefs,
  resolveStoryResponsePlan,
  resolveTokenizerProfile,
  safeCountTextWithProfile,
  type StoryRuntimeResponsePlan,
} from './story-runtime-setup';

export type StorySendTurnResponsePlan = StoryRuntimeResponsePlan;

type StorySelectedChoiceDto = IpcResponse<'storyRuntime:generateChoices'>['choices'][number];

export type PreparedStorySendTurn = {
  readonly project: ProjectRow;
  readonly responsePlan: StorySendTurnResponsePlan;
  readonly runId: string;
  readonly session: SessionRow;
  readonly storyEntities: readonly StoryEntityRow[];
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly userMessage: MessageRow;
};

export type PrepareStorySendTurnInput = {
  readonly content: string;
  readonly projectId: string;
  readonly repositories: Repositories;
  readonly selectedChoiceId?: string;
  readonly sessionId: string;
  readonly tokenizerRuntime?: TokenizerRuntime;
  // B4/А1: вид хода. 'player-action' (дефолт) — ход игрока; 'autonomous' — ambient-ход (сцена сама),
  // синтетическое user-сообщение с пустым публичным вводом.
  readonly turnKind?: 'player-action' | 'autonomous';
  // B4/А1: требовать agentic-сцену (НПС-акторы) ДО создания сообщения. Для ambient-хода — не-agentic
  // сцену двигать нечем; бросаем здесь, чтобы не оставить осиротевшее синтетическое user-сообщение.
  readonly requireAgenticRuntime?: boolean;
};

export async function prepareStorySendTurn(
  input: PrepareStorySendTurnInput,
): Promise<PreparedStorySendTurn> {
  const { project, session } = await loadPreparedStoryScene(input.repositories, {
    projectId: input.projectId,
    sessionId: input.sessionId,
  });
  const preparedSceneContext = validatePreparedStoryScene({ project, session });
  const storyEntities = await loadProjectStoryEntities(input.repositories, project);
  const storyEntityRefs = mapStoryEntityRefs(storyEntities);

  validatePreparedStorySceneEntityRefs({
    sceneSetup: preparedSceneContext.sceneSetup,
    storyEntityRefs,
  });

  // B4/А1: ambient-ход требует хотя бы одного НПС-актёра (`ai-personal`) — того, кто может инициировать.
  // Проверяем ДО создания синтетического user-сообщения, чтобы на сцене без НПС (legacy или только
  // игрок) не осталось осиротевшей пустой реплики.
  if (
    input.requireAgenticRuntime === true &&
    !hasStoryAiPersonalActors(preparedSceneContext.sceneSetup)
  ) {
    throw new RangeError(
      'Ambient-ход (сцена сама) доступен только в сцене с НПС-актёрами (ai-personal).',
    );
  }

  const inputSplit = splitStoryAgenticInput(input.content);

  if (input.selectedChoiceId !== undefined) {
    await validateSelectedStoryChoice({
      repositories: input.repositories,
      sessionId: session.id,
      selectedChoiceId: input.selectedChoiceId,
      playerAction: inputSplit.playerAction,
    });
  }

  const responsePlan = await resolveStoryResponsePlan(input.repositories, project, session);
  const tokenizerRuntime = input.tokenizerRuntime ?? createEstimatedTokenizerRuntime();
  const tokenizerProfile = resolveTokenizerProfile(responsePlan.modelSelection.chatModel);
  const tokenCount = await safeCountTextWithProfile(tokenizerRuntime, {
    text: input.content,
    profile: tokenizerProfile,
  });
  const runId = createId();
  const userMessage = await input.repositories.messages.appendMessage({
    projectId: project.id,
    sessionId: session.id,
    role: 'user',
    content: input.content,
    status: 'complete',
    metadata: {
      runId,
      story: {
        mode: 'interactive-story',
        inputSplit,
        turnKind: input.turnKind ?? 'player-action',
        ...(input.selectedChoiceId === undefined
          ? {}
          : { selectedChoiceId: input.selectedChoiceId }),
      },
    },
    tokenCount: tokenCount?.tokens ?? null,
    requireStoryScenePlayable: true,
  });

  return {
    project,
    responsePlan,
    runId,
    session,
    storyEntities,
    storyEntityRefs,
    userMessage,
  };
}

async function validateSelectedStoryChoice(input: {
  readonly repositories: Repositories;
  readonly sessionId: string;
  readonly selectedChoiceId: string;
  readonly playerAction: string;
}): Promise<void> {
  const recentMessages = await input.repositories.messages.listRecentMessages(input.sessionId, 100);
  const latestMessage = recentMessages.at(-1);

  if (latestMessage?.role !== 'assistant' || latestMessage.status !== 'complete') {
    throw new RangeError('Выбранный вариант действия больше недоступен.');
  }

  const choices = readLatestAssistantStoryChoices(latestMessage);
  const selectedChoice = choices.find((choice) => choice.id === input.selectedChoiceId);

  if (selectedChoice === undefined) {
    throw new RangeError('Выбранный вариант действия больше недоступен.');
  }

  if (selectedChoice.actionText.trim() !== input.playerAction.trim()) {
    throw new RangeError('Выбранный вариант не совпадает с действием игрока.');
  }
}

function readLatestAssistantStoryChoices(message: MessageRow): readonly StorySelectedChoiceDto[] {
  const metadata = readRecord(decodeJson<unknown>(message.metadata_json));
  const story = readRecord(metadata?.story);
  const choicesMetadata = readRecord(story?.choices);

  if (choicesMetadata?.sourceAssistantMessageId !== message.id) {
    return [];
  }

  const parsed = storyChoiceDtoSchema.array().safeParse(choicesMetadata.choices);

  return parsed.success ? parsed.data : [];
}

function readRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
