import type { MessageRow } from '@main/db/schema';
import type { ProviderChatMessage } from '@main/providers/types';

type RecentMessageRole = Extract<MessageRow['role'], 'user' | 'assistant'>;

type RecentMessageRow = MessageRow & {
  readonly role: RecentMessageRole;
  readonly status: 'complete';
};

type RecentWindowOptions = {
  readonly maxMessages: number;
};

export function buildRecentMessageWindow(
  messages: readonly MessageRow[],
  { maxMessages }: RecentWindowOptions,
): RecentMessageRow[] {
  if (maxMessages <= 0) {
    return [];
  }

  return [...messages]
    .filter(isProviderContextMessage)
    .sort(compareMessageRowsForDisplay)
    .slice(-maxMessages);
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
