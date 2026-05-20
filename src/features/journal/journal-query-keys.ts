import type { IpcRequest } from '@shared/ipc';

export const journalQueryKeys = {
  entries: (input: IpcRequest<'journal:list'>) => ['journal', 'entries', input] as const,
};
