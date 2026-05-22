import type { ProjectRow, SessionRow, MessageRow } from '@main/db/schema';
import type { ProviderChatMessage } from '@main/providers/types';
import {
  createChatContextBudget,
  estimateMessageTokens,
  estimateTextTokens,
  trimTextToTokenBudget,
} from './context-budget';
import {
  buildRecentMessageWindow,
  compareMessageRowsForDisplay,
  toProviderChatMessages,
} from './recent-window';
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

  assembledMessages = buildProviderMessages({
    systemMessage,
    pinnedMessage,
    projectSettingsMessage,
    relevantMessage,
    summaryMessage,
    fileMessage,
    recentProviderMessages,
  });

  return fitRequiredMessagesToBudget({
    messages: assembledMessages,
    systemMessage,
    projectSettingsMessage,
    inputBudget: budget.inputBudget,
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

  return keptRecentMessages;
}

function fitRequiredMessagesToBudget(input: {
  readonly messages: readonly ProviderChatMessage[];
  readonly systemMessage: ProviderChatMessage;
  readonly projectSettingsMessage: ProviderChatMessage;
  readonly inputBudget: number;
}): ProviderChatMessage[] {
  let fittedMessages = [...input.messages];

  if (estimateMessagesTokens(fittedMessages) <= input.inputBudget) {
    return fittedMessages;
  }

  const protectedNewestUserIndex = findNewestProviderUserMessageIndex(fittedMessages);

  if (protectedNewestUserIndex !== -1) {
    const protectedNewestUserMessage = fittedMessages[protectedNewestUserIndex];

    if (protectedNewestUserMessage !== undefined) {
      fittedMessages = trimProviderMessageAtIndexToFit({
        messages: fittedMessages,
        messageIndex: protectedNewestUserIndex,
        inputBudget: input.inputBudget,
        minimumContentTokens: estimateRequiredPrefixTokens(protectedNewestUserMessage.content),
      });
    }
  }

  if (estimateMessagesTokens(fittedMessages) <= input.inputBudget) {
    return fittedMessages;
  }

  const systemMessageIndex = fittedMessages.indexOf(input.systemMessage);

  if (systemMessageIndex !== -1) {
    fittedMessages = trimProviderMessageAtIndexToFit({
      messages: fittedMessages,
      messageIndex: systemMessageIndex,
      inputBudget: input.inputBudget,
    });
  }

  if (estimateMessagesTokens(fittedMessages) <= input.inputBudget) {
    return fittedMessages;
  }

  const projectSettingsMessageIndex = fittedMessages.indexOf(input.projectSettingsMessage);

  if (projectSettingsMessageIndex !== -1) {
    fittedMessages = trimProviderMessageAtIndexToFit({
      messages: fittedMessages,
      messageIndex: projectSettingsMessageIndex,
      inputBudget: input.inputBudget,
    });
  }

  return fittedMessages;
}

function findNewestProviderUserMessageIndex(messages: readonly ProviderChatMessage[]): number {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === 'user') {
      return index;
    }
  }

  return -1;
}

function trimProviderMessageAtIndexToFit(input: {
  readonly messages: readonly ProviderChatMessage[];
  readonly messageIndex: number;
  readonly inputBudget: number;
  readonly minimumContentTokens?: number;
}): ProviderChatMessage[] {
  const message = input.messages[input.messageIndex];

  if (message === undefined) {
    return [...input.messages];
  }

  const messagesWithEmptyTarget = input.messages.map((item, index) =>
    index === input.messageIndex ? { ...item, content: '' } : item,
  );
  const availableContentTokens =
    input.inputBudget - estimateMessagesTokens(messagesWithEmptyTarget);
  const contentBudget = Math.max(input.minimumContentTokens ?? 1, availableContentTokens);
  const trimmedContent = trimRequiredMessageContent(message.content, contentBudget);

  return input.messages.map((item, index) =>
    index === input.messageIndex ? { ...item, content: trimmedContent } : item,
  );
}

const REQUIRED_PREFIX_TOKEN_CAP = 8;

function estimateRequiredPrefixTokens(content: string): number {
  const prefix = content.trimStart().match(/^\S+/)?.[0] ?? '';

  if (prefix.length === 0) {
    return 1;
  }

  return Math.min(REQUIRED_PREFIX_TOKEN_CAP, estimateTextTokens(prefix));
}

function trimRequiredMessageContent(content: string, maxTokens: number): string {
  const trimmed = trimTextToTokenBudget(content, Math.max(1, maxTokens)).content;

  if (trimmed.trim().length > 0) {
    return trimmed;
  }

  return content.trim().slice(0, 1);
}
