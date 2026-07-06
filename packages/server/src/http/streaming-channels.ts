import type { IpcChannel } from '@shared/ipc';

/**
 * Channels whose service takes an `onStreamEvent` callback and pushes incremental
 * events before resolving. Over HTTP these are served as `text/event-stream`:
 * `event: stream` frames per delta, then a final `event: result` frame carrying
 * the `IpcEnvelope`. All other channels are plain JSON request/response.
 */
export const STREAMING_CHANNELS: ReadonlySet<IpcChannel> = new Set<IpcChannel>([
  'chatRuntime:sendMessage',
  'chatRuntime:rollbackToMessage',
  'chatRuntime:regenerateAssistantMessage',
  'storyRuntime:sendTurn',
  'storyRuntime:rollbackToMessage',
  'storyRuntime:regenerateAssistantMessage',
  'copilot:sendTurn',
  'copilot:regenerateTurn',
]);

export function isStreamingChannel(channel: IpcChannel): boolean {
  return STREAMING_CHANNELS.has(channel);
}
