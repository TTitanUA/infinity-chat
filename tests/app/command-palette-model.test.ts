import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import { routePaths } from '@app/routing/routePaths';
import {
  buildCommandPaletteCommands,
  filterCommandPaletteCommands,
  getNextCommandIndex,
} from '@features/command-palette/command-palette-model';

type Project = IpcResponse<'projects:list'>[number];

function project(overrides: Partial<Project> = {}): Project {
  return {
    id: 'project-1',
    type: 'chat',
    title: 'Личный ассистент',
    language: 'ru',
    nsfw: false,
    tags: ['home'],
    providerId: null,
    chatModelId: null,
    embeddingModelId: null,
    createdAt: '2026-05-20T10:00:00.000Z',
    updatedAt: '2026-05-20T10:00:00.000Z',
    lastOpenedAt: '2026-05-20T10:00:00.000Z',
    ...overrides,
  };
}

describe('command palette model', () => {
  it('builds global commands and project commands', () => {
    const commands = buildCommandPaletteCommands({
      hasChatScope: true,
      projects: [project()],
    });

    expect(commands.map((command) => command.id)).toEqual([
      'route:projects',
      'route:new-project',
      'route:settings',
      'overlay:health',
      'overlay:background-jobs',
      'overlay:memory',
      'overlay:files',
      'overlay:search',
      'project:project-1',
    ]);
    expect(commands.find((command) => command.id === 'route:settings')?.action).toEqual({
      type: 'route',
      to: routePaths.settings,
    });
    expect(commands.at(-1)?.action).toEqual({ type: 'route', to: '/projects/project-1' });
  });

  it('disables chat-scoped commands outside a chat session', () => {
    const commands = buildCommandPaletteCommands({
      hasChatScope: false,
      projects: [],
    });

    expect(commands.find((command) => command.id === 'overlay:memory')).toMatchObject({
      disabled: true,
    });
    expect(commands.find((command) => command.id === 'overlay:files')).toMatchObject({
      disabled: true,
    });
    expect(commands.find((command) => command.id === 'overlay:search')).toMatchObject({
      disabled: true,
    });
  });

  it('filters by title, section and keywords case-insensitively', () => {
    const commands = buildCommandPaletteCommands({
      hasChatScope: true,
      projects: [project({ title: 'Роман про космос', tags: ['story'] })],
    });

    expect(filterCommandPaletteCommands(commands, 'КОСМОС').map((command) => command.id)).toEqual([
      'project:project-1',
    ]);
    expect(filterCommandPaletteCommands(commands, 'ctrl k').map((command) => command.id)).toEqual([
      'overlay:search',
    ]);
  });

  it('moves selection only across enabled commands', () => {
    const commands = buildCommandPaletteCommands({
      hasChatScope: false,
      projects: [],
    });

    expect(getNextCommandIndex(commands, 4, 1)).toBe(0);
    expect(getNextCommandIndex(commands, 0, 1)).toBe(1);
    expect(getNextCommandIndex(commands, 0, -1)).toBe(4);
  });
});
