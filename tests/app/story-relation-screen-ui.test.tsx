import type { FormEvent } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import {
  DeleteRelationDialog,
  StoryRelationScreenContent,
} from '@features/story/story-relation-screen-ui';
import {
  createRelationForm,
  type StoryRelation,
} from '@features/story/story-relation-screen-model';

const timestamp = '2026-06-08T12:00:00.000Z';

describe('story relation screen UI', () => {
  it('renders delete dialog actions and emits cancel/confirm callbacks', () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();

    render(
      <DeleteRelationDialog
        errorMessage="Связь уже архивирована."
        isDeleting={false}
        onCancel={onCancel}
        onConfirm={onConfirm}
        relationTitle="дружба"
      />,
    );

    expect(screen.getByRole('dialog', { name: 'Удалить связь' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Связь уже архивирована.');
    expect(screen.getByText(/Связь «дружба» будет архивирована/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    fireEvent.click(screen.getByRole('button', { name: 'Удалить' }));

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('renders loaded relation content and emits form callbacks', () => {
    const onAttributesChange = vi.fn();
    const onFormChange = vi.fn();
    const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => event.preventDefault());
    const form = createRelationForm(
      relation({
        attributes: {
          dynamics: 'старый долг',
          evidence: 'общее письмо',
          notes: 'проверить после сцены',
          summary: 'Анна доверяет дому.',
          tension: 'скрытый конфликт',
        },
        relationType: 'живет рядом',
        strength: 12,
        visibility: 'user-visible',
      }),
    );

    render(
      <StoryRelationScreenContent
        entityOptions={[
          { id: 'character-anna', label: 'Анна (CH_ANNA_1)' },
          { id: 'location-house', label: 'Дом (LC_DOM_1)' },
        ]}
        form={form}
        onAttributesChange={onAttributesChange}
        onFormChange={onFormChange}
        onSubmit={onSubmit}
      />,
    );

    expect(screen.getByText('Участники')).toBeInTheDocument();
    expect(screen.getByText('Профиль связи')).toBeInTheDocument();
    expect(screen.getAllByText('Анна (CH_ANNA_1)').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Дом (LC_DOM_1)').length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('Тип связи'), { target: { value: 'старшие друзья' } });
    fireEvent.change(screen.getByLabelText('Сила связи'), { target: { value: '42' } });
    fireEvent.change(screen.getByLabelText('Видимость'), { target: { value: 'private' } });
    fireEvent.change(screen.getByLabelText('Сводка'), {
      target: { value: 'Анна прячет письмо в доме.' },
    });
    fireEvent.change(screen.getByLabelText('Динамика'), {
      target: { value: 'доверие растет' },
    });
    fireEvent.change(screen.getByLabelText('Напряжение'), {
      target: { value: 'ложь может всплыть' },
    });
    fireEvent.change(screen.getByLabelText('Основание'), {
      target: { value: 'письмо найдено в сцене' },
    });
    fireEvent.change(screen.getByLabelText('Заметки'), {
      target: { value: 'проверить канон' },
    });
    fireEvent.submit(screen.getByLabelText('Тип связи').closest('form') as HTMLFormElement);

    expect(onFormChange).toHaveBeenCalledWith({ relationType: 'старшие друзья' });
    expect(onFormChange).toHaveBeenCalledWith({ strength: '42' });
    expect(onFormChange).toHaveBeenCalledWith({ visibility: 'private' });
    expect(onAttributesChange).toHaveBeenCalledWith({ summary: 'Анна прячет письмо в доме.' });
    expect(onAttributesChange).toHaveBeenCalledWith({ dynamics: 'доверие растет' });
    expect(onAttributesChange).toHaveBeenCalledWith({ tension: 'ложь может всплыть' });
    expect(onAttributesChange).toHaveBeenCalledWith({ evidence: 'письмо найдено в сцене' });
    expect(onAttributesChange).toHaveBeenCalledWith({ notes: 'проверить канон' });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('renders not found summary labels for missing relation endpoints', () => {
    render(
      <StoryRelationScreenContent
        entityOptions={[{ id: 'character-anna', label: 'Анна (CH_ANNA_1)' }]}
        form={createRelationForm(relation())}
        onAttributesChange={vi.fn()}
        onFormChange={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    expect(screen.getAllByText('Анна (CH_ANNA_1)').length).toBeGreaterThan(0);
    expect(screen.getByText('Не найдено')).toBeInTheDocument();
  });
});

function relation(overrides: Partial<StoryRelation> = {}): StoryRelation {
  return {
    id: 'relation-1',
    projectId: 'project-1',
    sourceEntityId: 'character-anna',
    targetEntityId: 'location-house',
    relationType: 'живет рядом',
    summary: '',
    strength: 0,
    visibility: 'assistant-visible',
    attributes: {},
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}
