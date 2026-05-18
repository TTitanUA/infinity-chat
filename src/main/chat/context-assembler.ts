import type { ProjectRow, SessionRow, MessageRow } from '@main/db/schema';
import type { ProviderChatMessage } from '@main/providers/types';
import { buildRecentMessageWindow, toProviderChatMessages } from './recent-window';
import { buildProjectSettingsPrompt, buildProjectSystemPrompt } from './system-prompt';

const DEFAULT_RECENT_WINDOW_SIZE = 24;

type AssembleChatContextInput = {
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly recentMessages: readonly MessageRow[];
  readonly maxRecentMessages?: number;
};

export function assembleChatContextV0({
  project,
  session,
  recentMessages,
  maxRecentMessages = DEFAULT_RECENT_WINDOW_SIZE,
}: AssembleChatContextInput): ProviderChatMessage[] {
  const recentWindow = buildRecentMessageWindow(recentMessages, {
    maxMessages: maxRecentMessages,
  });

  return [
    {
      role: 'system',
      content: buildProjectSystemPrompt(project, session),
    },
    {
      role: 'system',
      content: buildProjectSettingsPrompt(project),
    },
    ...toProviderChatMessages(recentWindow),
  ];
}
