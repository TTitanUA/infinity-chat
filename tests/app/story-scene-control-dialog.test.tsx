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
    present: ['anna'],
    positions: [{ entityId: 'anna', where: 'у окна', pose: 'стоит' }],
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

function characterAgent() {
  return {
    id: 'agent-anna',
    projectId: 'project-1',
    entityId: 'anna',
    refSlug: 'CH_ANNA_1',
    characterName: 'Анна',
    characterSummary: 'Спокойная.',
    enabled: true,
    displayName: 'Анна',
    initiative: 'med',
    voice: 'natural',
    goals: ['узнать правду'],
    boundaries: [],
    createdAt: timestamp,
    updatedAt: timestamp,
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

function setupBridge() {
  const applyGmStateEdit = vi.fn(async () => liveSceneState());
  const update = vi.fn(async () => characterAgent());
  const memoryUpdate = vi.fn(async () => memoryItem());
  const memoryDelete = vi.fn(async () => undefined);

  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      storyScenes: {
        getLiveSceneState: vi.fn(async () => liveSceneState()),
        applyGmStateEdit,
      },
      storyCharacterAgents: {
        list: vi.fn(async () => [characterAgent()]),
        update,
      },
      memory: {
        listProjectMemory: vi.fn(async () => [memoryItem()]),
        update: memoryUpdate,
        delete: memoryDelete,
      },
    } as unknown as ElectronBridge,
  });

  return { applyGmStateEdit, memoryDelete, memoryUpdate, update };
}

function renderDialog() {
  const queryClient = createInfinityQueryClient();

  return render(
    <QueryClientProvider client={queryClient}>
      <StorySceneControlDialog
        npcs={[{ entityId: 'anna', label: 'Анна' }]}
        onClose={() => undefined}
        projectId="project-1"
        sessionId="scene-1"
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
    expect(screen.getByText('Инициатива в диалоге')).toBeInTheDocument();
    expect(screen.getByText('Позиция и поза')).toBeInTheDocument();
    expect(screen.getByText('Состояние')).toBeInTheDocument();
    expect(screen.getByText('Цели в сцене')).toBeInTheDocument();
    expect(screen.getByText('Память сцены (восприятие)')).toBeInTheDocument();
    expect(screen.getByText('Долговременная память сессии')).toBeInTheDocument();

    expect(screen.getByRole('checkbox')).toBeChecked();
    expect(screen.getByDisplayValue('Макс прячет письмо.')).toBeInTheDocument();
    expect(screen.getByText('узнать правду')).toBeInTheDocument();
    expect(screen.getByText('Анна доверяет герою.')).toBeInTheDocument();
  });

  it('toggles scene presence through a full-list GM edit', async () => {
    const { applyGmStateEdit } = setupBridge();
    renderDialog();

    const checkbox = await screen.findByRole('checkbox');
    fireEvent.click(checkbox);

    await waitFor(() => {
      expect(applyGmStateEdit).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        present: [],
      });
    });
  });

  it('updates initiative through the character-agent config', async () => {
    const { update } = setupBridge();
    renderDialog();

    fireEvent.click(await screen.findByRole('tab', { name: 'Высокая' }));

    await waitFor(() => {
      expect(update).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'project-1',
          entityId: 'anna',
          config: expect.objectContaining({ initiative: 'high' }),
        }),
      );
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
});
