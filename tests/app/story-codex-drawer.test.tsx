import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { StoryCodexDrawer } from '@features/story/StoryCodexDrawer';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';

const timestamp = '2026-05-25T10:00:00.000Z';

type Entity = IpcResponse<'storyCodex:listEntities'>[number];
type Event = IpcResponse<'storyCodex:listEvents'>[number];
type Relation = IpcResponse<'storyCodex:listRelations'>[number];
type CharacterAgent = IpcResponse<'storyCharacterAgents:list'>[number];

function entity(overrides: Partial<Entity> = {}): Entity {
  return {
    id: 'character-anna',
    projectId: 'story-project-1',
    kindId: 'character',
    refSlug: 'CH_ANNA_1',
    label: 'Анна',
    summary: 'Соседка из квартиры напротив.',
    visibility: 'assistant-visible',
    status: 'active',
    attributes: {},
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function event(overrides: Partial<Event> = {}): Event {
  return {
    id: 'event-1',
    projectId: 'story-project-1',
    sessionId: 'scene-1',
    sceneKey: 'kitchen',
    storyTime: 'утро',
    status: 'canon',
    summary: 'Анна поставила чай на стол.',
    sourceMessageId: null,
    attributes: {},
    entityLinks: [{ eventId: 'event-1', entityId: 'character-anna', role: 'participant' }],
    createdAt: timestamp,
    ...overrides,
  };
}

function relation(overrides: Partial<Relation> = {}): Relation {
  return {
    id: 'relation-1',
    projectId: 'story-project-1',
    sourceEntityId: 'character-anna',
    targetEntityId: 'character-player',
    relationType: 'neighbor',
    strength: 1,
    status: 'active',
    visibility: 'assistant-visible',
    attributes: {},
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function agent(overrides: Partial<CharacterAgent> = {}): CharacterAgent {
  return {
    id: 'agent-anna',
    projectId: 'story-project-1',
    entityId: 'character-anna',
    refSlug: 'CH_ANNA_1',
    characterName: 'Анна',
    characterSummary: 'Соседка из квартиры напротив.',
    enabled: true,
    displayName: 'Анна',
    publicPersona: 'Внимательная соседка.',
    goals: [],
    boundaries: [],
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function renderDrawer(): void {
  render(
    <QueryClientProvider client={createInfinityQueryClient()}>
      <StoryCodexDrawer onClose={vi.fn()} projectId="story-project-1" sessionId="scene-1" />
    </QueryClientProvider>,
  );
}

describe('StoryCodexDrawer', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        storyCharacterAgents: {
          list: vi.fn().mockResolvedValue([agent()]),
          update: vi.fn().mockResolvedValue(agent()),
        },
        storyCodex: {
          archiveEntity: vi.fn().mockResolvedValue(entity({ status: 'archived' })),
          archiveEvent: vi.fn().mockResolvedValue(event({ status: 'archived' })),
          archiveRelation: vi.fn().mockResolvedValue(relation({ status: 'archived' })),
          createEntity: vi.fn().mockResolvedValue(entity({ id: 'character-new', name: 'Мира' })),
          createEvent: vi.fn().mockResolvedValue(event({ id: 'event-new' })),
          createRelation: vi.fn().mockResolvedValue(relation({ id: 'relation-new' })),
          listEntities: vi.fn(async (input: IpcRequest<'storyCodex:listEntities'>) => {
            const entities = [
              entity(),
              entity({
                id: 'character-player',
                label: 'Игрок',
                refSlug: 'CH_PLAYER_1',
                summary: '',
              }),
            ];

            if (input.kindId === undefined) {
              return entities;
            }

            return entities.filter((entity) => entity.kindId === input.kindId);
          }),
          listEntityKinds: vi.fn().mockResolvedValue([
            { id: 'character', label: 'Character', createdAt: timestamp },
            { id: 'location', label: 'Location', createdAt: timestamp },
          ]),
          listEvents: vi.fn().mockResolvedValue([event()]),
          listRelations: vi.fn().mockResolvedValue([relation()]),
          updateEntity: vi
            .fn()
            .mockResolvedValue(entity({ summary: 'Соседка, которая замечает детали.' })),
          updateEvent: vi.fn().mockResolvedValue(event({ storyTime: 'вечер' })),
          updateRelation: vi.fn().mockResolvedValue(relation({ strength: 2 })),
        },
      } satisfies Partial<ElectronBridge>,
    });
  });

  it('renders character entries with compact agent status and edits them', async () => {
    renderDrawer();

    expect(
      await screen.findByRole('complementary', { name: 'Кодекс истории' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Анна')).toBeInTheDocument();
    expect(screen.getByText('Агент включен')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Редактировать Анна' }));
    fireEvent.change(screen.getByLabelText('Краткое описание'), {
      target: { value: 'Соседка, которая замечает детали.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(window.infinity.storyCodex.updateEntity).toHaveBeenCalledWith({
        projectId: 'story-project-1',
        id: 'character-anna',
        label: 'Анна',
        summary: 'Соседка, которая замечает детали.',
        visibility: 'assistant-visible',
      });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Архивировать Анна' }));
    await waitFor(() => {
      expect(window.infinity.storyCodex.archiveEntity).toHaveBeenCalledWith({
        projectId: 'story-project-1',
        id: 'character-anna',
      });
    });
  });

  it('creates events and relations from their tabs', async () => {
    renderDrawer();

    fireEvent.click(await screen.findByRole('tab', { name: 'События' }));
    expect(await screen.findByText('Анна поставила чай на стол.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Добавить событие' }));
    fireEvent.change(screen.getByLabelText('Краткое описание'), {
      target: { value: 'Игрок заметил письмо.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(window.infinity.storyCodex.createEvent).toHaveBeenCalledWith({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        summary: 'Игрок заметил письмо.',
        status: 'canon',
        entityLinks: [],
      });
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Связи' }));
    expect(await screen.findByText('neighbor')).toBeInTheDocument();
    expect(screen.getByText('Анна (CH_ANNA_1) -> Игрок (CH_PLAYER_1)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Добавить связь' }));
    expect(screen.getAllByRole('option', { name: 'Анна (CH_ANNA_1)' })).toHaveLength(2);
    expect(screen.getAllByRole('option', { name: 'Игрок (CH_PLAYER_1)' })).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Тип связи'), {
      target: { value: 'trust' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(window.infinity.storyCodex.createRelation).toHaveBeenCalledWith({
        projectId: 'story-project-1',
        sourceEntityId: 'character-anna',
        targetEntityId: 'character-player',
        relationType: 'trust',
        strength: 0,
        visibility: 'assistant-visible',
      });
    });
  });

  it('lists project events without narrowing to the current scene', async () => {
    renderDrawer();

    fireEvent.click(await screen.findByRole('tab', { name: 'События' }));

    await waitFor(() => {
      expect(window.infinity.storyCodex.listEvents).toHaveBeenCalledWith({
        projectId: 'story-project-1',
      });
    });
  });

  it('preserves event entity links while editing an event', async () => {
    renderDrawer();

    fireEvent.click(await screen.findByRole('tab', { name: 'События' }));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Редактировать событие Анна поставила чай на стол.',
      }),
    );
    fireEvent.change(screen.getByLabelText('Время'), {
      target: { value: 'вечер' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(window.infinity.storyCodex.updateEvent).toHaveBeenCalledWith({
        projectId: 'story-project-1',
        id: 'event-1',
        summary: 'Анна поставила чай на стол.',
        status: 'canon',
        sceneKey: 'kitchen',
        storyTime: 'вечер',
        entityLinks: [{ entityId: 'character-anna', role: 'participant' }],
      });
    });
  });

  it('shows a compact error banner when a codex mutation fails', async () => {
    vi.mocked(window.infinity.storyCodex.createEntity).mockRejectedValueOnce(
      new Error('database unavailable'),
    );

    renderDrawer();

    fireEvent.click(await screen.findByRole('button', { name: 'Добавить персонажа' }));
    fireEvent.change(screen.getByLabelText('Название'), {
      target: { value: 'Мира' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось сохранить персонажа.');
  });
});
