import type { IpcResponse } from '@shared/ipc';

export type ChatContextState = IpcResponse<'chatRuntime:getContextState'>;

export function formatContextPercent(state: ChatContextState | undefined): number {
  if (state === undefined) {
    return 0;
  }

  return Math.min(100, Math.round(state.usage.ratio * 100));
}

export function formatTokenCount(value: number): string {
  return new Intl.NumberFormat('ru-RU').format(value);
}

export function formatTokenSource(source: string): string {
  switch (source) {
    case 'exact':
      return 'exact';
    case 'estimated':
    case 'estimatedFallback':
      return 'estimate';
    case 'reserved':
      return 'reserved';
    default:
      return 'unavailable';
  }
}
