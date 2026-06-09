import { describe, expect, it, vi } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import { enableMissingSelectedCharacterAgents } from '@features/story/story-scene-screen-actions';

type CharacterAgent = IpcResponse<'storyCharacterAgents:list'>[number];

const timestamp = '2026-06-09T07:00:00.000Z';

describe('story scene screen actions', () => {
  it('enables only selected disabled draft character agents through an injected updater', async () => {
    const updateAgent = vi.fn(async () => characterAgent());

    await enableMissingSelectedCharacterAgents({
      agents: [
        characterAgent({
          enabled: false,
          entityId: 'hero',
          id: null,
          displayName: '',
          publicPersona: '',
        }),
        characterAgent({
          characterName: 'Мила',
          characterSummary: 'Удерживает человеческий тон.',
          displayName: 'Мила как агент',
          enabled: false,
          entityId: 'mila',
          id: null,
          publicPersona: 'Отвечает мягко.',
        }),
        characterAgent({
          enabled: false,
          entityId: 'existing-disabled',
          id: 'agent-existing',
        }),
        characterAgent({
          enabled: true,
          entityId: 'enabled',
          id: 'agent-enabled',
        }),
        characterAgent({
          enabled: false,
          entityId: 'unselected',
          id: null,
        }),
      ],
      projectId: 'project-1',
      selectedEntityIds: ['hero', 'mila', 'existing-disabled', 'enabled'],
      updateAgent,
    });

    expect(updateAgent).toHaveBeenCalledTimes(2);
    expect(updateAgent).toHaveBeenNthCalledWith(1, {
      projectId: 'project-1',
      entityId: 'hero',
      config: {
        boundaries: ['не ломать сцену'],
        displayName: 'Герой',
        enabled: true,
        goals: ['держать фокус'],
        privateNotes: '',
        publicPersona: 'Главный участник сцены.',
      },
    });
    expect(updateAgent).toHaveBeenNthCalledWith(2, {
      projectId: 'project-1',
      entityId: 'mila',
      config: {
        boundaries: ['не ломать сцену'],
        displayName: 'Мила как агент',
        enabled: true,
        goals: ['держать фокус'],
        privateNotes: '',
        publicPersona: 'Отвечает мягко.',
      },
    });
  });
});

function characterAgent(overrides: Partial<CharacterAgent> = {}): CharacterAgent {
  return {
    id: 'agent-hero',
    projectId: 'project-1',
    entityId: 'hero',
    refSlug: 'CH_HERO_1',
    characterName: 'Герой',
    characterSummary: 'Главный участник сцены.',
    enabled: true,
    displayName: 'Герой',
    publicPersona: 'Собранный и внимательный.',
    goals: ['держать фокус'],
    boundaries: ['не ломать сцену'],
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}
