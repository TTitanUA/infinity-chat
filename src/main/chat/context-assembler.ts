import type { ProjectRow, SessionRow, MessageRow } from '@main/db/schema';
import type { ProviderChatMessage } from '@main/providers/types';
import {
  createChatContextBudget,
  estimateMessageTokens,
  estimateTextTokens,
  trimTextToTokenBudget,
} from './context-budget';
import { buildRecentMessageWindow, toProviderChatMessages } from './recent-window';
import { buildProjectSettingsPrompt, buildProjectSystemPrompt } from './system-prompt';

const DEFAULT_RECENT_WINDOW_SIZE = 24;

type ProviderContextMessageRow = MessageRow & {
  readonly role: Extract<MessageRow['role'], 'user' | 'assistant'>;
  readonly status: 'complete';
};

type UserContextMessageRow = ProviderContextMessageRow & {
  readonly role: 'user';
};

type AssembleChatContextInput = {
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly pinnedMemoryContextMessage?: ProviderChatMessage | null;
  readonly relevantMemoryContextMessage?: ProviderChatMessage | null;
  readonly summaryContextMessage?: ProviderChatMessage | null;
  readonly fileContextMessage?: ProviderChatMessage | null;
  readonly recentMessages: readonly MessageRow[];
  readonly maxRecentMessages?: number;
  readonly selectedModelContextWindow?: number | null;
};

export function assembleChatContextV0({
  project,
  session,
  pinnedMemoryContextMessage,
  relevantMemoryContextMessage,
  summaryContextMessage,
  fileContextMessage,
  recentMessages,
  maxRecentMessages = DEFAULT_RECENT_WINDOW_SIZE,
  selectedModelContextWindow,
}: AssembleChatContextInput): ProviderChatMessage[] {
  const budget = createChatContextBudget(
    selectedModelContextWindow === undefined ? {} : { contextWindow: selectedModelContextWindow },
  );
  const systemMessage: ProviderChatMessage = {
    role: 'system',
    content: buildProjectSystemPrompt(project, session),
  };
  const projectSettingsMessage: ProviderChatMessage = {
    role: 'system',
    content: buildProjectSettingsPrompt(project),
  };
  let pinnedMessage = trimOptionalMessage(
    pinnedMemoryContextMessage,
    budget.reservations.pinnedMemory,
  );
  let relevantMessage = trimOptionalMessage(
    relevantMemoryContextMessage,
    budget.reservations.relevantMemory,
  );
  let summaryMessage = trimOptionalMessage(
    summaryContextMessage,
    budget.reservations.activeSummary,
  );
  let fileMessage = trimOptionalMessage(fileContextMessage, budget.reservations.fileContext);
  const recentWindow = buildRecentMessageWindow(recentMessages, {
    maxMessages: maxRecentMessages,
  });
  const protectedNewestUserMessage = findNewestCompleteNonEmptyUserMessage(recentMessages);
  const recentWindowWithProtectedUser = includeProtectedNewestUserMessage(
    recentWindow,
    protectedNewestUserMessage,
  );
  let recentProviderMessages = fitRecentMessagesToReservation(
    toProviderChatMessages(recentWindowWithProtectedUser),
    budget.reservations.recentWindow,
  );

  let assembledMessages = buildProviderMessages({
    systemMessage,
    pinnedMessage,
    projectSettingsMessage,
    relevantMessage,
    summaryMessage,
    fileMessage,
    recentProviderMessages,
  });

  if (estimateMessagesTokens(assembledMessages) <= budget.inputBudget) {
    return assembledMessages;
  }

  relevantMessage = null;
  assembledMessages = buildProviderMessages({
    systemMessage,
    pinnedMessage,
    projectSettingsMessage,
    relevantMessage,
    summaryMessage,
    fileMessage,
    recentProviderMessages,
  });

  if (estimateMessagesTokens(assembledMessages) <= budget.inputBudget) {
    return assembledMessages;
  }

  fileMessage = null;
  assembledMessages = buildProviderMessages({
    systemMessage,
    pinnedMessage,
    projectSettingsMessage,
    relevantMessage,
    summaryMessage,
    fileMessage,
    recentProviderMessages,
  });

  if (estimateMessagesTokens(assembledMessages) <= budget.inputBudget) {
    return assembledMessages;
  }

  summaryMessage = null;
  assembledMessages = buildProviderMessages({
    systemMessage,
    pinnedMessage,
    projectSettingsMessage,
    relevantMessage,
    summaryMessage,
    fileMessage,
    recentProviderMessages,
  });

  if (estimateMessagesTokens(assembledMessages) <= budget.inputBudget) {
    return assembledMessages;
  }

  if (pinnedMessage !== null) {
    const messagesWithoutPinned = buildProviderMessages({
      systemMessage,
      pinnedMessage: null,
      projectSettingsMessage,
      relevantMessage,
      summaryMessage,
      fileMessage,
      recentProviderMessages,
    });
    const pinnedContentBudget =
      budget.inputBudget -
      estimateMessagesTokens(messagesWithoutPinned) -
      estimateMessageTokens({ role: pinnedMessage.role, content: '' });
    pinnedMessage = trimOptionalMessage(pinnedMessage, pinnedContentBudget);
  }

  assembledMessages = buildProviderMessages({
    systemMessage,
    pinnedMessage,
    projectSettingsMessage,
    relevantMessage,
    summaryMessage,
    fileMessage,
    recentProviderMessages,
  });

  if (estimateMessagesTokens(assembledMessages) <= budget.inputBudget) {
    return assembledMessages;
  }

  recentProviderMessages = dropRecentMessagesToFit({
    systemMessage,
    pinnedMessage,
    projectSettingsMessage,
    relevantMessage,
    summaryMessage,
    fileMessage,
    recentProviderMessages,
    inputBudget: budget.inputBudget,
  });

  return buildProviderMessages({
    systemMessage,
    pinnedMessage,
    projectSettingsMessage,
    relevantMessage,
    summaryMessage,
    fileMessage,
    recentProviderMessages,
  });
}

