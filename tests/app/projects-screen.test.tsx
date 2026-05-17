import { RouterProvider, createMemoryHistory } from '@tanstack/react-router';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createAppRouter } from '@app/routing/router';

beforeAll(() => {
  Object.defineProperty(window, 'scrollTo', {
    configurable: true,
    value: vi.fn(),
  });
});

function renderProjectsRoute(): void {
  const router = createAppRouter(createMemoryHistory({ initialEntries: ['/projects'] }));

  render(<RouterProvider router={router} />);
}

describe('ProjectsScreen', () => {
  it('renders new project as an icon-only link with a tooltip', async () => {
    renderProjectsRoute();

    const newProjectLink = await screen.findByRole('link', { name: 'Новый проект' });

    expect(newProjectLink).toHaveAttribute('title', 'Новый проект');
    expect(newProjectLink).toHaveTextContent('');
  });

  it('keeps advanced filters icon-only with a tooltip', async () => {
    renderProjectsRoute();

    const filtersButton = await screen.findByRole('button', { name: 'Расширенные фильтры' });

    expect(filtersButton).toHaveAttribute('title', 'Расширенные фильтры');
    expect(filtersButton).toHaveTextContent('');
  });

  it('opens a project by clicking the row without showing an open action label', async () => {
    renderProjectsRoute();

    expect(await screen.findByRole('heading', { name: 'Проекты' })).toBeInTheDocument();
    expect(screen.queryByText('Открыть')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: /Personal Assistant/ }));

    expect(await screen.findByRole('heading', { name: 'Проект' })).toBeInTheDocument();
  });

  it('renders two project row columns with the date beside the title and badges on the right', async () => {
    renderProjectsRoute();

    const projectRow = await screen.findByRole('link', { name: /Personal Assistant/ });
    const identity = within(projectRow).getByLabelText('Основное проекта: Personal Assistant');
    const metadata = within(projectRow).getByLabelText('Метаданные проекта: Personal Assistant');

    expect(within(identity).getByText('Personal Assistant')).toBeInTheDocument();
    expect(within(identity).getByLabelText('Обновлено: Сегодня')).toHaveTextContent('Сегодня');
    expect(within(metadata).getByText('local-first')).toBeInTheDocument();
    expect(within(metadata).getByText('memory')).toBeInTheDocument();
    expect(within(metadata).getByText('Chat')).toBeInTheDocument();
    expect(within(metadata).getByText('Требуется провайдер')).toBeInTheDocument();
  });
});
