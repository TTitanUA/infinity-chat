import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import {
  CharacterInlineProposal,
  CharacterProfileProposalPreview,
  CharacterSummarySidebar,
  DeleteCharacterDialog,
} from '@features/story/story-character-screen-ui';
import {
  createCharacterForm,
  type CharacterEntity,
  type CharacterProfileProposal,
  type CharacterProfileProposalChange,
} from '@features/story/story-character-screen-model';

const timestamp = '2026-06-08T11:00:00.000Z';

describe('story character screen UI', () => {
  it('renders delete dialog actions and emits cancel/confirm callbacks', () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();

    render(
      <DeleteCharacterDialog
        characterTitle="Анна"
        errorMessage="Нельзя удалить активного персонажа."
        isDeleting={false}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );

    expect(screen.getByRole('dialog', { name: 'Удалить персонажа?' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Нельзя удалить активного персонажа.');

    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    fireEvent.click(screen.getByRole('button', { name: 'Удалить' }));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('renders proposal preview and emits accept/reject decisions', () => {
    const onAllChangesStatus = vi.fn();
    const onChangeStatus = vi.fn();

    render(
      <CharacterProfileProposalPreview
        onAllChangesStatus={onAllChangesStatus}
        onChangeStatus={onChangeStatus}
        proposal={profileProposal()}
      />,
    );

    expect(screen.getByText('2 полей ожидают решения')).toBeInTheDocument();
    expect(screen.getByText('Анна старая')).toBeInTheDocument();
    expect(screen.getByText('Анна новая')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Отклонить поле Имя' }));
    fireEvent.click(screen.getByRole('button', { name: 'Принять все' }));

    expect(onChangeStatus).toHaveBeenCalledWith('name-0', false);
    expect(onAllChangesStatus).toHaveBeenCalledWith(true);
  });

  it('renders inline proposal and emits per-field decisions', () => {
    const onChangeStatus = vi.fn();

    render(<CharacterInlineProposal change={proposalChange()} onChangeStatus={onChangeStatus} />);

    expect(screen.getByText('Анна новая')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Отклонить поле Имя' }));
    fireEvent.click(screen.getByRole('button', { name: 'Принять поле Имя' }));

    expect(onChangeStatus).toHaveBeenCalledWith('name-0', false);
    expect(onChangeStatus).toHaveBeenCalledWith('name-0', true);
  });

  it('renders summary sidebar with agent and relation fallback data', () => {
    const form = createCharacterForm(
      characterEntity({
        attributes: {
          age: '28',
          importance: 4,
          name: 'Анна',
          profileStatus: 'confirmed',
          role: 'соседка',
        },
        summary: 'Соседка с ключом.',
        visibility: 'user-visible',
      }),
      null,
    );

    render(
      <CharacterSummarySidebar
        form={{
          ...form,
          agent: {
            ...form.agent,
            enabled: true,
            publicPersona: 'Вежливая, но осторожная.',
          },
        }}
        isCodexEntity
        relationRows={[
          {
            id: 'relation-1',
            label: 'Друг',
            meta: 'Анна (CH_ANNA_1) -> Макс (CH_MAX_1)',
          },
        ]}
        screenTitle="Редактор персонажа"
      />,
    );

    expect(screen.getByRole('complementary', { name: 'Сводка персонажа' })).toBeInTheDocument();
    expect(screen.getByText('Подтверждено')).toBeInTheDocument();
    expect(screen.getByText('Видно игроку')).toBeInTheDocument();
    expect(screen.getByText('Агент включен')).toBeInTheDocument();
    expect(screen.getByText('Анна (CH_ANNA_1) -> Макс (CH_MAX_1)')).toBeInTheDocument();
    expect(screen.getByText('кодекс истории')).toBeInTheDocument();
  });
});

function profileProposal(): CharacterProfileProposal {
  return {
    summary: 'Уточнить персонажа',
    changes: [
      proposalChange(),
      {
        field: 'role',
        id: 'role-1',
        label: 'role',
        nextValue: 'главная союзница',
        previousValue: 'соседка',
      },
    ],
  };
}

function proposalChange(): CharacterProfileProposalChange {
  return {
    field: 'name',
    id: 'name-0',
    label: 'Имя',
    nextValue: 'Анна новая',
    previousValue: 'Анна старая',
  };
}

function characterEntity(overrides: Partial<CharacterEntity> = {}): CharacterEntity {
  return {
    id: 'character-anna',
    projectId: 'project-1',
    kindId: 'character',
    label: 'Анна',
    summary: 'Соседка.',
    visibility: 'assistant-visible',
    attributes: {},
    refSlug: 'CH_ANNA_1',
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}
