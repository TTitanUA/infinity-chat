import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { StoryEntityCreateDialog } from '@features/story/story-entity-create-dialog';
import type { IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';

const timestamp = '2026-07-05T10:00:00.000Z';

function createdEntity(
  overrides: Partial<IpcResponse<'storyCodex:createEntity'>> = {},
): IpcResponse<'storyCodex:createEntity'> {
  return {
    id: 'entity-new',
    projectId: 'story-project-1',
    kindId: 'location',
    refSlug: 'LO_DOCK_1',
    label: 'Портовый док',
    summary: '',
    status: 'active',
    attributes: {},
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

describe('StoryEntityCreateDialog', () => {
  const createEntity = vi.fn(async () => createdEntity());

  beforeEach(() => {
    createEntity.mockClear();
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: { storyCodex: { createEntity } } satisfies Partial<ElectronBridge>,
    });
  });

  it('offers all eight wiki-capable kinds', () => {
    render(
      <StoryEntityCreateDialog onCancel={vi.fn()} onCreated={vi.fn()} projectId="story-project-1" />,
    );

    const labels = Array.from(
      screen.getByLabelText('Вид').querySelectorAll('option'),
      (option) => option.textContent,
    );

    expect(labels).toEqual([
      'Персонаж',
      'Локация',
      'Группа',
      'Предмет',
      'Факт канона',
      'Сюжетная линия',
      'Вид существ',
      'Магическая система',
    ]);
  });

  it('creates a non-character kind WITHOUT attributes.name and reports the created entity', async () => {
    const onCreated = vi.fn();

    render(
      <StoryEntityCreateDialog
        onCancel={vi.fn()}
        onCreated={onCreated}
        projectId="story-project-1"
      />,
    );

    fireEvent.change(screen.getByLabelText('Вид'), { target: { value: 'location' } });
    fireEvent.change(screen.getByLabelText('Название'), { target: { value: 'Портовый док' } });
    fireEvent.click(screen.getByRole('button', { name: 'Создать' }));

    await waitFor(() => expect(createEntity).toHaveBeenCalledTimes(1));
    expect(createEntity).toHaveBeenCalledWith({
      projectId: 'story-project-1',
      kindId: 'location',
      label: 'Портовый док',
      summary: '',
    });
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(createdEntity()));
  });

  it('creates a character WITH attributes.name (lead name lives there)', async () => {
    createEntity.mockResolvedValueOnce(
      createdEntity({ id: 'character-new', kindId: 'character', label: 'Гораций' }),
    );

    render(
      <StoryEntityCreateDialog onCancel={vi.fn()} onCreated={vi.fn()} projectId="story-project-1" />,
    );

    // Персонаж — вид по умолчанию, менять select не нужно.
    fireEvent.change(screen.getByLabelText('Название'), { target: { value: 'Гораций' } });
    fireEvent.click(screen.getByRole('button', { name: 'Создать' }));

    await waitFor(() => expect(createEntity).toHaveBeenCalledTimes(1));
    expect(createEntity).toHaveBeenCalledWith({
      projectId: 'story-project-1',
      kindId: 'character',
      label: 'Гораций',
      summary: '',
      attributes: { name: 'Гораций' },
    });
  });

  it('keeps the submit disabled until a name is entered', () => {
    render(
      <StoryEntityCreateDialog onCancel={vi.fn()} onCreated={vi.fn()} projectId="story-project-1" />,
    );

    expect(screen.getByRole('button', { name: 'Создать' })).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Название'), { target: { value: 'Мира' } });

    expect(screen.getByRole('button', { name: 'Создать' })).toBeEnabled();
  });
});
