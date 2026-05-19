import {
  chatStreamEventSchema,
  ipcContracts,
  type IpcChannel,
  type IpcEnvelope,
  type IpcResponse,
} from '@shared/ipc';
import type { BackendServices } from '@main/services';
import { toUserFacingError } from './error-mapping';

export type IpcMainLike = {
  readonly handle: (
    channel: string,
    listener: (event: unknown, payload: unknown) => Promise<IpcEnvelope<unknown>>,
  ) => void;
  readonly removeHandler: (channel: string) => void;
};

export type IpcEventLike = {
  readonly sender?: {
    readonly send: (channel: string, payload: unknown) => void;
  };
};

type DomainHandler = (payload: unknown, event: IpcEventLike) => Promise<IpcEnvelope<unknown>>;

export type NativeFileDialogAdapter = {
  readonly showOpenFileDialog: (
    event: IpcEventLike,
  ) => Promise<{ readonly canceled: boolean; readonly filePaths: readonly string[] }>;
};

export type IpcHandlerAdapters = {
  readonly nativeFiles?: NativeFileDialogAdapter;
};

type FileRegistrationService = BackendServices['files'] & {
  readonly registerLocalFiles: (input: {
    readonly projectId: string;
    readonly sessionId: string | null;
    readonly localPaths: readonly string[];
  }) => Promise<IpcResponse<'files:selectAndRegister'>>;
};

function ok<T>(data: T): IpcEnvelope<T> {
  return { ok: true, data };
}

function getFileRegistrationService(services: BackendServices): FileRegistrationService {
  if ('registerLocalFiles' in services.files) {
    return services.files as FileRegistrationService;
  }

  throw new Error('File registration service is unavailable.');
}

