import type { FormEvent } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import {
  CharacterAgentProposalPreview,
  CharacterInlineProposal,
  CharacterProfileProposalPreview,
  CharacterSummarySidebar,
  DeleteCharacterDialog,
  StoryCharacterScreenContent,
} from '@features/story/story-character-screen-ui';
import {
  createCharacterForm,
  profileFieldDefinitions,
  type CharacterAgentProposal,
  type CharacterAgentProposalChange,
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

    expect(screen.getByRole('dialog', { name: 'Вывести персонажа из игры?' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Нельзя удалить активного персонажа.');

    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    fireEvent.click(screen.getByRole('button', { name: 'Вывести из игры' }));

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

  it('renders agent proposal preview and emits separate agent decisions', () => {
    const onAllChangesStatus = vi.fn();
    const onChangeStatus = vi.fn();

    render(
      <CharacterAgentProposalPreview
        onAllChangesStatus={onAllChangesStatus}
        onChangeStatus={onChangeStatus}
        proposal={agentProposal()}
      />,
    );

    expect(screen.getByRole('region', { name: 'Предложенные правки агента персонажа' }))
      .toBeInTheDocument();
    expect(screen.getByText('2 полей агента ожидают решения')).toBeInTheDocument();
    expect(screen.getByText('Ограничения агента')).toBeInTheDocument();
    expect(screen.getByText('Сдержанный, отвечает коротко.')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Принять поле агента Ограничения агента' }),
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Отклонить все' })[0]);

    expect(onChangeStatus).toHaveBeenCalledWith('boundariesText', true);
    expect(onAllChangesStatus).toHaveBeenCalledWith(false);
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
    // Статусная модель сущностей снесена: строки «Статус» больше нет в сводке.
    expect(screen.queryByText('Подтверждено')).toBeNull();
    expect(screen.getByText('Видно игроку')).toBeInTheDocument();
    expect(screen.getByText('Агент включен')).toBeInTheDocument();
    expect(screen.getByText('Анна (CH_ANNA_1) -> Макс (CH_MAX_1)')).toBeInTheDocument();
    expect(screen.getByText('кодекс истории')).toBeInTheDocument();
  });

  it('renders loaded character content and emits form callbacks', () => {
    const onAgentChange = vi.fn();
    const onAllProposalChanges = vi.fn();
    const onAllAgentProposalChanges = vi.fn();
    const onAttributesChange = vi.fn();
    const onFormChange = vi.fn();
    const onAgentProposalChangeStatus = vi.fn();
    const onProposalChangeStatus = vi.fn();
    const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => event.preventDefault());
    const form = createCharacterForm(
      characterEntity({
        attributes: {
          importance: 3,
          name: 'Анна старая',
          profileStatus: 'confirmed',
          role: 'соседка',
        },
        summary: 'Соседка с ключом.',
        visibility: 'user-visible',
      }),
      null,
    );

    render(
      <StoryCharacterScreenContent
        activeProfileFieldDefinitions={profileFieldDefinitions.filter(
          (field) => field.key === 'role',
        )}
        form={form}
        isCodexEntity
        onAgentChange={onAgentChange}
        onAgentProposalChangeStatus={onAgentProposalChangeStatus}
        onAllProposalChanges={onAllProposalChanges}
        onAllAgentProposalChanges={onAllAgentProposalChanges}
        onAttributesChange={onAttributesChange}
        onFormChange={onFormChange}
        onProposalChangeStatus={onProposalChangeStatus}
        onSubmit={onSubmit}
        perspectives={{ asTarget: [], asHolder: [] }}
        agentProposal={agentProposal()}
        profileProposal={profileProposal()}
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

    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Сводка персонажа' })).toBeInTheDocument();
    expect(screen.getByText('2 полей ожидают решения')).toBeInTheDocument();
    expect(screen.getByText('2 полей агента ожидают решения')).toBeInTheDocument();
    expect(screen.getByText('Агент выключен')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Имя'), { target: { value: 'Анна UI' } });
    fireEvent.change(screen.getByLabelText('role'), {
      target: { value: 'соседка; хранит ключ' },
    });
    fireEvent.click(screen.getByLabelText('Включить агента персонажа'));
    fireEvent.change(screen.getByLabelText('Отображаемое имя агента'), {
      target: { value: 'Agent Anna' },
    });
    fireEvent.click(screen.getAllByRole('button', { name: 'Принять поле Имя' })[0]);
    fireEvent.click(
      screen.getByRole('button', { name: 'Принять поле агента Ограничения агента' }),
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Отклонить все' })[0]);
    fireEvent.submit(screen.getByLabelText('Имя').closest('form') as HTMLFormElement);

    expect(onFormChange).toHaveBeenCalledWith({ name: 'Анна UI' });
    expect(onAttributesChange).toHaveBeenCalledWith({ role: 'соседка; хранит ключ' });
    expect(onAgentChange).toHaveBeenCalledWith({ enabled: true });
    expect(onAgentChange).toHaveBeenCalledWith({ displayName: 'Agent Anna' });
    expect(onProposalChangeStatus).toHaveBeenCalledWith('name-0', true);
    expect(onAgentProposalChangeStatus).toHaveBeenCalledWith('boundariesText', true);
    expect(onAllProposalChanges).toHaveBeenCalledWith(false);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('renders select profile fields as comboboxes', () => {
    const onAgentChange = vi.fn();
    const onAllProposalChanges = vi.fn();
    const onAllAgentProposalChanges = vi.fn();
    const onAttributesChange = vi.fn();
    const onFormChange = vi.fn();
    const onAgentProposalChangeStatus = vi.fn();
    const onProposalChangeStatus = vi.fn();
    const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => event.preventDefault());
    const form = createCharacterForm(
      characterEntity({
        attributes: {
          gender: 'мужской',
          name: 'Анна',
          profileStatus: 'confirmed',
        },
      }),
      null,
    );

    render(
      <StoryCharacterScreenContent
        activeProfileFieldDefinitions={[
          {
            description: 'Пол персонажа.',
            fieldType: 'select',
            includeInContext: true,
            key: 'gender',
            label: 'Пол',
            settings: { options: ['Мужчина', 'Женщина', 'Оно'] },
            valueFormat: 'enum_one',
          },
        ]}
        form={form}
        isCodexEntity
        onAgentChange={onAgentChange}
        onAgentProposalChangeStatus={onAgentProposalChangeStatus}
        onAllProposalChanges={onAllProposalChanges}
        onAllAgentProposalChanges={onAllAgentProposalChanges}
        onAttributesChange={onAttributesChange}
        onFormChange={onFormChange}
        onProposalChangeStatus={onProposalChangeStatus}
        onSubmit={onSubmit}
        perspectives={{ asTarget: [], asHolder: [] }}
        agentProposal={null}
        profileProposal={null}
        relationRows={[]}
        screenTitle="Редактор персонажа"
      />,
    );

    const genderSelect = screen.getByRole('combobox', { name: 'Пол' });

    expect(genderSelect).toHaveValue('Мужчина');
    expect(screen.queryByRole('textbox', { name: 'Пол' })).not.toBeInTheDocument();

    fireEvent.change(genderSelect, { target: { value: 'Женщина' } });

    expect(onAttributesChange).toHaveBeenCalledWith({ gender: 'Женщина' });
  });

  it('uses the supported gender enum options even when field schema still has legacy labels', () => {
    const onAgentChange = vi.fn();
    const onAllProposalChanges = vi.fn();
    const onAllAgentProposalChanges = vi.fn();
    const onAttributesChange = vi.fn();
    const onFormChange = vi.fn();
    const onAgentProposalChangeStatus = vi.fn();
    const onProposalChangeStatus = vi.fn();
    const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => event.preventDefault());
    const form = createCharacterForm(
      characterEntity({
        attributes: {
          gender: 'женский',
          name: 'Анна',
          profileStatus: 'confirmed',
        },
      }),
      null,
    );

    render(
      <StoryCharacterScreenContent
        activeProfileFieldDefinitions={[
          {
            description: 'Пол персонажа.',
            fieldType: 'select',
            includeInContext: true,
            key: 'gender',
            label: 'Пол',
            settings: { options: ['женский', 'мужской', 'не указан'] },
            valueFormat: 'enum_one',
          },
        ]}
        agentProposal={null}
        form={form}
        isCodexEntity
        onAgentChange={onAgentChange}
        onAgentProposalChangeStatus={onAgentProposalChangeStatus}
        onAllAgentProposalChanges={onAllAgentProposalChanges}
        onAllProposalChanges={onAllProposalChanges}
        onAttributesChange={onAttributesChange}
        onFormChange={onFormChange}
        onProposalChangeStatus={onProposalChangeStatus}
        onSubmit={onSubmit}
        perspectives={{ asTarget: [], asHolder: [] }}
        profileProposal={null}
        relationRows={[]}
        screenTitle="Редактор персонажа"
      />,
    );

    const genderSelect = screen.getByRole('combobox', { name: 'Пол' });

    expect(genderSelect).toHaveValue('Женщина');
    expect(screen.getByRole('option', { name: 'Женщина' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'женский' })).not.toBeInTheDocument();

    fireEvent.change(genderSelect, { target: { value: 'Мужчина' } });

    expect(onAttributesChange).toHaveBeenCalledWith({ gender: 'Мужчина' });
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

function agentProposal(): CharacterAgentProposal {
  return {
    summary: 'Настроить агента',
    changes: [
      agentProposalChange(),
      {
        field: 'goalsText',
        id: 'goalsText',
        label: 'Цели агента',
        nextValue: 'держать конфликт активным',
        previousValue: '',
      },
    ],
  };
}

function agentProposalChange(): CharacterAgentProposalChange {
  return {
    field: 'boundariesText',
    id: 'boundariesText',
    label: 'Ограничения агента',
    nextValue: 'Сдержанный, отвечает коротко.',
    previousValue: '',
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