function trimOptionalMessage(
  message: ProviderChatMessage | null | undefined,
  maxTokens: number,
): ProviderChatMessage | null {
  if (message === undefined || message === null) {
    return null;
  }

  const trimmed = trimTextToTokenBudget(message.content, maxTokens).content;

  if (trimmed.length === 0) {
    return null;
  }

  return {
    role: message.role,
    content: trimmed,
  };
}

function buildProviderMessages(input: {
  readonly systemMessage: ProviderChatMessage;
  readonly pinnedMessage: ProviderChatMessage | null;
  readonly projectSettingsMessage: ProviderChatMessage;
  readonly relevantMessage: ProviderChatMessage | null;
  readonly summaryMessage: ProviderChatMessage | null;
  readonly fileMessage: ProviderChatMessage | null;
  readonly recentProviderMessages: readonly ProviderChatMessage[];
}): ProviderChatMessage[] {
  return [
    input.systemMessage,
    ...optionalProviderMessage(input.pinnedMessage),
    input.projectSettingsMessage,
    ...optionalProviderMessage(input.relevantMessage),
    ...optionalProviderMessage(input.summaryMessage),
    ...optionalProviderMessage(input.fileMessage),
    ...input.recentProviderMessages,
  ];
}

function optionalProviderMessage(message: ProviderChatMessage | null): ProviderChatMessage[] {
  return message === null ? [] : [message];
}

function estimateMessagesTokens(messages: readonly ProviderChatMessage[]): number {
  return messages.reduce((sum, message) => sum + estimateMessageTokens(message), 0);
}

function findNewestCompleteNonEmptyUserMessage(
  messages: readonly MessageRow[],
): UserContextMessageRow | null {
  return (
    [...messages]
      .filter(isCompleteNonEmptyUserMessage)
      .sort(compareMessageRowsForDisplay)
      .at(-1) ?? null
  );
}

function isCompleteNonEmptyUserMessage(message: MessageRow): message is UserContextMessageRow {
  return (
    message.status === 'complete' &&
    message.role === 'user' &&
    message.content.trim().length > 0
  );
}

function includeProtectedNewestUserMessage(
  recentWindow: readonly ProviderContextMessageRow[],
  protectedNewestUserMessage: UserContextMessageRow | null,
): ProviderContextMessageRow[] {
  if (
    protectedNewestUserMessage === null ||
    recentWindow.some((message) => message.id === protectedNewestUserMessage.id)
  ) {
    return [...recentWindow];
  }

  return [...recentWindow, protectedNewestUserMessage].sort(compareMessageRowsForDisplay);
}

function compareMessageRowsForDisplay(first: MessageRow, second: MessageRow): number {
  const orderDifference = first.order_index - second.order_index;

  if (orderDifference !== 0) {
    return orderDifference;
  }

  return timestampSortValue(first.created_at).localeCompare(timestampSortValue(second.created_at));
}

