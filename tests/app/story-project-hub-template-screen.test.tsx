import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { StoryTemplateSelectionScreen } from '@features/story/story-project-hub-template-screen';
import { sliceOfLifeStoryHubTemplate } from '@features/story/story-project-hub-content';

describe('story-project-hub-template-screen', () => {
  it('renders the default template copy and forwards template/settings actions', () => {
    const onProjectSettingsOpen = vi.fn();
    const onSelectTemplate = vi.fn();

    render(
      <StoryTemplateSelectionScreen
        isSelectingTemplate={false}
        onProjectSettingsOpen={onProjectSettingsOpen}
        onSelectTemplate={onSelectTemplate}
        projectTitle="Дом у станции"
        selectionError={null}
      />,
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Дом у станции' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Выбор шаблона истории' }),
    ).toBeInTheDocument();
    expect(screen.getByText(sliceOfLifeStoryHubTemplate.summary)).toBeInTheDocument();

    const templateList = screen.getByRole('list', { name: 'Шаблоны историй' });
    expect(within(templateList).getByRole('button', { name: 'Slice of life' })).toBeEnabled();

    fireEvent.click(within(templateList).getByRole('button', { name: 'Slice of life' }));
    fireEvent.click(screen.getByRole('button', { name: 'Выбрать шаблон' }));
    fireEvent.click(screen.getByRole('button', { name: 'Настройки проекта' }));

    expect(onSelectTemplate).toHaveBeenCalledTimes(2);
    expect(onProjectSettingsOpen).toHaveBeenCalledTimes(1);
  });

  it('shows selection errors and disables template actions while selecting', () => {
    render(
      <StoryTemplateSelectionScreen
        isSelectingTemplate
        onProjectSettingsOpen={() => undefined}
        onSelectTemplate={() => undefined}
        projectTitle="Дом у станции"
        selectionError="Не удалось выбрать шаблон истории."
      />,
    );

    expect(screen.getByRole('button', { name: 'Slice of life' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Выбрать шаблон' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Не удалось выбрать шаблон истории.');
  });
});
