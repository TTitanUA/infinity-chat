import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Button, ComposerBase, SegmentedControl, StatusChip, TextInput } from '@shared/ui';

describe('Shared UI primitives', () => {
  it('renders Button as a button with default type button', () => {
    render(<Button>Save</Button>);

    const button = screen.getByRole('button', { name: 'Save' });

    expect(button).toBeInTheDocument();
    expect(button).toHaveAttribute('type', 'button');
  });

  it('renders TextInput and ComposerBase as accessible textboxes', () => {
    render(
      <>
        <TextInput aria-label="Title" />
        <ComposerBase aria-label="Message" />
      </>,
    );

    expect(screen.getByRole('textbox', { name: 'Title' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Message' })).toBeInTheDocument();
  });

  it('displays StatusChip children', () => {
    render(<StatusChip tone="success">Active</StatusChip>);

    expect(screen.getByText('Active')).toBeInTheDocument();
  });

  it("calls onSelect with 'chat' when the Chat tab is clicked", () => {
    const onSelect = vi.fn();

    render(
      <SegmentedControl
        ariaLabel="Project type"
        selectedId="all"
        onSelect={onSelect}
        segments={[
          { id: 'all', label: 'All' },
          { id: 'chat', label: 'Chat' },
        ]}
      />,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Chat' }));

    expect(onSelect).toHaveBeenCalledWith('chat');
  });
});
