import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { RouterProvider, createMemoryHistory } from '@tanstack/react-router';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { InfinityQueryProvider } from '@app/query';
import type { IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';
import primitiveStyles from '@shared/ui/primitives.module.css';
import { createAppRouter } from '@app/routing/router';

const projectsScreenCss = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/projects/ProjectsScreen.module.css'),
  'utf8',
);
const primitivesCss = readFileSync(
  resolve(process.cwd(), 'packages/shared/src/ui/primitives.module.css'),
  'utf8',
);

beforeAll(() => {
  Object.defineProperty(window, 'scrollTo', {
    configurable: true,
    value: vi.fn(),
  });
});

function setupStatus(): IpcResponse<'setup:getStatus'> {
  return {
    configured: true,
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

function healthStatus(): IpcResponse<'health:get'> {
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
      configured: false,
      count: 0,
    },
    models: {
      chatConfigured: false,
      chatCount: 0,
    },
    overall: 'warning',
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

const projects = [
  {
    chatModelId: 'model-chat',
    createdAt: '2026-05-18T07:20:00.000Z',
    embeddingModelId: null,
    id: 'personal-assistant',
    language: 'ru',
    lastOpenedAt: '2026-05-18T07:22:00.000Z',
    nsfw: false,
    providerId: 'provider-local',
    status: 'active',
    tags: ['работа', 'продуктивность'],
    title: 'Личный ассистент',
    type: 'chat',
    updatedAt: '2026-05-18T07:22:00.000Z',
  },
  {
    chatModelId: null,
    createdAt: '2026-05-18T08:00:00.000Z',
    embeddingModelId: null,
    id: 'training-chat',
    language: 'ru',
    lastOpenedAt: null,
    nsfw: true,
    providerId: null,
    status: 'active',
    tags: ['черновики'],
    title: 'Тренировочный чат',
    type: 'chat',
    updatedAt: '2026-05-18T08:00:00.000Z',
  },
] satisfies IpcResponse<'projects:list'>;

const sessions = [
  {
    createdAt: '2026-05-18T07:20:00.000Z',
    id: 'default',
    lastMessageAt: null,
    projectId: 'personal-assistant',
    settings: {},
    status: 'active',
    title: 'Основная сессия',
    updatedAt: '2026-05-18T07:20:00.000Z',
  },
] satisfies IpcResponse<'sessions:list'>;

function mockInfinity(
  options: { readonly projectsList?: () => Promise<IpcResponse<'projects:list'>> } = {},
): void {
  const projectsList = options.projectsList ?? vi.fn().mockResolvedValue(projects);

  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      setup: {
        complete: vi.fn().mockResolvedValue(setupStatus()),
        getStatus: vi.fn().mockResolvedValue(setupStatus()),
      },
      health: {
        get: vi.fn().mockResolvedValue(healthStatus()),
      },
      jobs: {
        listActive: vi.fn().mockResolvedValue([]),
      },
      messages: {
        listRecent: vi.fn().mockResolvedValue([]),
      },
      chatRuntime: {
        onStreamEvent: vi.fn().mockReturnValue(vi.fn()),
        sendMessage: vi.fn(),
      },
      projects: {
        get: vi.fn().mockResolvedValue(projects[0] ?? null),
        list: projectsList,
      },
      sessions: {
        create: vi.fn(),
        get: vi.fn(),
        list: vi.fn().mockResolvedValue(sessions),
      },
      windowControls: {
        close: vi.fn().mockResolvedValue(undefined),
        getState: vi.fn().mockResolvedValue({ isMaximized: false }),
        minimize: vi.fn().mockResolvedValue(undefined),
        toggleMaximize: vi.fn().mockResolvedValue({ isMaximized: false }),
      },
    } satisfies Partial<ElectronBridge>,
  });
}

function renderProjectsRoute(): void {
  const router = createAppRouter(createMemoryHistory({ initialEntries: ['/projects'] }));

  render(
    <InfinityQueryProvider>
      <RouterProvider router={router} />
    </InfinityQueryProvider>,
  );
}

