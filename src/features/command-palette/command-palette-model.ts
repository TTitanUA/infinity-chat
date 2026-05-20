import type { UiOverlay } from '@app/state';
import { projectPath, routePaths } from '@app/routing/routePaths';
import type { IpcResponse } from '@shared/ipc';

type Project = IpcResponse<'projects:list'>[number];

export type CommandPaletteAction =
  | { readonly type: 'route'; readonly to: string }
  | { readonly type: 'overlay'; readonly overlay: UiOverlay };

export type CommandPaletteCommand = {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly section: string;
  readonly keywords: readonly string[];
  readonly disabled?: boolean;
  readonly disabledReason?: string;
  readonly action: CommandPaletteAction;
};

export function buildCommandPaletteCommands({
  hasChatScope,
  projects,
}: {
  readonly hasChatScope: boolean;
  readonly projects: readonly Project[];
}): CommandPaletteCommand[] {
  const chatDisabledReason = 'Команда доступна в открытой сессии проекта.';

  return [
    command({
      id: 'route:projects',
      title: 'Открыть проекты',
      description: 'Перейти к списку проектов',
      section: 'Навигация',
      keywords: ['projects', 'проект', 'home'],
      action: { type: 'route', to: routePaths.projects },
    }),
    command({
      id: 'route:new-project',
      title: 'Создать проект',
      description: 'Открыть мастер создания Chat-проекта',
      section: 'Навигация',
      keywords: ['new', 'create', 'чат', 'проект'],
      action: { type: 'route', to: routePaths.newProject },
    }),
    command({
      id: 'overlay:settings',
      title: 'Открыть настройки',
      description: 'Общие, провайдеры, модели, память, интерфейс и эксперт',
      section: 'Окна',
      keywords: ['settings', 'preferences', 'настройки'],
      action: { type: 'overlay', overlay: 'settings' },
    }),
    command({
      id: 'overlay:health',
      title: 'Показать состояние',
      description: 'Postgres, Qdrant, file-vault, провайдеры и модели',
      section: 'Окна',
      keywords: ['health', 'status', 'состояние'],
      action: { type: 'overlay', overlay: 'health' },
    }),
    command({
      id: 'overlay:background-jobs',
      title: 'Фоновые задачи',
      description: 'Активные задачи индексации, памяти и синхронизации',
      section: 'Окна',
      keywords: ['jobs', 'background', 'фоновые'],
      action: { type: 'overlay', overlay: 'backgroundJobs' },
    }),
    chatScopedCommand({
      enabled: hasChatScope,
      disabledReason: chatDisabledReason,
      id: 'overlay:memory',
      title: 'Открыть память',
      description: 'Записи, кандидаты и события памяти текущей сессии',
      section: 'Текущая сессия',
      keywords: ['memory', 'память'],
      action: { type: 'overlay', overlay: 'memory' },
    }),
    chatScopedCommand({
      enabled: hasChatScope,
      disabledReason: chatDisabledReason,
      id: 'overlay:files',
      title: 'Открыть файлы',
      description: 'Файлы проекта и статус индексации',
      section: 'Текущая сессия',
      keywords: ['files', 'rag', 'файлы'],
      action: { type: 'overlay', overlay: 'files' },
    }),
    chatScopedCommand({
      enabled: hasChatScope,
      disabledReason: chatDisabledReason,
      id: 'overlay:search',
      title: 'Поиск по сообщениям',
      description: 'Найти сообщение в сессии или проекте',
      section: 'Текущая сессия',
      keywords: ['search', 'ctrl k', 'ctrl f', 'поиск'],
      action: { type: 'overlay', overlay: 'search' },
    }),
    ...projects.map((project) =>
      command({
        id: `project:${project.id}`,
        title: project.title,
        description: describeProject(project),
        section: 'Проекты',
        keywords: [project.type, project.language, ...project.tags],
        action: { type: 'route', to: projectPath(project.id) },
      }),
    ),
  ];
}

export function filterCommandPaletteCommands(
  commands: readonly CommandPaletteCommand[],
  query: string,
): CommandPaletteCommand[] {
  const normalizedQuery = normalize(query);

  if (normalizedQuery.length === 0) {
    return [...commands];
  }

  return commands.filter((commandItem) => {
    const haystack = normalize(
      [
        commandItem.title,
        commandItem.description,
        commandItem.section,
        ...commandItem.keywords,
      ].join(' '),
    );

    return haystack.includes(normalizedQuery);
  });
}

export function getNextCommandIndex(
  commands: readonly CommandPaletteCommand[],
  currentIndex: number,
  delta: 1 | -1,
): number {
  if (commands.length === 0) {
    return -1;
  }

  for (let offset = 1; offset <= commands.length; offset += 1) {
    const candidateIndex = (currentIndex + offset * delta + commands.length) % commands.length;

    if (!commands[candidateIndex]?.disabled) {
      return candidateIndex;
    }
  }

  return -1;
}

function command(input: CommandPaletteCommand): CommandPaletteCommand {
  return input;
}

function chatScopedCommand({
  disabledReason,
  enabled,
  ...input
}: CommandPaletteCommand & {
  readonly disabledReason: string;
  readonly enabled: boolean;
}): CommandPaletteCommand {
  if (enabled) {
    return input;
  }

  return {
    ...input,
    disabled: true,
    disabledReason,
  };
}

function describeProject(project: Project): string {
  const tags = project.tags.length === 0 ? 'без тегов' : project.tags.join(', ');

  return `${project.type} · ${project.language} · ${tags}`;
}

function normalize(value: string): string {
  return value.trim().toLocaleLowerCase('ru-RU');
}
