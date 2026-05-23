import type { JSX } from 'react';
import { ChatSearchOverlay } from '@features/chat/ChatSearchOverlay';

type ProjectSearchOverlayProps = {
  readonly onClose: () => void;
  readonly onJumpToMessage: (messageId: string, sessionId: string) => Promise<void> | void;
  readonly projectId: string;
};

export function ProjectSearchOverlay({
  onClose,
  onJumpToMessage,
  projectId,
}: ProjectSearchOverlayProps): JSX.Element {
  return (
    <ChatSearchOverlay
      defaultScope="project"
      hideScopeSwitcher
      onClose={onClose}
      onJumpToMessage={(messageId, result) => onJumpToMessage(messageId, result.message.sessionId)}
      projectId={projectId}
      sessionId={null}
    />
  );
}
