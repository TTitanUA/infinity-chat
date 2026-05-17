import { RouterProvider, createMemoryHistory } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { createAppRouter } from '@app/routing/router';

beforeAll(() => {
  Object.defineProperty(window, 'scrollTo', {
    configurable: true,
    value: vi.fn(),
  });
});

function renderRoute(path: string): void {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));

  render(<RouterProvider router={router} />);
}

describe('stage 1 routing', () => {
  it.each([
    ['/', 'Проекты'],
    ['/setup', 'Первичная настройка'],
    ['/health', 'Состояние приложения'],
    ['/projects', 'Проекты'],
    ['/projects/new', 'Новый проект'],
    ['/projects/personal-assistant', 'Проект'],
    ['/projects/personal-assistant/sessions/default', 'Сессия'],
    ['/settings', 'Настройки'],
  ])('renders %s', async (path, heading) => {
    renderRoute(path);

    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
    expect(screen.getByText('Infinity Chat')).toBeInTheDocument();
  });

  it('marks the general settings tab as selected', async () => {
    renderRoute('/settings');

    expect(await screen.findByRole('heading', { name: 'Настройки' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Общие', selected: true })).toBeInTheDocument();
  });
});
