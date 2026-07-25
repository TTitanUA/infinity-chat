import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createInfinityQueryClient } from '@app/query';
import { StorySceneControlDialog } from '@features/story/session/StorySceneControlDialog';
import type { ElectronBridge } from '@shared/lib/electron-api';

const timestamp = '2026-06-23T00:00:00.000Z';

function liveSceneState() {
  return {
    snapshotId: 'snapshot-1',
    location: 'Кухня',
    timeBlock: 'вечер',
    present: ['anna'],
    concealedPresent: [],
    positions: [{ entityId: 'anna', pose: 'стоит у окна' }],
    conditions: { anna: [{ tag: 'устала', since: 1 }] },
    goals: { anna: [{ id: 'goal-1', text: 'узнать правду', status: 'active', since: 1 }] },
    perceptionLog: { anna: [{ turnIndex: 1, text: 'Макс прячет письмо.', pinned: true }] },
    sceneChanges: [],
    entities: [
      { entityId: 'anna', label: 'Анна', kindId: 'character' },
      { entityId: 'max', label: 'Макс', kindId: 'character' },
      { entityId: 'forest', label: 'Лес', kindId: 'location' },
    ],
  };
}

function memoryItem() {
  return {
    id: 'mem-1',
    scopeType: 'session',
    projectId: 'project-1',
    sessionId: 'scene-1',
    type: 'session-state',
    status: 'active',
    priority: 1,
    content: 'Анна доверяет герою.',
    sourceType: 'manual',
    sourceMessageId: null,
    sourceFileId: null,
    pinned: false,
    confidence: 0.8,
    metadata: {},
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function sessionDto() {
  return { id: 'scene-1', projectId: 'project-1' } as unknown as Awaited<
    ReturnType<NonNullable<ElectronBridge['storyScenes']>['addSceneCharacter']>
  >['session'];
}

function setupBridge() {
  const applyGmStateEdit = vi.fn(async () => liveSceneState());
  const addSceneCharacter = vi.fn(async () => ({ live: liveSceneState(), session: sessionDto() }));
  const updateSceneActorTuning = vi.fn(async () => sessionDto());
  const memoryUpdate = vi.fn(async () => memoryItem());
  const memoryDelete = vi.fn(async () => undefined);

  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      storyScenes: {
        getLiveSceneState: vi.fn(async () => liveSceneState()),
        applyGmStateEdit,
        addSceneCharacter,
        updateSceneActorTuning,
      },
      memory: {
        listProjectMemory: vi.fn(async () => [memoryItem()]),
        update: memoryUpdate,
        delete: memoryDelete,
      },
    } as unknown as ElectronBridge,
  });

  return { addSceneCharacter, applyGmStateEdit, memoryDelete, memoryUpdate, updateSceneActorTuning };
}

function renderDialog(props: Partial<{ onCastChanged: (session: unknown) => void }> = {}) {
  const queryClient = createInfinityQueryClient();

  return render(
    <QueryClientProvider client={queryClient}>
      <StorySceneControlDialog
        npcs={[{ entityId: 'anna', label: 'Анна', initiative: 'med', voice: 'natural' }]}
        onClose={() => undefined}
        projectId="project-1"
        sessionId="scene-1"
        {...props}
      />
    </QueryClientProvider>,
  );
}

