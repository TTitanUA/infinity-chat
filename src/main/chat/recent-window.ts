import type { MessageRow } from '@main/db/schema';
import type { ProviderChatMessage } from '@main/providers/types';
import { estimateTextTokens } from './context-budget';

type RecentMessageRole = Extract<MessageRow['role'], 'user' | 'assistant'>;

type RecentMessageRow = MessageRow & {
  readonly role: RecentMessageRole;
  readonly status: 'complete';
};

type RecentWindowOptions = {
  readonly maxMessages: number;
  readonly maxTokens?: number;
};

export function buildRecentMessageWindow(
  messages: readonly MessageRow[],
  { maxMessages, maxTokens }: RecentWindowOptions,
): RecentMessageRow[] {
  if (maxMessages <= 0) {
    return [];
  }

  const countCappedMessages = [...messages]
    .filter(isProviderContextMessage)
    .sort(compareMessageRowsForDisplay)
    .slice(-maxMessages);

  if (maxTokens === undefined) {
    return countCappedMessages;
  }

  if (maxTokens <= 0) {
    return [];
  }

  const keptMessages: RecentMessageRow[] = [];
  let usedTokens = 0;

  for (let index = countCappedMessages.length - 1; index >= 0; index -= 1) {
    const message = countCappedMessages[index];
    if (message === undefined) {
      continue;
    }

    const messageTokens = estimateTextTokens(message.content);

    if (usedTokens + messageTokens <= maxTokens) {
      keptMessages.push(message);
      usedTokens += messageTokens;
    }
  }

  return keptMessages.reverse();
}

export function toProviderChatMessages(
  messages: readonly RecentMessageRow[],
): ProviderChatMessage[] {
  return messages.map((message) => ({
    role: message.role,
    content: message.content,
  }));
}

function isProviderContextMessage(message: MessageRow): message is RecentMessageRow {
  return (
    message.status === 'complete' &&
    (message.role === 'user' || message.role === 'assistant') &&
    message.content.trim().length > 0
  );
}

export function compareMessageRowsForDisplay(first: MessageRow, second: MessageRow): number {
  const orderDifference = first.order_index - second.order_index;

  if (orderDifference !== 0) {
    return orderDifference;
  }

  return timestampSortValue(first.created_at).localeCompare(timestampSortValue(second.created_at));
}

function timestampSortValue(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}
