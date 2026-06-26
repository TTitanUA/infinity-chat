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

    expect(screen.getByRole('dialog', { name: 'Вывести связь из игры' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Связь уже архивирована.');
    expect(screen.getByText(/Связь «дружба» будет архивирована/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    fireEvent.click(screen.getByRole('button', { name: 'Вывести из игры' }));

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
          summary: 'Анна доверяет дому.',
        },
        relationType: 'живет рядом',
        reachJson: { all: true, holders: [] },
      }),
    );

    render(
      <StoryRelationScreenContent
        entityOptions={[
          { id: 'character-anna', kindId: 'character', label: 'Анна (CH_ANNA_1)' },
          { id: 'location-house', kindId: 'location', label: 'Дом (LC_DOM_1)' },
        ]}
        form={form}
        onAttributesChange={onAttributesChange}
        onFormChange={onFormChange}
        onSourcePerspectiveChange={vi.fn()}
        onSubmit={onSubmit}
        onTargetPerspectiveChange={vi.fn()}
        sourcePerspective={{ summary: '', band: null }}
        targetPerspective={{ summary: '', band: null }}
      />,
    );

    expect(screen.getByText('Участники')).toBeInTheDocument();
    expect(screen.getByText('Профиль связи')).toBeInTheDocument();
    expect(screen.getAllByText('Анна (CH_ANNA_1)').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Дом (LC_DOM_1)').length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('Тип связи'), { target: { value: 'старшие друзья' } });
    fireEvent.click(screen.getByLabelText('Приватная (секрет)'));
    fireEvent.change(screen.getByLabelText('Сводка'), {
      target: { value: 'Анна прячет письмо в доме.' },
    });
    fireEvent.submit(screen.getByLabelText('Тип связи').closest('form') as HTMLFormElement);

    expect(onFormChange).toHaveBeenCalledWith({ relationType: 'старшие друзья' });
    expect(onFormChange).toHaveBeenCalledWith({ secret: true });
    expect(onAttributesChange).toHaveBeenCalledWith({ summary: 'Анна прячет письмо в доме.' });
    // Dead authoring fields and the old strength/visibility controls are gone from the editor.
    expect(screen.queryByLabelText('Сила связи')).toBeNull();
    expect(screen.queryByLabelText('Видимость')).toBeNull();
    expect(screen.queryByLabelText('Динамика')).toBeNull();
    expect(screen.queryByLabelText('Заметки')).toBeNull();
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('renders not found summary labels for missing relation endpoints', () => {
    render(
      <StoryRelationScreenContent
        entityOptions={[{ id: 'character-anna', kindId: 'character', label: 'Анна (CH_ANNA_1)' }]}
        form={createRelationForm(relation())}
        onAttributesChange={vi.fn()}
        onFormChange={vi.fn()}
        onSourcePerspectiveChange={vi.fn()}
        onSubmit={vi.fn()}
        onTargetPerspectiveChange={vi.fn()}
        sourcePerspective={{ summary: '', band: null }}
        targetPerspective={{ summary: '', band: null }}
      />,
    );

    expect(screen.getAllByText('Анна (CH_ANNA_1)').length).toBeGreaterThan(0);
    expect(screen.getByText('Не найдено')).toBeInTheDocument();
  });

  it('edits per-side starting attitudes for each relation direction', () => {
    const onSourcePerspectiveChange = vi.fn();
    const onTargetPerspectiveChange = vi.fn();

    render(
      <StoryRelationScreenContent
        entityOptions={[
          { id: 'character-alina', kindId: 'character', label: 'Алина' },
          { id: 'character-kolya', kindId: 'character', label: 'Коля' },
        ]}
        form={createRelationForm(
          relation({
            sourceEntityId: 'character-alina',
            targetEntityId: 'character-kolya',
            relationType: 'брат/сестра',
          }),
        )}
        onAttributesChange={vi.fn()}
        onFormChange={vi.fn()}
        onSourcePerspectiveChange={onSourcePerspectiveChange}
        onSubmit={vi.fn()}
        onTargetPerspectiveChange={onTargetPerspectiveChange}
        sourcePerspective={{ summary: '', band: null }}
        targetPerspective={{ summary: 'Смотрит снизу вверх.', band: 2 }}
      />,
    );

    expect(screen.getByText('Стартовые перспективы сторон')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Как «Алина» относится к «Коля»'), {
      target: { value: 'Опекает младшего брата.' },
    });
    expect(onSourcePerspectiveChange).toHaveBeenCalledWith({ summary: 'Опекает младшего брата.' });

    fireEvent.change(screen.getByLabelText('Тепло: «Алина» → «Коля»'), {
      target: { value: '3' },
    });
    expect(onSourcePerspectiveChange).toHaveBeenCalledWith({ band: 3 });

    // The reverse direction reflects its own prefilled draft and clears warmth back to null.
    expect(screen.getByLabelText('Как «Коля» относится к «Алина»')).toHaveValue(
      'Смотрит снизу вверх.',
    );
    fireEvent.change(screen.getByLabelText('Тепло: «Коля» → «Алина»'), {
      target: { value: '' },
    });
    expect(onTargetPerspectiveChange).toHaveBeenCalledWith({ band: null });
  });

  it('shows only the character direction for a character↔location relation', () => {
    render(
      <StoryRelationScreenContent
        entityOptions={[
          { id: 'character-alina', kindId: 'character', label: 'Алина' },
          { id: 'location-house', kindId: 'location', label: 'Дом дедушки' },
        ]}
        form={createRelationForm(
          relation({
            sourceEntityId: 'character-alina',
            targetEntityId: 'location-house',
            relationType: 'живёт/быт',
          }),
        )}
        onAttributesChange={vi.fn()}
        onFormChange={vi.fn()}
        onSourcePerspectiveChange={vi.fn()}
        onSubmit={vi.fn()}
        onTargetPerspectiveChange={vi.fn()}
        sourcePerspective={{ summary: '', band: null }}
        targetPerspective={{ summary: '', band: null }}
      />,
    );

    expect(screen.getByText('Стартовые перспективы сторон')).toBeInTheDocument();
    // The character can hold an attitude toward the place...
    expect(screen.getByLabelText('Как «Алина» относится к «Дом дедушки»')).toBeInTheDocument();
    // ...but the place cannot hold one toward the character.
    expect(screen.queryByLabelText('Как «Дом дедушки» относится к «Алина»')).toBeNull();
  });

  it('hides the perspectives section entirely when neither side is a character', () => {
    render(
      <StoryRelationScreenContent
        entityOptions={[
          { id: 'location-house', kindId: 'location', label: 'Дом' },
          { id: 'location-village', kindId: 'location', label: 'Деревня' },
        ]}
        form={createRelationForm(
          relation({
            sourceEntityId: 'location-house',
            targetEntityId: 'location-village',
            relationType: 'находится в',
          }),
        )}
        onAttributesChange={vi.fn()}
        onFormChange={vi.fn()}
        onSourcePerspectiveChange={vi.fn()}
        onSubmit={vi.fn()}
        onTargetPerspectiveChange={vi.fn()}
        sourcePerspective={{ summary: '', band: null }}
        targetPerspective={{ summary: '', band: null }}
      />,
    );

    expect(screen.queryByText('Стартовые перспективы сторон')).toBeNull();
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
    reachJson: { all: true, holders: [] },
    attributes: {},
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}