function createHandlers(
  services: BackendServices,
  adapters: IpcHandlerAdapters,
): Record<IpcChannel, DomainHandler> {
  return {
    'setup:getStatus': async (payload) => {
      ipcContracts['setup:getStatus'].input.parse(payload);
      return ok(await services.setup.getStatus());
    },
    'setup:complete': async (payload) =>
      ok(await services.setup.complete(ipcContracts['setup:complete'].input.parse(payload))),
    'settings:get': async (payload) =>
      ok(await services.appSettings.get(ipcContracts['settings:get'].input.parse(payload))),
    'settings:set': async (payload) =>
      ok(await services.appSettings.set(ipcContracts['settings:set'].input.parse(payload))),
    'projects:list': async (payload) => {
      ipcContracts['projects:list'].input.parse(payload);
      return ok(await services.projects.list());
    },
    'projects:get': async (payload) =>
      ok(await services.projects.get(ipcContracts['projects:get'].input.parse(payload))),
    'projects:create': async (payload) =>
      ok(await services.projects.create(ipcContracts['projects:create'].input.parse(payload))),
    'projects:createChat': async (payload) =>
      ok(
        await services.projects.createChat(
          ipcContracts['projects:createChat'].input.parse(payload),
        ),
      ),
    'sessions:list': async (payload) =>
      ok(await services.sessions.list(ipcContracts['sessions:list'].input.parse(payload))),
    'sessions:get': async (payload) =>
      ok(await services.sessions.get(ipcContracts['sessions:get'].input.parse(payload))),
    'sessions:create': async (payload) =>
      ok(await services.sessions.create(ipcContracts['sessions:create'].input.parse(payload))),
    'messages:listRecent': async (payload) =>
      ok(
        await services.messages.listRecent(
          ipcContracts['messages:listRecent'].input.parse(payload),
        ),
      ),
    'messages:listPage': async (payload) =>
      ok(await services.messages.listPage(ipcContracts['messages:listPage'].input.parse(payload))),
    'messages:getAround': async (payload) =>
      ok(
        await services.messages.getAround(ipcContracts['messages:getAround'].input.parse(payload)),
      ),
    'messages:search': async (payload) =>
      ok(await services.messages.search(ipcContracts['messages:search'].input.parse(payload))),
    'messages:append': async (payload) =>
      ok(await services.messages.append(ipcContracts['messages:append'].input.parse(payload))),
    'chatRuntime:sendMessage': async (payload, event) => {
      const sender = event.sender;

      if (!sender) {
        throw new Error('Chat runtime stream sender is unavailable.');
      }

      return ok(
        await services.chatRuntime.sendMessage(
          ipcContracts['chatRuntime:sendMessage'].input.parse(payload),
          (streamEvent) => {
            sender.send('chatRuntime:streamEvent', chatStreamEventSchema.parse(streamEvent));
          },
        ),
      );
    },
    'providers:list': async (payload) => {
      ipcContracts['providers:list'].input.parse(payload);
      return ok(await services.providers.list());
    },
    'providers:listModels': async (payload) =>
      ok(
        await services.providers.listModels(
          ipcContracts['providers:listModels'].input.parse(payload),
        ),
      ),
    'providers:saveOpenAiCompatible': async (payload) =>
      ok(
        await services.providers.saveOpenAiCompatible(
          ipcContracts['providers:saveOpenAiCompatible'].input.parse(payload),
        ),
      ),
    'providers:probeOpenAiCompatible': async (payload) =>
      ok(
        await services.providers.probeOpenAiCompatible(
          ipcContracts['providers:probeOpenAiCompatible'].input.parse(payload),
        ),
      ),
    'providers:syncModels': async (payload) =>
      ok(
        await services.providers.syncModels(
          ipcContracts['providers:syncModels'].input.parse(payload),
        ),
      ),
    'health:get': async (payload) => {
      ipcContracts['health:get'].input.parse(payload);
      return ok(await services.health.get());
    },
    'files:listProjectFiles': async (payload) =>
      ok(
        await services.files.listProjectFiles(
          ipcContracts['files:listProjectFiles'].input.parse(payload),
        ),
      ),
    'files:selectAndRegister': async (payload, event) => {
      const parsed = ipcContracts['files:selectAndRegister'].input.parse(payload);

      if (adapters.nativeFiles === undefined) {
        throw new Error('Native file dialog is unavailable.');
      }

      const selection = await adapters.nativeFiles.showOpenFileDialog(event);

      if (selection.canceled || selection.filePaths.length === 0) {
        return ok({ cancelled: true, files: [], rejected: [] });
      }

      return ok(
        await getFileRegistrationService(services).registerLocalFiles({
          projectId: parsed.projectId,
          sessionId: parsed.sessionId ?? null,
          localPaths: selection.filePaths,
        }),
      );
    },
    'memory:listActive': async (payload) =>
      ok(await services.memory.listActive(ipcContracts['memory:listActive'].input.parse(payload))),
    'memory:createManual': async (payload) =>
      ok(
        await services.memory.createManual(
          ipcContracts['memory:createManual'].input.parse(payload),
        ),
      ),
    'jobs:create': async (payload) =>
      ok(await services.jobs.create(ipcContracts['jobs:create'].input.parse(payload))),
    'jobs:update': async (payload) =>
      ok(await services.jobs.update(ipcContracts['jobs:update'].input.parse(payload))),
    'jobs:listActive': async (payload) => {
      ipcContracts['jobs:listActive'].input.parse(payload);
      return ok(await services.jobs.listActive());
    },
  };
}

export function registerIpcHandlers(
  ipcMain: IpcMainLike,
  services: BackendServices,
  adapters: IpcHandlerAdapters = {},
): () => void {
  const handlers = createHandlers(services, adapters);
  const channels = Object.keys(handlers) as IpcChannel[];

  for (const channel of channels) {
    ipcMain.handle(channel, async (event, payload) => {
      try {
        const envelope = await handlers[channel](payload, event as IpcEventLike);

        if (!envelope.ok) {
          return envelope;
        }

        return ok(ipcContracts[channel].output.parse(envelope.data));
      } catch (error) {
        return {
          ok: false,
          error: toUserFacingError(error),
        };
      }
    });
  }

  return () => {
    for (const channel of channels) {
      ipcMain.removeHandler(channel);
    }
  };
}
