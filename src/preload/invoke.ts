import { ipcRenderer } from 'electron';
import {
  InfinityApiError,
  type IpcChannel,
  type IpcEnvelope,
  type IpcRequest,
  type IpcResponse,
} from '@shared/ipc';

export async function invokeDomain<C extends IpcChannel>(
  channel: C,
  payload?: IpcRequest<C>,
): Promise<IpcResponse<C>> {
  const envelope = (await ipcRenderer.invoke(channel, payload)) as IpcEnvelope<IpcResponse<C>>;

  if (!envelope.ok) {
    throw new InfinityApiError(envelope.error);
  }

  return envelope.data;
}
