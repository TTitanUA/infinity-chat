import {
  createEstimatedTokenizerRuntime,
  type TokenizerRuntime,
} from '@main/chat/tokenizer-runtime';
import type { Repositories } from '@main/db/repositories';
import type { MessageRow, ProjectRow, SessionRow } from '@main/db/schema';
import {
  loadPreparedStoryScene,
  resolveStoryResponsePlan,
  resolveTokenizerProfile,
  safeCountTextWithProfile,
  type StoryRuntimeResponsePlan,
} from './story-runtime-setup';

export type PreparedStoryBranchTurn = {
  readonly project: ProjectRow;
  readonly responsePlan: StoryRuntimeResponsePlan;
  readonly session: SessionRow;
  readonly userMessage: MessageRow;
};

export type PrepareStoryRollbackTurnInput = {
  readonly content: string;
  readonly projectId: string;
  readonly repositories: Repositories;
  readonly sessionId: string;
  readonly targetUserMessageId: string;
  readonly tokenizerRuntime?: TokenizerRuntime;
};

export type PrepareStoryRegenerateAssistantTurnInput = {
  readonly assistantMessageId: string;
  readonly projectId: string;
  readonly repositories: Repositories;
  readonly sessionId: string;
};

/**
 * Откат write-back'ов выкидываемой ветки (перегенерация / откат к сообщению). Читает состав ветки
 * ДО удаления сообщений (пока message-ссылки целы) и в порядке: (1) pending-психо-предложения
 * ветки; (2) pre-image откат ПРИМЕНЁННОЙ субъективки ветки; (3) детерминированное усечение
 * цепочки ревизий состояния сцены — включая GM-ревизии пульта, легшие ПОВЕРХ хода (их FK-каскад
 * не снимал, и состояние «застывало» мутированным). Семантика подтверждена пользователем:
 * всё, что легло поверх выкидываемого хода, уходит вместе с ним.
 */
async function discardStoryTurnBranchWriteback(
  repositories: Repositories,
  input: {
    readonly projectId: string;
    readonly sessionId: string;
    readonly anchorMessageId: string;
  },
): Promise<void> {
  const branchMessages = await repositories.messages.listMessagesAfter({
    sessionId: input.sessionId,
    messageId: input.anchorMessageId,
  });
  const assistantMessageIds = branchMessages
    .filter((message) => message.role === 'assistant')
    .map((message) => message.id);

  // Чистим психо-предложения выкинутой ветки ДО удаления сообщений (пока message-ссылки целы),
  // иначе SET NULL осиротит их в очереди ревью (см. deleteProposalsForMessagesAfter).
  await repositories.storySubjective.deleteProposalsForMessagesAfter({
    sessionId: input.sessionId,
    anchorMessageId: input.anchorMessageId,
  });

  // Pending-кандидаты памяти ходов игрока ВНУТРИ выкидываемой ветки (глубокий откат): их FK —
  // SET NULL, без чистки они осиротело висели бы в очереди ревью (тот же паттерн, что у
  // психо-предложений выше).
  for (const message of branchMessages) {
    if (message.role === 'user') {
      await repositories.memory.deletePendingCandidatesForSourceMessage(message.id);
    }
  }

  if (assistantMessageIds.length === 0) {
    return;
  }

  await repositories.storySubjective.rollbackAppliedStatesForMessages({
    sessionId: input.sessionId,
    assistantMessageIds,
  });
  await repositories.storyState.truncateForDiscardedMessages({
    projectId: input.projectId,
    sessionId: input.sessionId,
    discardedAssistantMessageIds: assistantMessageIds,
  });
}

export async function prepareStoryRollbackTurn(
  input: PrepareStoryRollbackTurnInput,
): Promise<PreparedStoryBranchTurn> {
  const { project, session } = await loadPreparedStoryScene(input.repositories, {
    projectId: input.projectId,
    sessionId: input.sessionId,
  });
  const targetMessage = await input.repositories.messages.getMessage(input.targetUserMessageId);

  if (
    targetMessage === null ||
    targetMessage.project_id !== project.id ||
    targetMessage.session_id !== session.id
  ) {
    throw new RangeError('Сообщение отката недоступно.');
  }

  if (targetMessage.role !== 'user' || targetMessage.status !== 'complete') {
    throw new RangeError('Откат возможен только к сообщению пользователя.');
  }

  const responsePlan = await resolveStoryResponsePlan(input.repositories, project, session);
  const tokenizerRuntime = input.tokenizerRuntime ?? createEstimatedTokenizerRuntime();
  const tokenizerProfile = resolveTokenizerProfile(responsePlan.modelSelection.chatModel);
  const tokenCount = await safeCountTextWithProfile(tokenizerRuntime, {
    text: input.content,
    profile: tokenizerProfile,
  });
  const updatedUserMessage = await input.repositories.messages.updateMessageContent({
    id: targetMessage.id,
    sessionId: session.id,
    content: input.content,
    tokenCount: tokenCount?.tokens ?? null,
  });

  if (updatedUserMessage === null) {
    throw new RangeError('Сообщение отката недоступно.');
  }

  // Откат write-back'ов ветки (психо-предложения, применённая субъективка, цепочка ревизий) —
  // строго до удаления сообщений.
  await discardStoryTurnBranchWriteback(input.repositories, {
    projectId: project.id,
    sessionId: session.id,
    anchorMessageId: updatedUserMessage.id,
  });
  // Ход игрока ОТРЕДАКТИРОВАН: pending-кандидаты памяти, извлечённые из прежнего текста этого
  // сообщения, устарели (сам ряд переживает откат — кандидаты привязаны к нему, не к ответу).
  await input.repositories.memory.deletePendingCandidatesForSourceMessage(updatedUserMessage.id);
  await input.repositories.messages.deleteMessagesAfter({
    sessionId: session.id,
    messageId: updatedUserMessage.id,
  });

  return {
    project,
    responsePlan,
    session,
    userMessage: updatedUserMessage,
  };
}

export async function prepareStoryRegenerateAssistantTurn(
  input: PrepareStoryRegenerateAssistantTurnInput,
): Promise<PreparedStoryBranchTurn> {
  const { project, session } = await loadPreparedStoryScene(input.repositories, {
    projectId: input.projectId,
    sessionId: input.sessionId,
  });
  const assistantMessage = await input.repositories.messages.getMessage(input.assistantMessageId);

  if (
    assistantMessage === null ||
    assistantMessage.project_id !== project.id ||
    assistantMessage.session_id !== session.id
  ) {
    throw new RangeError('Сообщение ассистента недоступно.');
  }

  if (assistantMessage.role !== 'assistant' || assistantMessage.status === 'streaming') {
    throw new RangeError('Перегенерация доступна только для ответа ассистента.');
  }

  const userMessage = await input.repositories.messages.findNearestCompleteUserBefore({
    sessionId: session.id,
    orderIndex: assistantMessage.order_index,
  });

  if (userMessage === null) {
    throw new RangeError('Для перегенерации не найдено сообщение пользователя.');
  }

  const responsePlan = await resolveStoryResponsePlan(input.repositories, project, session);

  // Откат write-back'ов выкинутого ответа (психо-предложения, применённая субъективка, цепочка
  // ревизий состояния) — строго до удаления сообщений.
  await discardStoryTurnBranchWriteback(input.repositories, {
    projectId: project.id,
    sessionId: session.id,
    anchorMessageId: userMessage.id,
  });
  await input.repositories.messages.deleteMessagesAfter({
    sessionId: session.id,
    messageId: userMessage.id,
  });

  return {
    project,
    responsePlan,
    session,
    userMessage,
  };
}