describe('StorySceneControlDialog', () => {
  beforeEach(() => {
    setupBridge();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders every control section once the live scene state loads', async () => {
    renderDialog();

    expect(await screen.findByText('Присутствие')).toBeInTheDocument();
    expect(screen.getByText('Инициатива и голос')).toBeInTheDocument();
    expect(screen.getByText('Поза / расположение')).toBeInTheDocument();
    expect(screen.getByText('Состояние')).toBeInTheDocument();
    expect(screen.getByText('Цели в сцене')).toBeInTheDocument();
    expect(screen.getByText('Память сцены (восприятие)')).toBeInTheDocument();
    expect(screen.getByText('Долговременная память сессии')).toBeInTheDocument();

    expect(screen.getByRole('checkbox', { name: 'В кадре (участвует в сцене)' })).toBeChecked();
    expect(
      screen.getByRole('checkbox', { name: 'Скрыт (подслушивает)' }),
    ).not.toBeChecked();
    expect(screen.getByDisplayValue('Макс прячет письмо.')).toBeInTheDocument();
    expect(screen.getByText('узнать правду')).toBeInTheDocument();
    expect(screen.getByText('Анна доверяет герою.')).toBeInTheDocument();
  });

  it('toggles scene presence through a full-list GM edit', async () => {
    const { applyGmStateEdit } = setupBridge();
    renderDialog();

    const checkbox = await screen.findByRole('checkbox', { name: 'В кадре (участвует в сцене)' });
    fireEvent.click(checkbox);

    await waitFor(() => {
      expect(applyGmStateEdit).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        present: [],
      });
    });
  });

  it('shows the concealed toggle only while present, and toggles it through a full-list GM edit', async () => {
    const { applyGmStateEdit } = setupBridge();
    renderDialog();

    const concealedCheckbox = await screen.findByRole('checkbox', {
      name: 'Скрыт (подслушивает)',
    });
    fireEvent.click(concealedCheckbox);

    await waitFor(() => {
      expect(applyGmStateEdit).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        concealedPresent: ['anna'],
      });
    });
  });

  it('applies an initiative change immediately and lifts the fresh session up', async () => {
    const { updateSceneActorTuning } = setupBridge();
    const onCastChanged = vi.fn();
    renderDialog({ onCastChanged });

    await screen.findByText('Инициатива и голос');
    fireEvent.click(screen.getByRole('tab', { name: 'Активная' }));

    await waitFor(() => {
      expect(updateSceneActorTuning).toHaveBeenCalledWith({
        entityId: 'anna',
        initiative: 'high',
        projectId: 'project-1',
        sessionId: 'scene-1',
        voice: 'natural',
      });
    });
    await waitFor(() => {
      expect(onCastChanged).toHaveBeenCalledWith(expect.objectContaining({ id: 'scene-1' }));
    });
  });

  it('applies a voice change immediately, always sending both fields', async () => {
    const { updateSceneActorTuning } = setupBridge();
    renderDialog();

    await screen.findByText('Инициатива и голос');
    fireEvent.click(screen.getByRole('tab', { name: 'Развёрнутая' }));

    await waitFor(() => {
      expect(updateSceneActorTuning).toHaveBeenCalledWith({
        entityId: 'anna',
        initiative: 'med',
        projectId: 'project-1',
        sessionId: 'scene-1',
        voice: 'verbose',
      });
    });
  });

  it('saves edited perception as an authoritative window replace', async () => {
    const { applyGmStateEdit } = setupBridge();
    renderDialog();

    const entry = await screen.findByLabelText('Запись восприятия 1');
    fireEvent.change(entry, { target: { value: 'Макс прячет нож.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить память' }));

    await waitFor(() => {
      expect(applyGmStateEdit).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        perceptionReplace: { anna: [{ turnIndex: 1, text: 'Макс прячет нож.', pinned: true }] },
      });
    });
  });

  it('pins a durable session memory item', async () => {
    const { memoryUpdate } = setupBridge();
    renderDialog();

    fireEvent.click(await screen.findByRole('button', { name: 'Закрепить' }));

    await waitFor(() => {
      expect(memoryUpdate).toHaveBeenCalledWith({ id: 'mem-1', pinned: true });
    });
  });

  it('shows scene location and world time on the «Сцена» tab', async () => {
    renderDialog();

    fireEvent.click(await screen.findByRole('tab', { name: 'Сцена' }));

    expect(await screen.findByText('Локация')).toBeInTheDocument();
    expect(screen.getByText('Мировое время')).toBeInTheDocument();
    expect(screen.getByText('Текущее: вечер')).toBeInTheDocument();
    // Состав персонажей больше НЕ на вкладке сцены.
    expect(screen.queryByText('Добавить персонажа')).not.toBeInTheDocument();
  });

  it('adds a character from the names list and lifts the fresh session up (fixes stale cast)', async () => {
    const { addSceneCharacter } = setupBridge();
    const onCastChanged = vi.fn();
    renderDialog({ onCastChanged });

    // Add control lives inside the character names list, not on the scene tab.
    const picker = await screen.findByLabelText('Персонаж для добавления');
    fireEvent.change(picker, { target: { value: 'max' } });
    fireEvent.click(screen.getByRole('button', { name: 'Добавить персонажа в сцену' }));

    await waitFor(() => {
      expect(addSceneCharacter).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        entityId: 'max',
      });
    });
    await waitFor(() => {
      expect(onCastChanged).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'scene-1' }),
      );
    });
  });
});
