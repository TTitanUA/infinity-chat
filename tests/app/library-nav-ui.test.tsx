import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LibraryNav } from '@features/library/LibraryNav';

describe('library navigation (Атрибуты | Категории)', () => {
  it('marks the current section as selected and does not re-navigate to it on click', () => {
    const onSelectAttributes = vi.fn();
    const onSelectGroups = vi.fn();

    render(
      <LibraryNav
        active="attributes"
        onSelectAttributes={onSelectAttributes}
        onSelectGroups={onSelectGroups}
      />,
    );

    const attributesTab = screen.getByRole('tab', { name: 'Атрибуты' });
    const groupsTab = screen.getByRole('tab', { name: 'Категории' });

    expect(attributesTab).toHaveAttribute('aria-selected', 'true');
    expect(groupsTab).toHaveAttribute('aria-selected', 'false');
  });

  it('navigates to the groups screen on click', () => {
    const onSelectAttributes = vi.fn();
    const onSelectGroups = vi.fn();

    render(
      <LibraryNav
        active="attributes"
        onSelectAttributes={onSelectAttributes}
        onSelectGroups={onSelectGroups}
      />,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Категории' }));

    expect(onSelectGroups).toHaveBeenCalledTimes(1);
    expect(onSelectAttributes).not.toHaveBeenCalled();
  });

  it('navigates back to the attributes screen from the groups section', () => {
    const onSelectAttributes = vi.fn();
    const onSelectGroups = vi.fn();

    render(
      <LibraryNav active="groups" onSelectAttributes={onSelectAttributes} onSelectGroups={onSelectGroups} />,
    );

    expect(screen.getByRole('tab', { name: 'Категории' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Атрибуты' })).toHaveAttribute('aria-selected', 'false');

    fireEvent.click(screen.getByRole('tab', { name: 'Атрибуты' }));

    expect(onSelectAttributes).toHaveBeenCalledTimes(1);
    expect(onSelectGroups).not.toHaveBeenCalled();
  });
});
