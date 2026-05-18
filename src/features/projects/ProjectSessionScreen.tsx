import type { JSX } from 'react';
import { ChatScreen } from '@features/chat';

type ProjectSessionScreenProps = {
  readonly projectId: string;
  readonly sessionId: string;
};

export function ProjectSessionScreen({
  projectId,
  sessionId,
}: ProjectSessionScreenProps): JSX.Element {
  return <ChatScreen projectId={projectId} sessionId={sessionId} />;
}
