import type { IpcResponse } from '@shared/ipc';

export type ProjectSessionListItem = IpcResponse<'sessions:list'>[number];
export type SessionStatusFilter = 'all' | 'active' | 'archived';
export type SessionStatusTone = 'success' | 'info';

export type SessionStatus = {
  readonly labelKey: Exclude<SessionStatusFilter, 'all'>;
  readonly tone: SessionStatusTone;
};

export function getSessionStatus(session: ProjectSessionListItem): SessionStatus {
  if (session.status === 'archived') {
    return {
      labelKey: 'archived',
      tone: 'info',
    };
  }

  return {
    labelKey: 'active',
    tone: 'success',
  };
}

export function filterProjectSessions(
  sessions: readonly ProjectSessionListItem[],
  statusFilter: SessionStatusFilter,
): ProjectSessionListItem[] {
  if (statusFilter === 'all') {
    return [...sessions];
  }

  return sessions.filter((session) => session.status === statusFilter);
}

export function getSessionActivityAt(session: ProjectSessionListItem): string | null {
  return session.lastMessageAt ?? session.updatedAt;
}
