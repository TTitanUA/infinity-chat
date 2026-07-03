import type { FormEvent } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createDefaultStoryParameters, type StoryParameters } from '@shared/story-settings';
import {
  StoryParametersScreenContent,
  StoryParametersScreenHeader,
  StoryParametersScreenMessage,
} from '@features/story/story-parameters-screen-ui';
import {
  createStoryParametersSummaryRows,
  filterOptionsForProject,
  genreOptions,
  paceOptions,
  toneOptions,
} from '@features/story/story-parameters-screen-model';

describe('story parameters screen UI', () => {
  it('renders header controls and emits navigation, copilot and save callbacks', () => {
    const onBack = vi.fn();
    const onDiscussWithCopilot = vi.fn();
    const onSave = vi.fn();

    const { rerender } = render(
      <StoryParametersScreenHeader
        loadStatus="loaded"
        onBack={onBack}
        onDiscussWithCopilot={onDiscussWithCopilot}
        onSave={onSave}
        projectTitle="Пансионат у моря"
        saveErrorMessage=""
        saveStatus="saved"
      />,
    );

    expect(screen.getByRole('heading', { name: 'Параметры истории' })).toBeInTheDocument();
    expect(screen.getByText('Пансионат у моря')).toBeInTheDocument();
    expect(screen.getByText('Сохранено')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Назад к пульту' }));
    fireEvent.click(screen.getByRole('button', { name: 'Обсудить с соавтором' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить параметры' }));

    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onDiscussWithCopilot).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledTimes(1);

    rerender(
      <StoryParametersScreenHeader
        loadStatus="error"
        onBack={onBack}
        onDiscussWithCopilot={onDiscussWithCopilot}
        onSave={onSave}
        projectTitle={null}
        saveErrorMessage="Не удалось сохранить параметры."
        saveStatus="error"
      />,
    );

    expect(screen.getByRole('button', { name: 'Обсудить с соавтором' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Сохранить параметры' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Не сохранено');
  });

  it('renders loaded content and emits parameter and submit callbacks', () => {
    const onCatalogToggle = vi.fn();
    const onGenreDynamicsChange = vi.fn();
    const onGenreToggle = vi.fn();
    const onParametersChange = vi.fn();
    const onPresetApply = vi.fn();
    const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
    });
    const onToneToggle = vi.fn();
    const parameters = storyParameters();

    render(
      <StoryParametersScreenContent
        activePresetId={null}
        availableGenreOptions={filterOptionsForProject(genreOptions, true)}
        availablePaceOptions={filterOptionsForProject(paceOptions, true)}
        availableToneOptions={filterOptionsForProject(toneOptions, true)}
        catalogVisible
        onCatalogToggle={onCatalogToggle}
        onGenreDynamicsChange={onGenreDynamicsChange}
        onGenreToggle={onGenreToggle}
        onParametersChange={onParametersChange}
        onPresetApply={onPresetApply}
        onSubmit={onSubmit}
        onToneToggle={onToneToggle}
        parameters={parameters}
        summaryRows={createStoryParametersSummaryRows(parameters)}
      />,
    );

    const summary = screen.getByRole('complementary', { name: 'Сводка параметров истории' });

    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(within(summary).getByText('Фэнтези, Драма')).toBeInTheDocument();
    expect(within(summary).getByText('Не перегонять историю в экшен.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Уютный слайс/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Скрыть каталог' }));
    fireEvent.click(screen.getByRole('button', { name: /Сюжет вокруг расследования/ }));
    fireEvent.click(screen.getByRole('button', { name: /Мрачный/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Быстрый/ }));
    fireEvent.change(screen.getByLabelText('Базовый режим'), {
      target: { value: 'уютная бытовая драма с тайнами' },
    });
    fireEvent.change(screen.getByLabelText('Заметки к параметрам истории'), {
      target: { value: 'Сохранять камерный масштаб.' },
    });
    fireEvent.submit(screen.getByLabelText('Заметки к параметрам истории').closest('form')!);

    expect(onPresetApply).toHaveBeenCalledWith('cozy-slice');
    expect(onCatalogToggle).toHaveBeenCalledTimes(1);
    expect(onGenreToggle).toHaveBeenCalledWith('Детектив');
    expect(onToneToggle).toHaveBeenCalledWith('Мрачный');
    expect(onParametersChange).toHaveBeenCalledWith({ pace: 'Быстрый' });
    expect(onGenreDynamicsChange).toHaveBeenCalledWith(
      'baseline',
      'уютная бытовая драма с тайнами',
    );
    expect(onParametersChange).toHaveBeenCalledWith({
      notes: 'Сохранять камерный масштаб.',
    });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('hides the catalog behind the toggle while keeping presets and summary visible', () => {
    const parameters = storyParameters();

    render(
      <StoryParametersScreenContent
        activePresetId="cozy-slice"
        availableGenreOptions={filterOptionsForProject(genreOptions, true)}
        availablePaceOptions={filterOptionsForProject(paceOptions, true)}
        availableToneOptions={filterOptionsForProject(toneOptions, true)}
        catalogVisible={false}
        onCatalogToggle={vi.fn()}
        onGenreDynamicsChange={vi.fn()}
        onGenreToggle={vi.fn()}
        onParametersChange={vi.fn()}
        onPresetApply={vi.fn()}
        onSubmit={vi.fn((event: FormEvent<HTMLFormElement>) => event.preventDefault())}
        onToneToggle={vi.fn()}
        parameters={parameters}
        summaryRows={createStoryParametersSummaryRows(parameters)}
      />,
    );

    expect(screen.getByRole('button', { name: 'Показать весь каталог' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Уютный слайс/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(
      screen.queryByRole('button', { name: /Сюжет вокруг расследования/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Базовый режим')).not.toBeInTheDocument();
    expect(
      screen.getByRole('complementary', { name: 'Сводка параметров истории' }),
    ).toBeInTheDocument();
  });

  it('renders non-loaded screen messages without window-backed dependencies', () => {
    const { rerender } = render(<StoryParametersScreenMessage loadStatus="loading" />);

    expect(screen.getByText('Загружаем параметры...')).toBeInTheDocument();

    rerender(<StoryParametersScreenMessage loadStatus="template-required" />);

    expect(screen.getByText('Сначала выберите шаблон истории.')).toBeInTheDocument();

    rerender(<StoryParametersScreenMessage loadStatus="error" />);

    expect(screen.getByText('Не удалось открыть параметры истории.')).toBeInTheDocument();
  });
});

function storyParameters(): StoryParameters {
  const defaults = createDefaultStoryParameters();

  return {
    ...defaults,
    agencyMode: 'hybrid',
    detailLevel: 'balanced',
    genreDynamics: {
      ...defaults.genreDynamics,
      baseline: 'уютная бытовая драма',
      latentLayer: 'тайна пансионата',
    },
    genres: ['Фэнтези', 'Драма'],
    notes: 'Не перегонять историю в экшен.',
    pace: 'Размеренный',
    perspective: 'third-person-limited',
    rating: 'teen',
    toneTags: ['Тёплый'],
  };
}

