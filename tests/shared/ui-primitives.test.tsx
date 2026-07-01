import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  Badge,
  Button,
  ComposerBase,
  Field,
  FieldError,
  FieldHelp,
  FormActions,
  IconButton,
  EmptyState,
  ListRow,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  ModalSurface,
  SegmentedControl,
  StatusChip,
  StatusDot,
  Tabs,
  TextInput,
  Toolbar,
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
    expect(
      within(footer as HTMLElement)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Назад', 'Добавить']);
    expect(screen.getByRole('button', { name: 'Назад' })).toHaveAttribute('type', 'button');
  });

  it('locks page scrolling while modal backdrops are mounted', () => {
    const previousBodyOverflow = document.body.style.overflow;
    const previousDocumentOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'scroll';
    document.documentElement.style.overflow = 'auto';

    const first = render(<ModalBackdrop>First modal</ModalBackdrop>);
    const second = render(<ModalBackdrop>Nested modal</ModalBackdrop>);

    try {
      expect(document.body.style.overflow).toBe('hidden');
      expect(document.documentElement.style.overflow).toBe('hidden');

      first.unmount();

      expect(document.body.style.overflow).toBe('hidden');
      expect(document.documentElement.style.overflow).toBe('hidden');

      second.unmount();

      expect(document.body.style.overflow).toBe('scroll');
      expect(document.documentElement.style.overflow).toBe('auto');
    } finally {
      first.unmount();
      second.unmount();
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousDocumentOverflow;
    }
  });

  it('renders Field with an accessible label and help text', () => {
    render(
      <Field label="Название" help="Понятное имя для списка">
        <TextInput />
      </Field>,
    );

    const input = screen.getByRole('textbox', { name: 'Название' });

    expect(input).toBeInTheDocument();
    expect(input).toHaveAccessibleDescription('Понятное имя для списка');
    expect(screen.getByText('Понятное имя для списка')).toBeInTheDocument();
  });

  it('renders Field help and error text in order and wires them to the control description', () => {
    render(
      <Field label="Контекстное окно" help="Только цифры" error="Введите число">
        <TextInput />
      </Field>,
    );

    const input = screen.getByRole('textbox', { name: 'Контекстное окно' });

    expect(input).toHaveAccessibleDescription('Только цифры Введите число');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Только цифры')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Введите число');
  });

  it('preserves existing field control ids and merges described-by references', () => {
    render(
      <>
        <span id="existing-note">Уже описано</span>
        <Field label="ID модели" help="Подсказка" error="Ошибка">
          <TextInput id="provider-model-id" aria-describedby="existing-note" />
        </Field>
      </>,
    );

    const input = screen.getByRole('textbox', { name: 'ID модели' });
    const describedBy = input.getAttribute('aria-describedby')?.split(' ') ?? [];

    expect(input).toHaveAttribute('id', 'provider-model-id');
    expect(describedBy).toContain('existing-note');
    expect(input).toHaveAccessibleDescription('Уже описано Подсказка Ошибка');
  });

  it('preserves existing aria-invalid when Field has no error', () => {
    render(
      <Field label="Грамматика">
        <TextInput aria-invalid="grammar" />
      </Field>,
    );

    expect(screen.getByRole('textbox', { name: 'Грамматика' })).toHaveAttribute(
      'aria-invalid',
      'grammar',
    );
  });

  it('renders standalone field help and error text accessibly', () => {
    render(
      <>
        <FieldHelp id="help-text">Подсказка</FieldHelp>
        <FieldError id="error-text">Ошибка</FieldError>
      </>,
    );

    expect(screen.getByText('Подсказка')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Ошибка');
  });

  it('renders form actions in source order and keeps default button type', () => {
    render(
      <FormActions>
        <Button>Отмена</Button>
        <Button variant="primary">Сохранить</Button>
      </FormActions>,
    );

    const actions = screen.getByRole('group');
    const buttons = within(actions).getAllByRole('button');

    expect(buttons.map((button) => button.textContent)).toEqual(['Отмена', 'Сохранить']);
    expect(buttons[0]).toHaveAttribute('type', 'button');
    expect(buttons[1]).toHaveAttribute('type', 'button');
  });

  it('renders Toolbar with accessible buttons in source order', () => {
    render(
      <Toolbar>
        <Button>Добавить</Button>
      </Toolbar>,
    );

    const toolbar = screen.getByRole('toolbar');
    const buttons = within(toolbar).getAllByRole('button');

    expect(screen.getByRole('button', { name: 'Добавить' })).toBeInTheDocument();
    expect(buttons.map((button) => button.textContent)).toEqual(['Добавить']);
    expect(buttons[0]).toHaveAttribute('type', 'button');
  });

  it('renders EmptyState title and description accessibly', () => {
    render(<EmptyState title="Нет записей" description="Добавьте первую запись" />);

    const emptyState = screen.getByRole('status', { name: 'Нет записей' });

    expect(emptyState).toHaveTextContent('Нет записей');
    expect(emptyState).toHaveAccessibleDescription('Добавьте первую запись');
  });

  it('renders ListRow title, meta, and action slot', () => {
    render(
      <ListRow
        title="LMStudio"
        meta="local · http://127.0.0.1:1234/v1"
        actions={<Button>Выбрать</Button>}
      />,
    );

    expect(screen.getByText('LMStudio')).toBeInTheDocument();
    expect(screen.getByText('local · http://127.0.0.1:1234/v1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Выбрать' })).toBeInTheDocument();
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

  it('renders Tabs with roles, aria-selected, aria-controls, and badges', () => {
    const onChange = vi.fn();

    render(
      <Tabs
        activeId="summary"
        ariaLabel="Разделы ревью"
        items={[
          { id: 'summary', label: 'Итог', badge: '1/1' },
          { id: 'memory', label: 'Память', badge: '2/5' },
        ]}
        onChange={onChange}
      />,
    );

    const tablist = screen.getByRole('tablist', { name: 'Разделы ревью' });
    const summaryTab = within(tablist).getByRole('tab', { name: /Итог/u });
    const memoryTab = within(tablist).getByRole('tab', { name: /Память/u });

    expect(summaryTab).toHaveAttribute('aria-selected', 'true');
    expect(summaryTab).toHaveAttribute('tabindex', '0');
    expect(summaryTab).toHaveAttribute('aria-controls', 'tabpanel-summary');
    expect(summaryTab).toHaveAttribute('id', 'tab-summary');
    expect(memoryTab).toHaveAttribute('aria-selected', 'false');
    expect(memoryTab).toHaveAttribute('tabindex', '-1');

    fireEvent.click(memoryTab);

    expect(onChange).toHaveBeenCalledWith('memory');
  });

  it('supports keyboard navigation across enabled tabs and skips disabled ones', () => {
    const onChange = vi.fn();

    render(
      <Tabs
        activeId="summary"
        ariaLabel="Разделы ревью"
        items={[
          { id: 'summary', label: 'Итог' },
          { id: 'canon', label: 'Канон', disabled: true },
          { id: 'memory', label: 'Память' },
          { id: 'patch-notes', label: 'Patch notes' },
        ]}
        onChange={onChange}
      />,
    );

    const summaryTab = screen.getByRole('tab', { name: 'Итог' });
    const memoryTab = screen.getByRole('tab', { name: 'Память' });
    const patchNotesTab = screen.getByRole('tab', { name: 'Patch notes' });

    summaryTab.focus();
    fireEvent.keyDown(summaryTab, { key: 'ArrowRight' });

    expect(onChange).toHaveBeenLastCalledWith('memory');
    expect(memoryTab).toHaveFocus();

    fireEvent.keyDown(memoryTab, { key: 'End' });

    expect(onChange).toHaveBeenLastCalledWith('patch-notes');
    expect(patchNotesTab).toHaveFocus();

    fireEvent.keyDown(patchNotesTab, { key: 'Home' });

    expect(onChange).toHaveBeenLastCalledWith('summary');
    expect(summaryTab).toHaveFocus();
  });
});
