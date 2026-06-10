import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import {
  EntityDraftDialog,
  EventDraftDialog,
  RelationDraftDialog,
} from '@features/story/story-codex-drawer-dialogs';
import type {
  StoryCodexCharacterEntity,
  StoryCodexEntityDraft,
  StoryCodexEventDraft,
  StoryCodexRelationDraft,
} from '@features/story/story-codex-drawer-model';

const timestamp = '2026-06-08T12:00:00.000Z';

describe('story codex drawer dialogs', () => {
  it('renders entity draft fields and submits non-empty drafts', () => {
    const onCancel = vi.fn();
    const onChange = vi.fn();
    const onSubmit = vi.fn((event: React.FormEvent<HTMLFormElement>) => event.preventDefault());

    const { rerender } = render(
      <EntityDraftDialog
        draft={entityDraft({ label: '' })}
        isPending={false}
        onCancel={onCancel}
        onChange={onChange}
        onSubmit={onSubmit}
      />,
    );

    expect(screen.getByRole('button', { name: 'Сохранить' })).toBeDisabled();

    rerender(
      <EntityDraftDialog
        draft={entityDraft({ label: 'Анна' })}
        isPending={false}
        onCancel={onCancel}
        onChange={onChange}
        onSubmit={onSubmit}
      />,
    );

    const visibilitySelect = screen.getByLabelText('Видимость');
    expect(
      within(visibilitySelect).getByRole('option', {
        name: 'assistant-visible - narrator sees this',
      }),
    ).toHaveValue('assistant-visible');
    expect(
      within(visibilitySelect).getByRole('option', {
        name: 'private - hidden from narrator',
      }),
    ).toHaveValue('private');

    fireEvent.change(screen.getByLabelText('Название'), { target: { value: 'Мира' } });
    fireEvent.change(screen.getByLabelText('Краткое описание'), {
      target: { value: 'Новая соседка.' },
    });
    fireEvent.change(screen.getByLabelText('Видимость'), { target: { value: 'private' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть' }));

    expect(onChange).toHaveBeenCalledWith({ label: 'Мира' });
    expect(onChange).toHaveBeenCalledWith({ summary: 'Новая соседка.' });
    expect(onChange).toHaveBeenCalledWith({ visibility: 'private' });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('renders event links and emits event draft changes', () => {
    const onChange = vi.fn();
    const onSubmit = vi.fn((event: React.FormEvent<HTMLFormElement>) => event.preventDefault());

    render(
      <EventDraftDialog
        characters={[
          character(),
          character({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        ]}
        draft={eventDraft()}
        isPending={false}
        onCancel={() => undefined}
        onChange={onChange}
        onSubmit={onSubmit}
      />,
    );

    const statusSelect = screen.getByLabelText('Статус');
    expect(
      within(statusSelect).getByRole('option', { name: 'canon - enters Story canon' }),
    ).toHaveValue('canon');
    expect(
      within(statusSelect).getByRole('option', {
        name: 'alternate - kept as non-canon branch',
      }),
    ).toHaveValue('alternate');

    fireEvent.change(screen.getByLabelText('Краткое описание'), {
      target: { value: 'Игрок заметил письмо.' },
    });
    fireEvent.change(screen.getByLabelText('Статус'), { target: { value: 'alternate' } });
    fireEvent.click(screen.getByLabelText('Связать Игрок (CH_PLAYER_1)'));
    fireEvent.change(screen.getByLabelText('Роль Анна (CH_ANNA_1)'), {
      target: { value: 'witness' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(onChange).toHaveBeenCalledWith({ summary: 'Игрок заметил письмо.' });
    expect(onChange).toHaveBeenCalledWith({ status: 'alternate' });
    expect(onChange).toHaveBeenCalledWith({
      entityLinks: [
        { entityId: 'character-anna', role: 'participant' },
        { entityId: 'player', role: 'participant' },
      ],
    });
    expect(onChange).toHaveBeenCalledWith({
      entityLinks: [{ entityId: 'character-anna', role: 'witness' }],
    });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('renders relation draft fields and emits relation draft changes', () => {
    const onChange = vi.fn();
    const onSubmit = vi.fn((event: React.FormEvent<HTMLFormElement>) => event.preventDefault());

    render(
      <RelationDraftDialog
        characters={[
          character(),
          character({ id: 'player', label: 'Игрок', refSlug: 'CH_PLAYER_1' }),
        ]}
        draft={relationDraft()}
        isPending={false}
        onCancel={() => undefined}
        onChange={onChange}
        onSubmit={onSubmit}
      />,
    );

    const visibilitySelect = screen.getByLabelText('Видимость');
    expect(
      within(visibilitySelect).getByRole('option', {
        name: 'user-visible - narrator and player see this',
      }),
    ).toHaveValue('user-visible');

    fireEvent.change(screen.getByLabelText('Источник'), { target: { value: 'player' } });
    fireEvent.change(screen.getByLabelText('Цель'), { target: { value: 'character-anna' } });
    fireEvent.change(screen.getByLabelText('Тип связи'), { target: { value: 'trust' } });
    fireEvent.change(screen.getByLabelText('Сила'), { target: { value: '7' } });
    fireEvent.change(screen.getByLabelText('Видимость'), { target: { value: 'user-visible' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(onChange).toHaveBeenCalledWith({ sourceEntityId: 'player' });
    expect(onChange).toHaveBeenCalledWith({ targetEntityId: 'character-anna' });
    expect(onChange).toHaveBeenCalledWith({ relationType: 'trust' });
    expect(onChange).toHaveBeenCalledWith({ strength: '7' });
    expect(onChange).toHaveBeenCalledWith({ visibility: 'user-visible' });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

function character(overrides: Partial<StoryCodexCharacterEntity> = {}): StoryCodexCharacterEntity {
  return {
    id: 'character-anna',
    projectId: 'project-1',
    kindId: 'character',
    label: 'Анна',
    summary: 'Соседка из квартиры напротив.',
    visibility: 'assistant-visible',
    status: 'active',
    attributes: {},
    refSlug: 'CH_ANNA_1',
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function entityDraft(overrides: Partial<StoryCodexEntityDraft> = {}): StoryCodexEntityDraft {
  return {
    id: null,
    label: 'Анна',
    summary: 'Соседка из квартиры напротив.',
    visibility: 'assistant-visible',
    ...overrides,
  };
}

function eventDraft(overrides: Partial<StoryCodexEventDraft> = {}): StoryCodexEventDraft {
  return {
    id: null,
    summary: 'Анна поставила чай.',
    sceneKey: 'kitchen',
    storyTime: 'утро',
    status: 'canon',
    entityLinks: [{ entityId: 'character-anna', role: 'participant' }],
    ...overrides,
  };
}

function relationDraft(overrides: Partial<StoryCodexRelationDraft> = {}): StoryCodexRelationDraft {
  return {
    id: null,
    relationType: 'neighbor',
    sourceEntityId: 'character-anna',
    strength: '1',
    targetEntityId: 'player',
    visibility: 'assistant-visible',
    ...overrides,
  };
}
