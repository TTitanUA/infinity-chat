import { fireEvent, render, screen, within } from '@testing-library/react';
import type { FormEvent } from 'react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { DeleteGroupDialog, StoryGroupScreenContent } from '@features/story/story-group-screen-ui';
import {
  createGroupForm,
  profileFieldDefinitions,
  type GroupEntity,
  type GroupProfileProposal,
  type GroupProfileProposalChange,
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

  it('renders loaded content and emits form, attribute and proposal callbacks', () => {
    const onAllProposalChanges = vi.fn();
    const onAttributesChange = vi.fn();
    const onFormChange = vi.fn();
    const onProposalChangeStatus = vi.fn();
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
        onAllProposalChanges={onAllProposalChanges}
        onAttributesChange={onAttributesChange}
        onFormChange={onFormChange}
        onProposalChangeStatus={onProposalChangeStatus}
        onSubmit={onSubmit}
        profileProposal={profileProposal()}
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
    fireEvent.click(screen.getAllByRole('button', { name: 'Принять поле name' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Отклонить' }));
    fireEvent.submit(screen.getByRole('main').querySelector('form')!);

    expect(onFormChange).toHaveBeenCalledWith({ name: 'Соседи Анны' });
    expect(onAttributesChange).toHaveBeenCalledWith({ role: 'давят на Анну' });
    expect(onProposalChangeStatus).toHaveBeenCalledWith('name-0', true);
    expect(onAllProposalChanges).toHaveBeenCalledWith(false);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('renders an empty proposal state after all changes are handled', () => {
    render(
      <StoryGroupScreenContent
        activeProfileFieldDefinitions={[profileFieldDefinitions[2]!]}
        entity={null}
        form={createGroupForm(groupEntity())}
        onAllProposalChanges={vi.fn()}
        onAttributesChange={vi.fn()}
        onFormChange={vi.fn()}
        onProposalChangeStatus={vi.fn()}
        onSubmit={vi.fn()}
        profileProposal={{ changes: [], summary: 'Нет правок.' }}
        screenTitle="Редактор группы"
      />,
    );

    expect(screen.getByText('Все предложенные правки разобраны.')).toBeInTheDocument();
    expect(screen.getByText('кандидат карты')).toBeInTheDocument();
  });
});

function profileProposal(): GroupProfileProposal {
  return {
    summary: 'Уточнить группу.',
    changes: [
      proposalChange(),
      {
        field: 'role',
        id: 'role-1',
        label: 'role',
        nextValue: 'давят на Анну',
        previousValue: 'давление деревни',
      },
    ],
  };
}

function proposalChange(): GroupProfileProposalChange {
  return {
    field: 'name',
    id: 'name-0',
    label: 'Название',
    nextValue: 'Соседи Анны',
    previousValue: 'Соседи у дороги',
  };
}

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
