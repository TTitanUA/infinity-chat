import { fireEvent, render, screen, within } from '@testing-library/react';
import type { FormEvent } from 'react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { DeleteGroupDialog, StoryGroupScreenContent } from '@features/story/story-group-screen-ui';
import {
  createGroupForm,
  profileFieldDefinitions,
  type GroupEntity,
} from '@features/story/story-group-screen-model';

const timestamp = '2026-06-08T13:00:00.000Z';

describe('story group screen UI', () => {
  it('renders delete dialog actions and emits cancel/confirm callbacks', () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();

    render(
      <DeleteGroupDialog
        errorMessage="Группа уже используется в сцене."
        groupTitle="Соседи"
        isDeleting={false}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );

    expect(screen.getByRole('dialog', { name: 'Вывести группу из игры?' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Группа уже используется в сцене.');

    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    fireEvent.click(screen.getByRole('button', { name: 'Вывести из игры' }));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('renders loaded content and emits form and attribute callbacks', () => {
    const onAttributesChange = vi.fn();
    const onFormChange = vi.fn();
    const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
    });
    const form = createGroupForm(
      groupEntity({
        attributes: {
          name: 'Соседи у дороги',
          profileStatus: 'draft',
          relations_summary: 'Анна спорит с соседями.',
          role: 'давление деревни',
          type: 'community',
        },
        summary: 'Люди вокруг старого дома.',
        visibility: 'user-visible',
      }),
    );

    render(
      <StoryGroupScreenContent
        activeProfileFieldDefinitions={[profileFieldDefinitions[2]!]}
        entity={groupEntity()}
        form={form}
        onAttributesChange={onAttributesChange}
        onFormChange={onFormChange}
        onSubmit={onSubmit}
        screenTitle="Редактор группы"
      />,
    );

    const summary = screen.getByRole('complementary', { name: 'Сводка группы' });

    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(summary).toBeInTheDocument();
    // Статусная модель сущностей снесена: строки «Статус» больше нет в сводке.
    expect(within(summary).queryByText('Черновик')).toBeNull();
    expect(within(summary).getByText('community')).toBeInTheDocument();
    expect(within(summary).getByText('давление деревни')).toBeInTheDocument();
    expect(within(summary).getByText('Видно пользователю')).toBeInTheDocument();
    expect(within(summary).getByText('Анна спорит с соседями.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Название'), {
      target: { value: 'Соседи Анны' },
    });
    fireEvent.change(screen.getByLabelText('role'), {
      target: { value: 'давят на Анну' },
    });
    fireEvent.submit(screen.getByRole('main').querySelector('form')!);

    expect(onFormChange).toHaveBeenCalledWith({ name: 'Соседи Анны' });
    expect(onAttributesChange).toHaveBeenCalledWith({ role: 'давят на Анну' });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('renders the candidate-card source label when the entity is not yet in the codex', () => {
    render(
      <StoryGroupScreenContent
        activeProfileFieldDefinitions={[profileFieldDefinitions[2]!]}
        entity={null}
        form={createGroupForm(groupEntity())}
        onAttributesChange={vi.fn()}
        onFormChange={vi.fn()}
        onSubmit={vi.fn()}
        screenTitle="Редактор группы"
      />,
    );

    expect(screen.getByText('кандидат карты')).toBeInTheDocument();
  });
});

function groupEntity(overrides: Partial<GroupEntity> = {}): GroupEntity {
  return {
    id: 'group-neighbors',
    projectId: 'project-1',
    kindId: 'faction',
    label: 'Соседи',
    summary: 'Люди рядом со старым домом.',
    visibility: 'assistant-visible',
    status: 'active',
    attributes: {},
    refSlug: 'GR_NEIGHBORS_1',
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}
