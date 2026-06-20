import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import type { IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';
import { createInfinityQueryClient } from '@app/query';
import { createAppRouter } from '@app/routing/router';
import { useUiStore } from '@app/state';

const appShellCss = readFileSync(
  resolve(process.cwd(), 'packages/web/src/app/shell/AppShell.module.css'),
  'utf8',
);

beforeAll(() => {
  Object.defineProperty(window, 'scrollTo', {
    configurable: true,
    value: vi.fn(),
  });
});

const windowControls: ElectronBridge['windowControls'] = {
  close: vi.fn().mockResolvedValue(undefined),
  getState: vi.fn().mockResolvedValue({ isMaximized: false }),
  minimize: vi.fn().mockResolvedValue(undefined),
  toggleMaximize: vi.fn().mockResolvedValue({ isMaximized: true }),
};

function setupStatus(configured = true): IpcResponse<'setup:getStatus'> {
  return {
    configured,
    dataDirectory: 'F:\\mock-user-data\\data',
    databasePath: 'postgres://127.0.0.1:17001/infinity_chat',
    embeddings: {
      configured: false,
      count: 0,
    },
    locale: 'ru',
    models: {
      chatConfigured: false,
      chatCount: 0,
    },
    providers: {
      configured: false,
      count: 0,
      enabledCount: 0,
    },
    vision: {
      available: false,
      count: 0,
    },
  };
}

function healthStatus({
  configured = false,
  overall = 'warning',
}: {
  readonly configured?: boolean;
  readonly overall?: IpcResponse<'health:get'>['overall'];
} = {}): IpcResponse<'health:get'> {
  return {
    backgroundJobs: {
      active: 0,
    },
    database: {
      status: 'ok',
    },
    qdrant: {
      status: 'ok',
    },
    fileVault: {
      status: 'ok',
    },
    embeddings: {
      configured,
      count: configured ? 1 : 0,
    },
    models: {
      chatConfigured: configured,
      chatCount: configured ? 1 : 0,
    },
    overall,
    providers: {
      configured,
      count: configured ? 1 : 0,
      enabledCount: configured ? 1 : 0,
    },
    vision: {
      available: configured,
      count: configured ? 1 : 0,
    },
  };
}

function project(
  overrides: Partial<NonNullable<IpcResponse<'projects:get'>>> = {},
): NonNullable<IpcResponse<'projects:get'>> {
  return {
    chatModelId: null,
    createdAt: '2026-05-18T07:00:00.000Z',
    embeddingModelId: null,
    id: 'project-1',
    language: 'ru',
    lastOpenedAt: null,
    nsfw: false,
    providerId: null,
    status: 'active',
    tags: [],
    title: 'Тестовый проект',
    type: 'chat',
    updatedAt: '2026-05-18T07:00:00.000Z',
    ...overrides,
  };
}

function renderShell() {
  const router = createAppRouter(createMemoryHistory({ initialEntries: ['/projects'] }));

  render(
    <QueryClientProvider client={createInfinityQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  return router;
}

function renderRoute(path: string): void {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));

  render(
    <QueryClientProvider client={createInfinityQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('TitleBar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useUiStore.getState().resetUiState();

    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        getAppInfo: vi.fn().mockResolvedValue({
          name: 'Infinity Chat',
          platform: 'win32',
          version: '0.1.0',
        }),
        health: {
          get: vi.fn().mockResolvedValue(healthStatus()),
        },
        chatRuntime: {
          onStreamEvent: vi.fn(() => () => undefined),
          sendMessage: vi.fn(),
        },
        files: {
          listProjectFiles: vi.fn().mockResolvedValue([]),
          selectAndRegister: vi
            .fn()
            .mockResolvedValue({ cancelled: false, files: [], rejected: [] }),
        },
        jobs: {
          listActive: vi.fn().mockResolvedValue([]),
        },
        journal: {
          clear: vi.fn().mockResolvedValue({ deletedCount: 0 }),
          list: vi.fn().mockResolvedValue({
            entries: [],
            nextCursor: null,
          }),
        },
        memory: {
          approveCandidate: vi.fn(),
          createManual: vi.fn(),
          delete: vi.fn(),
          extractCandidates: vi.fn(),
          listCandidates: vi.fn().mockResolvedValue([]),
          listEvents: vi.fn().mockResolvedValue([]),
          listProjectMemory: vi.fn().mockResolvedValue([]),
          rejectCandidate: vi.fn(),
          update: vi.fn(),
        },
        messages: {
          append: vi.fn(),
          getAround: vi.fn(),
          listPage: vi.fn().mockResolvedValue({
            messages: [],
            pageInfo: {
              hasMoreAfter: false,
              hasMoreBefore: false,
              newestOrderIndex: null,
              oldestOrderIndex: null,
            },
          }),
          listRecent: vi.fn().mockResolvedValue([]),
          search: vi.fn().mockResolvedValue([]),
        },
        ping: vi.fn().mockResolvedValue('pong'),
        projects: {
          create: vi.fn(),
          createChat: vi.fn(),
          createStory: vi.fn(),
          get: vi.fn().mockResolvedValue(project()),
          list: vi.fn().mockResolvedValue([]),
        },
        providers: {
          list: vi.fn().mockResolvedValue([]),
          listModels: vi.fn().mockResolvedValue([]),
          probeOpenAiCompatible: vi.fn().mockResolvedValue({
            chatModelCount: 1,
            modelCount: 1,
          }),
          saveOpenAiCompatible: vi.fn(),
          syncModels: vi.fn().mockResolvedValue([]),
        },
        setup: {
          complete: vi.fn().mockResolvedValue(setupStatus()),
          getStatus: vi.fn().mockResolvedValue(setupStatus()),
        },
        storyCharacterAgents: {
          list: vi.fn().mockResolvedValue([]),
          update: vi.fn(),
        },
        storyCodex: {
          archiveEntity: vi.fn(),
          archiveEvent: vi.fn(),
          archiveRelation: vi.fn(),
          createEntity: vi.fn(),
          createEvent: vi.fn(),
          createRelation: vi.fn(),
          listEntities: vi.fn().mockResolvedValue([]),
          listEntityKinds: vi
            .fn()
            .mockResolvedValue([
              { id: 'character', label: 'Character', createdAt: '2026-05-18T10:00:00.000Z' },
            ]),
          listEvents: vi.fn().mockResolvedValue([]),
          listRelations: vi.fn().mockResolvedValue([]),
          updateEntity: vi.fn(),
          updateEvent: vi.fn(),
          updateRelation: vi.fn(),
        },
        storyRuntime: {
          applySubjectiveProposal: vi.fn(),
          approveSubjectiveProposal: vi.fn(),
          generateChoices: vi.fn(),
          getContextState: vi.fn(),
          onStreamEvent: vi.fn(() => () => undefined),
          rejectSubjectiveProposal: vi.fn(),
          regenerateAssistantMessage: vi.fn(),
          rollbackToMessage: vi.fn(),
          sendTurn: vi.fn(),
        },
        windowControls,
      } satisfies Partial<ElectronBridge>,
    });

    Object.defineProperty(window, 'shellNative', {
      configurable: true,
      value: {
        getAppInfo: vi.fn().mockResolvedValue({
          name: 'Infinity Chat',
          platform: 'win32',
          version: '0.1.0',
        }),
        windowControls,
      },
    });
  });

  it('shows shell affordances', async () => {
    renderShell();

    expect(await screen.findByText('Infinity Chat')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Проект' })).not.toBeInTheDocument();
    expect(screen.getByText('Ctrl+K')).toBeInTheDocument();
    expect(screen.getByLabelText('Открыть настройки')).toBeInTheDocument();
    expect(await screen.findByLabelText('Требуется настройка провайдера')).toBeInTheDocument();
    expect(screen.getByLabelText('Открыть журнал')).toBeInTheDocument();
    expect(screen.getByLabelText('Свернуть')).toBeInTheDocument();
    expect(screen.getByLabelText('Развернуть')).toBeInTheDocument();
    expect(screen.getByLabelText('Закрыть')).toBeInTheDocument();
  });

  it('opens journal overlay from the title bar', async () => {
    renderShell();

    fireEvent.click(await screen.findByRole('button', { name: 'Открыть журнал' }));

    expect(await screen.findByRole('dialog', { name: 'Журнал' })).toBeInTheDocument();
    expect(window.infinity.journal.list).toHaveBeenCalled();
  });

  it('opens the command palette with Ctrl+K and from the title bar affordance', async () => {
    renderShell();

    expect(await screen.findByText('Ctrl+K')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });

    expect(await screen.findByRole('dialog', { name: 'Команды' })).toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Команда' }), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Открыть команды' }));

    expect(await screen.findByRole('dialog', { name: 'Команды' })).toBeInTheDocument();
  });

  it('navigates to settings from the title bar without opening a dialog', async () => {
    const router = renderShell();

    fireEvent.click(await screen.findByRole('button', { name: 'Открыть настройки' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/settings');
    });
    expect(await screen.findByRole('heading', { name: 'Настройки' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Настройки' })).not.toBeInTheDocument();
  });

  it('opens health details as an overlay from the health indicator', async () => {
    renderShell();

    fireEvent.click(await screen.findByRole('button', { name: 'Требуется настройка провайдера' }));

    expect(await screen.findByRole('dialog', { name: 'Состояние приложения' })).toBeInTheDocument();
  });

  it('opens background jobs from the quiet jobs indicator', async () => {
    renderShell();

    fireEvent.click(await screen.findByRole('button', { name: 'Фоновые задачи' }));

    expect(await screen.findByRole('dialog', { name: 'Фоновые задачи' })).toBeInTheDocument();
  });

  it('keeps jobs and settings in the left title cluster while right side only has window controls', async () => {
    renderShell();

    const brand = await screen.findByText('Infinity Chat');
    const health = await screen.findByRole('button', { name: 'Требуется настройка провайдера' });
    const journal = screen.getByRole('button', { name: 'Открыть журнал' });
    const jobs = screen.getByRole('button', { name: 'Фоновые задачи' });
    const settings = screen.getByRole('button', { name: 'Открыть настройки' });
    const minimize = screen.getByRole('button', { name: 'Свернуть' });
    const maximize = screen.getByRole('button', { name: 'Развернуть' });
    const close = screen.getByRole('button', { name: 'Закрыть' });

    expect(brand.compareDocumentPosition(health)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(health.compareDocumentPosition(journal)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(journal.compareDocumentPosition(jobs)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(jobs.compareDocumentPosition(settings)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(settings.compareDocumentPosition(minimize)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(minimize.compareDocumentPosition(maximize)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(maximize.compareDocumentPosition(close)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('opens chat-scoped overlays from command palette while on a session route', async () => {
    renderRoute('/projects/project-1/sessions/session-1');

    expect(await screen.findByText('Ctrl+K')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Открыть команды' }));
    fireEvent.change(await screen.findByRole('combobox', { name: 'Команда' }), {
      target: { value: 'файлы' },
    });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Команда' }), { key: 'Enter' });

    expect(await screen.findByRole('dialog', { name: 'Файлы проекта' })).toBeInTheDocument();
    expect(window.infinity.files.listProjectFiles).toHaveBeenCalledWith({
      projectId: 'project-1',
    });
  });

  it('opens global memory drawer from command palette on a session route using route scope', async () => {
    renderRoute('/projects/project-42/sessions/session-99');

    expect(await screen.findByText('Ctrl+K')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Открыть команды' }));
    fireEvent.change(await screen.findByRole('combobox', { name: 'Команда' }), {
      target: { value: 'Открыть память' },
    });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Команда' }), { key: 'Enter' });

    expect(
      await screen.findByRole('complementary', { name: 'Память проекта' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('app-shell')).toHaveAttribute('data-memory-drawer-open', 'true');
    expect(window.infinity.memory.listProjectMemory).toHaveBeenCalledWith({
      projectId: 'project-42',
      sessionId: 'session-99',
    });
  });

  it('closes memory overlay without rendering the drawer outside a session route', async () => {
    useUiStore.getState().openOverlay('memory');

    renderRoute('/projects');

    expect(screen.queryByRole('complementary', { name: 'Память проекта' })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(useUiStore.getState().activeOverlay).toBeNull();
    });
    expect(window.infinity.memory.listProjectMemory).not.toHaveBeenCalled();
  });

  it('opens story codex drawer on a session route using route scope', async () => {
    renderRoute('/projects/project-42/sessions/session-99');

    useUiStore.getState().openOverlay('storyCodex');

    expect(
      await screen.findByRole('complementary', { name: 'Кодекс истории' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('app-shell')).toHaveAttribute('data-side-drawer-open', 'true');
    expect(window.infinity.storyCodex.listEntities).toHaveBeenCalledWith({
      projectId: 'project-42',
      kindId: 'character',
    });
  });

  it('closes story codex overlay without rendering the drawer outside a session route', async () => {
    useUiStore.getState().openOverlay('storyCodex');

    renderRoute('/projects');

    expect(screen.queryByRole('complementary', { name: 'Кодекс истории' })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(useUiStore.getState().activeOverlay).toBeNull();
    });
    expect(window.infinity.storyCodex.listEntities).not.toHaveBeenCalled();
  });

  it('narrows the shell canvas when the memory drawer is open', () => {
    const overlayHostRule =
      appShellCss.match(/\.overlayHost\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';

    expect(appShellCss).toMatch(/--memory-drawer-width:\s*clamp\(420px,\s*28vw,\s*560px\);/);
    expect(overlayHostRule).toMatch(/(?:^|\n)\s*position:\s*fixed;/);
    expect(overlayHostRule).toMatch(/(?:^|\n)\s*inset:\s*0;/);
    expect(appShellCss).toMatch(
      /\.shell\[data-memory-drawer-open='true'\]\s+\.body\s*{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+var\(--memory-drawer-width\);/s,
    );
    expect(appShellCss).toMatch(
      /\.shell\[data-memory-drawer-open='true'\]\s+\.overlayHost\s*{[^}]*position:\s*relative;/s,
    );
    expect(appShellCss).toMatch(
      /\.shell\[data-side-drawer-open='true'\]\s+\.body\s*{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+var\(--memory-drawer-width\);/s,
    );
  });

  it('shows fresh health after completing first launch with an OpenAI-compatible provider', async () => {
    let configured = false;

    vi.mocked(window.infinity.setup.getStatus).mockImplementation(async () =>
      setupStatus(configured),
    );
    vi.mocked(window.infinity.setup.complete).mockImplementation(async () => {
      configured = true;

      return setupStatus(true);
    });
    vi.mocked(window.infinity.health.get).mockImplementation(async () =>
      configured ? healthStatus({ configured: true, overall: 'ok' }) : healthStatus(),
    );

    renderRoute('/setup');

    expect(await screen.findByLabelText('Требуется настройка провайдера')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Начать настройку' }));
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    expect(
      screen.queryByRole('checkbox', {
        name: 'Я понимаю, что данные могут отправляться внешнему провайдеру',
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText('Для локальных провайдеров API key обычно не нужен.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    expect(await screen.findByRole('button', { name: 'Завершить' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Завершить' }));

    expect(await screen.findByRole('heading', { name: 'Проекты' })).toBeInTheDocument();
    expect(await screen.findByLabelText('Система активна')).toBeInTheDocument();
    await waitFor(() => {
      expect(window.infinity.health.get).toHaveBeenCalledTimes(2);
    });
  });

  it('shows external provider notice only after selecting external provider', async () => {
    vi.mocked(window.infinity.setup.getStatus).mockResolvedValue(setupStatus(false));

    renderRoute('/setup');

    fireEvent.click(await screen.findByRole('button', { name: 'Начать настройку' }));
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    expect(screen.queryByText(/^Этот провайдер внешний:/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Внешний' }));
    expect(screen.getByText(/^Этот провайдер внешний:/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('API key'), {
      target: { value: 'external-key' },
    });
    fireEvent.click(
      screen.getByRole('checkbox', {
        name: 'Я понимаю, что данные могут отправляться внешнему провайдеру',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

    expect(await screen.findByRole('button', { name: 'Завершить' })).toBeInTheDocument();
  });

  it('shows a neutral health label while backend health is loading', async () => {
    vi.mocked(window.infinity.health.get).mockReturnValueOnce(new Promise(() => undefined));

    renderShell();

    expect(await screen.findByLabelText('Проверяем состояние')).toBeInTheDocument();
    expect(screen.queryByLabelText('Система активна')).not.toBeInTheDocument();
  });

  it('shows danger health label when backend health rejects', async () => {
    vi.mocked(window.infinity.health.get).mockRejectedValueOnce(new Error('health unavailable'));

    renderShell();

    expect(await screen.findByLabelText('Health check недоступен')).toBeInTheDocument();
  });

  it('calls safe window control methods', async () => {
    renderShell();

    fireEvent.click(await screen.findByLabelText('Свернуть'));

    expect(window.infinity.windowControls.minimize).toHaveBeenCalledTimes(1);
    expect(vi.isMockFunction(window.infinity.windowControls.minimize)).toBe(true);
  });

  it('handles rejected window control promises without breaking the title bar', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(windowControls.toggleMaximize).mockRejectedValueOnce(new Error('ipc failed'));

    renderShell();

    fireEvent.click(await screen.findByLabelText('Развернуть'));
    await vi.waitFor(() => {
      expect(warnSpy).toHaveBeenCalledWith(
        'Infinity window control failed',
        expect.objectContaining({ action: 'toggleMaximize' }),
      );
    });

    expect(screen.getByText('Infinity Chat')).toBeInTheDocument();
    expect(screen.getByLabelText('Развернуть')).toBeInTheDocument();

    warnSpy.mockRestore();
  });
});
