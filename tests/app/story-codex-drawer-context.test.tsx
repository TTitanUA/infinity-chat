import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createInfinityQueryClient } from '@app/query';
import { StoryCodexDrawer } from '@features/story/StoryCodexDrawer';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';

type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];
type StoryCodexEvent = IpcResponse<'storyCodex:listEvents'>[number];
type StoryCodexRelation = IpcResponse<'storyCodex:listRelations'>[number];
type StoryCharacterAgent = IpcResponse<'storyCharacterAgents:list'>[number];

const timestamp = '2026-06-10T10:00:00.000Z';

describe('StoryCodexDrawer context clarity', () => {
  // Плашка «В контексте нарратора»/«Не входит в контекст» для ПЕРСОНАЖЕЙ снесена вместе с
  // entity-visibility (активная сущность = тавтология «в контексте», см. ТЗ снос entity-visibility):
  // active-сущности больше нет смысла помечать статус-бейджем в списке. Events/relations эту плашку
  // сохранили — их context-логика (status/reach) не тронута, только endpoint-проверка связи теперь
  // опирается на entity.status вместо entity.visibility (см. secret/archived ниже).
  it('shows no narrator-context badge for characters, but keeps it for events and relations', async () => {
    setupBridge({
      characters: [
        entity({ id: 'anna', label: 'Анна', refSlug: 'CH_ANNA_1' }),
        entity({
          id: 'attic',
          kindId: 'location',
          label: 'Чердак',
          refSlug: 'LOC_ATTIC_1',
        }),
        // Архивная, не приватная (entity-visibility снесена) — relation-endpoint-проверка теперь
        // опирается только на status.
        entity({
          id: 'secret',
          label: 'Тайна',
          refSlug: 'CH_SECRET_1',
          status: 'archived',
        }),
      ],
      events: [
        event({ id: 'event-current', summary: 'Анна нашла письмо.', sessionId: 'scene-1' }),
        event({ id: 'event-draft', summary: 'Черновая версия слуха.', status: 'draft' }),
      ],
      relations: [
        relation({
          id: 'relation-visible',
          relationType: 'доверяет',
          sourceEntityId: 'anna',
          targetEntityId: 'anna',
        }),
        relation({
          id: 'relation-location',
          relationType: 'живет в',
          sourceEntityId: 'anna',
          targetEntityId: 'attic',
        }),
        relation({
          id: 'relation-private-target',
          relationType: 'скрывает',
          sourceEntityId: 'anna',
          targetEntityId: 'secret',
        }),
      ],
    });

    renderDrawer();

    // Персонажи (active) больше не несут context-бейдж — плашки нет вовсе в строке.
    const annaRow = await findRowByText('Анна');
    expect(within(annaRow).queryByText('В контексте нарратора')).not.toBeInTheDocument();
    expect(within(annaRow).queryByText('Не входит в контекст')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'События' }));

    const currentEventRow = await findRowByText('Анна нашла письмо.');
    expect(within(currentEventRow).getByText('В контексте сцены')).toBeInTheDocument();

    const draftEventRow = getRowByText('Черновая версия слуха.');
    expect(within(draftEventRow).getByText('Черновик')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Связи' }));

    const visibleRelationRow = await findRowByText('доверяет');
    expect(within(visibleRelationRow).getByText('В контексте нарратора')).toBeInTheDocument();

    const locationRelationRow = getRowByText('живет в');
    expect(within(locationRelationRow).getByText('В контексте нарратора')).toBeInTheDocument();
    expect(within(locationRelationRow).getByText(/Чердак \(LOC_ATTIC_1\)/u)).toBeInTheDocument();

    const privateTargetRow = getRowByText('скрывает');
    expect(within(privateTargetRow).getByText('Не входит в контекст')).toBeInTheDocument();
  });
});

async function findRowByText(text: string): Promise<HTMLElement> {
  return requireRow(await screen.findByText(text));
}

function getRowByText(text: string): HTMLElement {
  return requireRow(screen.getByText(text));
}

function requireRow(element: HTMLElement): HTMLElement {
  const row = element.closest('li');

  if (row === null) {
    throw new Error(`Expected ${element.textContent ?? 'element'} to be inside a list row.`);
  }

  return row;
}

function renderDrawer(): void {
  render(
    <QueryClientProvider client={createInfinityQueryClient()}>
      <StoryCodexDrawer onClose={vi.fn()} projectId="project-1" sessionId="scene-1" />
    </QueryClientProvider>,
  );
}

function setupBridge(input: {
  readonly agents?: readonly StoryCharacterAgent[];
  readonly characters: readonly StoryCodexEntity[];
  readonly events: readonly StoryCodexEvent[];
  readonly relations: readonly StoryCodexRelation[];
}): void {
  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      storyCharacterAgents: {
        list: vi.fn(async () => input.agents ?? []),
        update: vi.fn(),
      },
      storyCodex: {
        archiveEntity: vi.fn(),
        archiveEvent: vi.fn(),
        archiveRelation: vi.fn(),
        createEntity: vi.fn(),
        createEvent: vi.fn(),
        createRelation: vi.fn(),
        listEntities: vi.fn(async (request: IpcRequest<'storyCodex:listEntities'>) => {
          if (request.kindId === undefined) {
            return input.characters;
          }

          return input.characters.filter((entity) => entity.kindId === request.kindId);
        }),
        listEvents: vi.fn(async () => input.events),
        listRelations: vi.fn(async () => input.relations),
        updateEntity: vi.fn(),
        updateEvent: vi.fn(),
        updateRelation: vi.fn(),
      },
    } satisfies Partial<ElectronBridge>,
  });
}

function entity(overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity {
  return {
    attributes: {},
    createdAt: timestamp,
    id: 'anna',
    kindId: 'character',
    label: 'Анна',
    projectId: 'project-1',
    refSlug: 'CH_ANNA_1',
    status: 'active',
    summary: 'Соседка из квартиры напротив.',
    updatedAt: timestamp,
    ...overrides,
  };
}

function event(overrides: Partial<StoryCodexEvent> = {}): StoryCodexEvent {
  return {
    attributes: {},
    createdAt: timestamp,
    entityLinks: [],
    id: 'event-1',
    projectId: 'project-1',
    sceneKey: 'Кухня',
    sessionId: null,
    sourceMessageId: null,
    status: 'canon',
    storyTime: 'утро',
    summary: 'Анна нашла письмо.',
    ...overrides,
  };
}

function relation(overrides: Partial<StoryCodexRelation> = {}): StoryCodexRelation {
  return {
    attributes: {},
    createdAt: timestamp,
    id: 'relation-1',
    projectId: 'project-1',
    relationType: 'доверяет',
    reachJson: { all: true, holders: [] },
    sourceEntityId: 'anna',
    status: 'active',
    targetEntityId: 'anna',
    updatedAt: timestamp,
    ...overrides,
  };
}
