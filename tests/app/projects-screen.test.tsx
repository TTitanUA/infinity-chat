import { RouterProvider, createMemoryHistory } from '@tanstack/react-router';
import { fireEvent, render, screen } from '@testing-library/react';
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
});
