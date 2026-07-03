import { fireEvent, render, screen, within } from '@testing-library/react';
import type { FormEvent } from 'react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import {
  DeleteLocationDialog,
  StoryLocationScreenContent,
} from '@features/story/story-location-screen-ui';
import {
  createLocationForm,
  profileFieldDefinitions,
  type LocationEntity,
} from '@features/story/story-location-screen-model';

const timestamp = '2026-06-08T12:00:00.000Z';

describe('story location screen UI', () => {
  it('renders delete dialog actions and emits cancel/confirm callbacks', () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();

    render(
      <DeleteLocationDialog
        errorMessage="Локация уже используется в сцене."
        isDeleting={false}
        locationTitle="Старый дом"
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );

    expect(screen.getByRole('dialog', { name: 'Вывести локацию из игры?' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Локация уже используется в сцене.');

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
    const form = createLocationForm(
      locationEntity({
        attributes: {
          function: 'убежище',
          name: 'Дом у дороги',
          profileStatus: 'draft',
          relations_summary: 'Анна прячет здесь письма.',
          type: 'дом',
          visual: 'желтые окна',
        },
        summary: 'Дом на краю поселка.',
        visibility: 'user-visible',
      }),
    );

    render(
      <StoryLocationScreenContent
        activeProfileFieldDefinitions={[profileFieldDefinitions[1]!]}
        entity={locationEntity()}
        form={form}
        onAttributesChange={onAttributesChange}
        onFormChange={onFormChange}
        onSubmit={onSubmit}
        screenTitle="Редактор локации"
      />,
    );

    const summary = screen.getByRole('complementary', { name: 'Сводка локации' });

    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(summary).toBeInTheDocument();
    // Статусная модель сущностей снесена: строки «Статус» больше нет в сводке.
    expect(within(summary).queryByText('Черновик')).toBeNull();
    expect(within(summary).getByText('убежище')).toBeInTheDocument();
    expect(within(summary).getByText('Видно пользователю')).toBeInTheDocument();
    expect(within(summary).getByText('Анна прячет здесь письма.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Название'), {
      target: { value: 'Дом Анны' },
    });
    fireEvent.change(screen.getByLabelText('visual'), {
      target: { value: 'желтые окна; заросший сад' },
    });
    fireEvent.submit(screen.getByRole('main').querySelector('form')!);

    expect(onFormChange).toHaveBeenCalledWith({ name: 'Дом Анны' });
    expect(onAttributesChange).toHaveBeenCalledWith({ visual: 'желтые окна; заросший сад' });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('renders the candidate-card source label when the entity is not yet in the codex', () => {
    render(
      <StoryLocationScreenContent
        activeProfileFieldDefinitions={[profileFieldDefinitions[1]!]}
        entity={null}
        form={createLocationForm(locationEntity())}
        onAttributesChange={vi.fn()}
        onFormChange={vi.fn()}
        onSubmit={vi.fn()}
        screenTitle="Редактор локации"
      />,
    );

    expect(screen.getByText('кандидат карты')).toBeInTheDocument();
  });
});

function locationEntity(overrides: Partial<LocationEntity> = {}): LocationEntity {
  return {
    id: 'location-house',
    projectId: 'project-1',
    kindId: 'location',
    label: 'Старый дом',
    summary: 'Дом у дороги.',
    visibility: 'assistant-visible',
    status: 'active',
    attributes: {},
    refSlug: 'LC_DOM_1',
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}
