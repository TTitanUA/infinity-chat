import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  Badge,
  Button,
  ComposerBase,
  IconButton,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  ModalSurface,
  SegmentedControl,
  StatusChip,
  StatusDot,
  TextInput,
} from '@shared/ui';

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
    render(
      <StatusChip dotLabel="Active status" tone="success">
        Active
      </StatusChip>,
    );

    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Active status' })).toBeInTheDocument();
  });

  it('exports and renders the remaining primitives accessibly', () => {
    render(
      <>
        <IconButton label="Close">x</IconButton>
        <ModalSurface labelledBy="modal-title">
          <h2 id="modal-title">Settings</h2>
        </ModalSurface>
        <Badge tone="info">Info</Badge>
        <StatusDot label="Online" tone="success" />
      </>,
    );

    expect(screen.getByRole('button', { name: 'Close' })).toHaveAttribute('title', 'Close');
    expect(screen.getByRole('region', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.getByText('Info')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Online' })).toHaveAttribute('title', 'Online');
  });

  it('renders the shared modal contract accessibly with ordered footer actions', () => {
    const onClose = vi.fn();

    render(
      <ModalBackdrop>
        <ModalDialog labelledBy="dialog-title">
          <ModalHeader
            titleId="dialog-title"
            title="Добавить модель"
            onClose={onClose}
            closeLabel="Закрыть"
          />
          <ModalBody>Content</ModalBody>
          <ModalFooter>
            <Button>Назад</Button>
            <Button variant="primary">Добавить</Button>
          </ModalFooter>
        </ModalDialog>
      </ModalBackdrop>,
    );

    const dialog = screen.getByRole('dialog', { name: 'Добавить модель' });
    const closeButton = screen.getByRole('button', { name: 'Закрыть' });
    const footer = dialog.querySelector('footer');

    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog.parentElement).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Content');
    expect(closeButton).toHaveAttribute('title', 'Закрыть');
    expect(footer).not.toBeNull();
    expect(within(footer as HTMLElement).getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Назад',
      'Добавить',
    ]);
    expect(screen.getByRole('button', { name: 'Назад' })).toHaveAttribute('type', 'button');
  });

  it("marks the selected segment and calls onSelect with 'chat' when the Chat tab is clicked", () => {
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

    const allTab = screen.getByRole('tab', { name: 'All' });
    const chatTab = screen.getByRole('tab', { name: 'Chat' });

    expect(allTab).toHaveAttribute('aria-selected', 'true');
    expect(allTab).toHaveAttribute('tabindex', '0');
    expect(chatTab).toHaveAttribute('aria-selected', 'false');
    expect(chatTab).toHaveAttribute('tabindex', '-1');

    fireEvent.click(chatTab);

    expect(onSelect).toHaveBeenCalledWith('chat');
  });

  it('supports tab keyboard navigation across enabled segments', () => {
    const onSelect = vi.fn();

    render(
      <SegmentedControl
        ariaLabel="Project type"
        selectedId="all"
        onSelect={onSelect}
        segments={[
          { id: 'all', label: 'All' },
          { id: 'story', label: 'Story', disabled: true },
          { id: 'chat', label: 'Chat' },
          { id: 'roleplay', label: 'Roleplay' },
        ]}
      />,
    );

    const allTab = screen.getByRole('tab', { name: 'All' });
    const chatTab = screen.getByRole('tab', { name: 'Chat' });
    const roleplayTab = screen.getByRole('tab', { name: 'Roleplay' });

    allTab.focus();
    fireEvent.keyDown(allTab, { key: 'ArrowRight' });

    expect(onSelect).toHaveBeenLastCalledWith('chat');
    expect(chatTab).toHaveFocus();

    fireEvent.keyDown(chatTab, { key: 'End' });

    expect(onSelect).toHaveBeenLastCalledWith('roleplay');
    expect(roleplayTab).toHaveFocus();

    fireEvent.keyDown(roleplayTab, { key: 'Home' });

    expect(onSelect).toHaveBeenLastCalledWith('all');
    expect(allTab).toHaveFocus();
  });
});