function timestampSortValue(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function fitRecentMessagesToReservation(
  recentProviderMessages: readonly ProviderChatMessage[],
  maxTokens: number,
): ProviderChatMessage[] {
  const protectedNewestUserMessage =
    [...recentProviderMessages].reverse().find((message) => message.role === 'user') ?? null;

  if (protectedNewestUserMessage === null && maxTokens <= 0) {
    return [];
  }

  const keptRecentMessages: ProviderChatMessage[] = [];
  let usedTokens =
    protectedNewestUserMessage === null
      ? 0
      : estimateTextTokens(protectedNewestUserMessage.content);

  for (let index = recentProviderMessages.length - 1; index >= 0; index -= 1) {
    const message = recentProviderMessages[index];
    if (message === undefined) {
      continue;
    }

    if (message === protectedNewestUserMessage) {
      keptRecentMessages.push(message);
      continue;
    }

    const messageTokens = estimateTextTokens(message.content);

    if (usedTokens + messageTokens <= maxTokens) {
      keptRecentMessages.push(message);
      usedTokens += messageTokens;
    }
  }

  return keptRecentMessages.reverse();
}

function dropRecentMessagesToFit(input: {
  readonly systemMessage: ProviderChatMessage;
  readonly pinnedMessage: ProviderChatMessage | null;
  readonly projectSettingsMessage: ProviderChatMessage;
  readonly relevantMessage: ProviderChatMessage | null;
  readonly summaryMessage: ProviderChatMessage | null;
  readonly fileMessage: ProviderChatMessage | null;
  readonly recentProviderMessages: readonly ProviderChatMessage[];
  readonly inputBudget: number;
}): ProviderChatMessage[] {
  const keptRecentMessages = [...input.recentProviderMessages];
  const protectedNewestUserMessage =
    [...keptRecentMessages].reverse().find((message) => message.role === 'user') ?? null;

  while (
    estimateMessagesTokens(
      buildProviderMessages({ ...input, recentProviderMessages: keptRecentMessages }),
    ) > input.inputBudget
  ) {
    const dropIndex = keptRecentMessages.findIndex(
      (message) => message !== protectedNewestUserMessage,
    );

    if (dropIndex === -1) {
      break;
    }

    keptRecentMessages.splice(dropIndex, 1);
  }

  if (
    protectedNewestUserMessage !== null &&
    estimateMessagesTokens(
      buildProviderMessages({ ...input, recentProviderMessages: keptRecentMessages }),
    ) > input.inputBudget
  ) {
    return trimProtectedRecentMessageToFit({
      ...input,
      recentProviderMessages: keptRecentMessages,
      protectedNewestUserMessage,
    });
  }

  return keptRecentMessages;
}

function trimProtectedRecentMessageToFit(input: {
  readonly systemMessage: ProviderChatMessage;
  readonly pinnedMessage: ProviderChatMessage | null;
  readonly projectSettingsMessage: ProviderChatMessage;
  readonly relevantMessage: ProviderChatMessage | null;
  readonly summaryMessage: ProviderChatMessage | null;
  readonly fileMessage: ProviderChatMessage | null;
  readonly recentProviderMessages: readonly ProviderChatMessage[];
  readonly inputBudget: number;
  readonly protectedNewestUserMessage: ProviderChatMessage;
}): ProviderChatMessage[] {
  const protectedIndex = input.recentProviderMessages.indexOf(input.protectedNewestUserMessage);

  if (protectedIndex === -1) {
    return [...input.recentProviderMessages];
  }

  const messagesWithEmptyProtectedUser = input.recentProviderMessages.map((message, index) =>
    index === protectedIndex ? { ...message, content: '' } : message,
  );
  const contentBudget =
    input.inputBudget -
    estimateMessagesTokens(
      buildProviderMessages({
        ...input,
        recentProviderMessages: messagesWithEmptyProtectedUser,
      }),
    );
  const trimmedContent = trimRequiredMessageContent(
    input.protectedNewestUserMessage.content,
    contentBudget,
  );

  return input.recentProviderMessages.map((message, index) =>
    index === protectedIndex ? { ...message, content: trimmedContent } : message,
  );
}

function trimRequiredMessageContent(content: string, maxTokens: number): string {
  const trimmed = trimTextToTokenBudget(content, Math.max(1, maxTokens)).content;

  if (trimmed.trim().length > 0) {
    return trimmed;
  }

  return content.trim().slice(0, 1);
}