describe('ProjectsScreen', () => {
  let projectsList: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-05-18T10:30:00.000Z'));
    projectsList = vi.fn().mockResolvedValue(projects);
    mockInfinity({ projectsList });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('loads projects from the backend and renders project metadata', async () => {
    renderProjectsRoute();

    expect(await screen.findByText('Личный ассистент')).toBeInTheDocument();
    expect(projectsList).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Сегодня, 10:22')).toBeInTheDocument();
    expect(screen.getAllByText('Chat').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('ru')).toBeInTheDocument();
  });

  it('hides archived projects by default and asks the backend for active projects', async () => {
    const archivedProject = {
      ...projects[0],
      id: 'archived-assistant',
      status: 'archived',
      title: 'Архивный ассистент',
      updatedAt: '2026-05-17T07:22:00.000Z',
    } satisfies IpcResponse<'projects:list'>[number];
    const projectsWithArchived = [
      projects[0],
      archivedProject,
    ] satisfies IpcResponse<'projects:list'>;

    projectsList.mockImplementation((input?: { readonly includeArchived?: boolean }) =>
      Promise.resolve(input?.includeArchived ? projectsWithArchived : [projects[0]]),
    );

    renderProjectsRoute();

    expect(await screen.findByText('Личный ассистент')).toBeInTheDocument();
    expect(screen.queryByText('Архивный ассистент')).not.toBeInTheDocument();

    const firstCallInput = projectsList.mock.calls[0]?.[0] as
      | { readonly includeArchived?: boolean }
      | undefined;
    expect(firstCallInput?.includeArchived ?? false).toBe(false);
  });

  it('reloads projects with archived rows when the archived filter is enabled', async () => {
    const archivedProject = {
      ...projects[0],
      id: 'archived-assistant',
      status: 'archived',
      title: 'Архивный ассистент',
      updatedAt: '2026-05-17T07:22:00.000Z',
    } satisfies IpcResponse<'projects:list'>[number];
    const projectsWithArchived = [
      projects[0],
      archivedProject,
    ] satisfies IpcResponse<'projects:list'>;

    projectsList.mockImplementation((input?: { readonly includeArchived?: boolean }) =>
      Promise.resolve(input?.includeArchived ? projectsWithArchived : [projects[0]]),
    );

    renderProjectsRoute();

    expect(await screen.findByText('Личный ассистент')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Расширенные фильтры' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Показывать архивные' }));

    expect(await screen.findByText('Архивный ассистент')).toBeInTheDocument();
    expect(screen.getByText('Архив')).toBeInTheDocument();
    expect(projectsList).toHaveBeenLastCalledWith({ includeArchived: true });
  });

  it('renders new project as a visible text link', async () => {
    renderProjectsRoute();

    const newProjectLink = await screen.findByRole('link', { name: 'Новый проект' });

    expect(newProjectLink).toHaveAttribute('title', 'Новый проект');
    expect(newProjectLink).toHaveTextContent('Новый проект');
  });

  it('keeps advanced filters icon-only with a tooltip', async () => {
    renderProjectsRoute();

    const filtersButton = await screen.findByRole('button', { name: 'Расширенные фильтры' });

    expect(filtersButton).toHaveAttribute('title', 'Расширенные фильтры');
    expect(filtersButton).toHaveTextContent('');
  });

  it('uses the shared segmented control for the project type filter', async () => {
    renderProjectsRoute();

    expect(await screen.findByText('Личный ассистент')).toBeInTheDocument();

    const typeFilter = screen.getByRole('tablist', { name: 'Тип проекта' });
    const allTab = within(typeFilter).getByRole('tab', { name: 'Все', selected: true });
    const chatTab = within(typeFilter).getByRole('tab', { name: 'Chat', selected: false });

    expect(allTab).toHaveClass(primitiveStyles.segmentSelected);
    expect(chatTab).not.toHaveClass(primitiveStyles.segmentSelected);
    expect(screen.queryByRole('radiogroup', { name: 'Тип проекта' })).not.toBeInTheDocument();
  });

  it('announces advanced filter expansion state and controlled region', async () => {
    renderProjectsRoute();

    const filtersButton = await screen.findByRole('button', { name: 'Расширенные фильтры' });
    const controlsId = filtersButton.getAttribute('aria-controls');

    expect(filtersButton).toHaveAttribute('aria-expanded', 'false');
    expect(controlsId).toBe('projects-advanced-filters');
    expect(document.getElementById(controlsId ?? '')).not.toBeInTheDocument();

    fireEvent.click(filtersButton);

    expect(filtersButton).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById('projects-advanced-filters')).toBeInTheDocument();
  });

  it('searches projects by title', async () => {
    renderProjectsRoute();

    expect(await screen.findByText('Личный ассистент')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('textbox', { name: 'Поиск' }), {
      target: { value: 'тренировочный' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Расширенные фильтры' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Показывать NSFW' }));

    expect(screen.getByText('Тренировочный чат')).toBeInTheDocument();
    expect(screen.queryByText('Личный ассистент')).not.toBeInTheDocument();
  });

  it('renders NSFW as a calm badge when included', async () => {
    renderProjectsRoute();

    expect(await screen.findByText('Личный ассистент')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Расширенные фильтры' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Показывать NSFW' }));

    const projectRow = screen.getByRole('link', { name: /Тренировочный чат/ });

    expect(within(projectRow).getByText('NSFW')).toBeInTheDocument();
  });

  it('shows a filtered empty state when no loaded projects match filters', async () => {
    renderProjectsRoute();

    expect(await screen.findByText('Личный ассистент')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('textbox', { name: 'Поиск' }), {
      target: { value: 'нет такого проекта' },
    });

    expect(screen.getByText('Проекты не найдены')).toBeInTheDocument();
  });

  it('shows a user-facing error when backend loading fails', async () => {
    projectsList.mockRejectedValueOnce(new Error('backend unavailable'));

    renderProjectsRoute();

    expect(await screen.findByText('Не удалось загрузить проекты.')).toBeInTheDocument();
  });

  it('opens a project hub by clicking the row without showing an open action label', async () => {
    renderProjectsRoute();

    expect(await screen.findByRole('heading', { name: 'Проекты' })).toBeInTheDocument();
    expect(screen.queryByText('Открыть')).not.toBeInTheDocument();

    fireEvent.click(await screen.findByRole('link', { name: /Личный ассистент/ }));

    expect(await screen.findByRole('heading', { name: 'Личный ассистент' })).toBeInTheDocument();
  });

  it('renders two project row columns with the date beside the title and badges on the right', async () => {
    renderProjectsRoute();

    const projectRow = await screen.findByRole('link', { name: /Личный ассистент/ });
    const identity = within(projectRow).getByLabelText('Основное проекта: Личный ассистент');
    const metadata = within(projectRow).getByLabelText('Метаданные проекта: Личный ассистент');

    expect(within(identity).getByText('Личный ассистент')).toBeInTheDocument();
    expect(within(identity).getByLabelText('Обновлено: Сегодня, 10:22')).toHaveTextContent(
      'Сегодня, 10:22',
    );
    expect(within(metadata).getByText('работа')).toBeInTheDocument();
    expect(within(metadata).getByText('продуктивность')).toBeInTheDocument();
    expect(within(metadata).getByText('Chat')).toBeInTheDocument();
    expect(within(metadata).getByText('Готов')).toBeInTheDocument();
  });

  it('marks variable metadata text as clamped badge content', async () => {
    renderProjectsRoute();

    const projectRow = await screen.findByRole('link', { name: /Личный ассистент/ });
    const metadata = within(projectRow).getByLabelText('Метаданные проекта: Личный ассистент');

    expect(within(metadata).getByText('продуктивность')).toHaveAttribute('title', 'продуктивность');
    expect(within(metadata).getByText('ru')).toHaveAttribute('title', 'ru');
    expect(within(metadata).getByText('Готов')).toHaveAttribute('title', 'Готов');
  });

  it('keeps project metadata chips vertically centered', () => {
    expect(primitivesCss).toMatch(/\.badge,\s*\n\.statusChip\s*{[^}]*line-height:\s*1;/s);
    expect(projectsScreenCss).toMatch(
      /\.metadataBadge\s*{[^}]*display:\s*inline-flex;[^}]*align-items:\s*center;/s,
    );
  });

  it('keeps project row content inset from list borders', () => {
    expect(projectsScreenCss).toMatch(/\.projectRow\s*{[^}]*padding:\s*0 16px;/s);
    expect(projectsScreenCss).toMatch(
      /@media \(max-width:\s*760px\)\s*{[^}]*\.projectRow\s*{[^}]*padding:\s*14px 16px;/s,
    );
  });
});
