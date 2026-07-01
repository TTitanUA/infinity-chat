import { z } from 'zod';
import { ipcContracts, isIpcChannel, type IpcChannel } from '@infinity/shared/ipc';

export type ChannelSchemaDescription = {
  readonly input: unknown;
  readonly output: unknown;
};

/** Sorted list of every known RPC channel (`domain:method`). */
export function describeChannels(): string[] {
  return Object.keys(ipcContracts).sort((a, b) => a.localeCompare(b));
}

/** JSON-Schema description of a channel's input/output, for `describe <channel>`. */
export function describeChannel(channel: string): ChannelSchemaDescription {
  if (!isIpcChannel(channel)) {
    throw new Error(
      `Неизвестный канал: ${channel}. Используй "story describe" без аргумента, чтобы увидеть список.`,
    );
  }

  const contract = ipcContracts[channel as IpcChannel];

  return {
    input: z.toJSONSchema(contract.input),
    output: z.toJSONSchema(contract.output),
  };
}
