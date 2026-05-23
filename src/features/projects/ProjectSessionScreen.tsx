import type { JSX } from 'react';
import { ChatScreen } from '@features/chat';

type ProjectSessionScreenProps = {
  readonly highlightedMessageId?: string | null;
  readonly navigateToSessionMessage?:
    | ((messageId: string, sessionId: string) => Promise<void> | void)
    | undefined;
  readonly onBackToProject?: (() => Promise<void> | void) | undefined;
  readonly onProjectDeleted?: (() => Promise<void> | void) | undefined;
  readonly projectId: string;
  readonly sessionId: string;
};

export function ProjectSessionScreen({
  highlightedMessageId = null,
  navigateToSessionMessage,
  onBackToProject,
  onProjectDeleted,
  projectId,
  sessionId,
}: ProjectSessionScreenProps): JSX.Element {
  return (
    <ChatScreen
      highlightedMessageId={highlightedMessageId}
      navigateToSessionMessage={navigateToSessionMessage}
      onBackToProject={onBackToProject}
      onProjectDeleted={onProjectDeleted}
      projectId={projectId}
      sessionId={sessionId}
    />
  );
}
