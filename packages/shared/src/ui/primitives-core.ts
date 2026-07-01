import { X } from 'lucide-react';
import { Children, cloneElement, createElement, isValidElement, useEffect, useId } from 'react';
import type {
  ButtonHTMLAttributes,
  HTMLAttributes,
  KeyboardEvent,
  InputHTMLAttributes,
  ReactElement,
  ReactNode,
  TextareaHTMLAttributes,
} from 'react';
import styles from './primitives.module.css';

type Tone = 'default' | 'success' | 'warning' | 'danger' | 'info';

function cx(...classes: Array<string | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

let modalScrollLockCount = 0;
let previousBodyOverflow: string | null = null;
let previousDocumentOverflow: string | null = null;

function lockPageScroll(): () => void {
  if (typeof document === 'undefined') {
    return () => undefined;
  }

  if (modalScrollLockCount === 0) {
    previousBodyOverflow = document.body.style.overflow;
    previousDocumentOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
  }

  modalScrollLockCount += 1;

  return () => {
    modalScrollLockCount = Math.max(0, modalScrollLockCount - 1);

    if (modalScrollLockCount > 0) {
      return;
    }

    document.body.style.overflow = previousBodyOverflow ?? '';
    document.documentElement.style.overflow = previousDocumentOverflow ?? '';
    previousBodyOverflow = null;
    previousDocumentOverflow = null;
  };
}

export type ButtonVariant = 'primary' | 'secondary' | 'ghost';

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  readonly variant?: ButtonVariant;
};

export function Button({
  children,
  className,
  type = 'button',
  variant = 'secondary',
  ...props
}: ButtonProps): ReactNode {
  return createElement(
    'button',
    { className: cx(styles.button, styles[variant], className), type, ...props },
    children,
  );
}

export type IconButtonTone = 'normal' | 'danger';

export type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  readonly label: string;
  readonly tone?: IconButtonTone;
};

export function IconButton({
  children,
  className,
  label,
  title = label,
  tone = 'normal',
  type = 'button',
  ...props
}: IconButtonProps): ReactNode {
  return createElement(
    'button',
    {
      'aria-label': label,
      className: cx(
        styles.iconButton,
        tone === 'danger' ? styles.iconButtonDanger : undefined,
        className,
      ),
      title,
      type,
      ...props,
    },
    children,
  );
}

export type TextInputProps = InputHTMLAttributes<HTMLInputElement>;

export function TextInput({ className, type = 'text', ...props }: TextInputProps): ReactNode {
  return createElement('input', { className: cx(styles.textInput, className), type, ...props });
}

export type FieldHelpProps = HTMLAttributes<HTMLSpanElement>;

export function FieldHelp({ children, className, ...props }: FieldHelpProps): ReactNode {
  return createElement('span', { className: cx(styles.fieldHelp, className), ...props }, children);
}

export type FieldErrorProps = HTMLAttributes<HTMLElement>;

export function FieldError({
  children,
  className,
  role = 'alert',
  ...props
}: FieldErrorProps): ReactNode {
  return createElement(
    'strong',
    { className: cx(styles.fieldError, className), role, ...props },
    children,
  );
}

type FieldControlProps = {
  id?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean | 'false' | 'true' | 'grammar' | 'spelling';
};

export type FieldProps = HTMLAttributes<HTMLDivElement> & {
  readonly error?: ReactNode;
  readonly help?: ReactNode;
  readonly label: ReactNode;
};

function getDescribedById(
  currentDescribedBy: string | undefined,
  helpId: string | undefined,
  errorId: string | undefined,
): string | undefined {
  return [currentDescribedBy, helpId, errorId].filter(Boolean).join(' ') || undefined;
}

export function Field({
  children,
  className,
  error,
  help,
  label,
  ...props
}: FieldProps): ReactNode {
  const generatedId = useId();
  const child = Children.only(children);
  const helpId = help ? `${generatedId}-help` : undefined;
  const errorId = error ? `${generatedId}-error` : undefined;
  let control = child;
  let controlId = generatedId;

  if (isValidElement<FieldControlProps>(child)) {
    const childId = child.props.id;
    const describedBy = getDescribedById(child.props['aria-describedby'], helpId, errorId);
    const invalid = error ? true : child.props['aria-invalid'];

    controlId = childId ?? generatedId;

    control = cloneElement(child as ReactElement<FieldControlProps>, {
      ...(describedBy === undefined ? {} : { 'aria-describedby': describedBy }),
      ...(invalid === undefined ? {} : { 'aria-invalid': invalid }),
      id: controlId,
    });
  }

  return createElement(
    'div',
    { className: cx(styles.field, className), ...props },
    createElement('label', { className: styles.fieldLabel, htmlFor: controlId }, label),
    control,
    help ? createElement(FieldHelp, { id: helpId }, help) : null,
    error ? createElement(FieldError, { id: errorId }, error) : null,
  );
}

export type FormActionsProps = HTMLAttributes<HTMLDivElement>;

export function FormActions({
  children,
  className,
  role = 'group',
  ...props
}: FormActionsProps): ReactNode {
  return createElement(
    'div',
    { className: cx(styles.formActions, className), role, ...props },
    children,
  );
}

export type ToolbarProps = HTMLAttributes<HTMLDivElement>;

export function Toolbar({
  children,
  className,
  role = 'toolbar',
  ...props
}: ToolbarProps): ReactNode {
  return createElement(
    'div',
    { className: cx(styles.toolbar, className), role, ...props },
    children,
  );
}

export type EmptyStateProps = HTMLAttributes<HTMLDivElement> & {
  readonly description?: ReactNode;
  readonly title: ReactNode;
};

export function EmptyState({
  className,
  description,
  title,
  ...props
}: EmptyStateProps): ReactNode {
  const generatedId = useId();
  const titleId = `${generatedId}-title`;
  const descriptionId = description ? `${generatedId}-description` : undefined;

  return createElement(
    'div',
    {
      'aria-describedby': descriptionId,
      'aria-labelledby': titleId,
      className: cx(styles.emptyState, className),
      role: 'status',
      ...props,
    },
    createElement('p', { className: styles.emptyStateTitle, id: titleId }, title),
    description
      ? createElement(
          'p',
          { className: styles.emptyStateDescription, id: descriptionId },
          description,
        )
      : null,
  );
}

export type ListRowProps = Omit<HTMLAttributes<HTMLDivElement>, 'title'> & {
  readonly actions?: ReactNode;
  readonly badge?: ReactNode;
  readonly meta?: ReactNode;
  readonly title: ReactNode;
};

export function ListRow({
  actions,
  badge,
  className,
  meta,
  title,
  ...props
}: ListRowProps): ReactNode {
  return createElement(
    'div',
    { className: cx(styles.listRow, className), ...props },
    createElement(
      'div',
      { className: styles.listRowBody },
      createElement(
        'div',
        { className: styles.listRowTitleLine },
        createElement('span', { className: styles.listRowTitle }, title),
        badge ? createElement('span', { className: styles.listRowBadge }, badge) : null,
      ),
      meta ? createElement('div', { className: styles.listRowMeta }, meta) : null,
    ),
    actions ? createElement('div', { className: styles.listRowActions }, actions) : null,
  );
}

export type ComposerBaseProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  readonly leadingActionsClassName?: string | undefined;
  readonly leadingActions?: ReactNode;
  readonly surfaceClassName?: string | undefined;
  readonly trailingActionsClassName?: string | undefined;
  readonly trailingActions?: ReactNode;
};

export function ComposerBase({
  className,
  leadingActionsClassName,
  leadingActions,
  surfaceClassName,
  trailingActionsClassName,
  trailingActions,
  ...props
}: ComposerBaseProps): ReactNode {
  return createElement(
    'div',
    { className: cx(styles.composerBase, surfaceClassName) },
    leadingActions
      ? createElement(
          'div',
          { className: cx(styles.composerActions, leadingActionsClassName) },
          leadingActions,
        )
      : null,
    createElement('textarea', {
      className: cx(styles.composerTextarea, className),
      rows: 3,
      ...props,
    }),
    trailingActions
      ? createElement(
          'div',
          { className: cx(styles.composerActions, trailingActionsClassName) },
          trailingActions,
        )
      : null,
  );
}

export type ModalSurfaceProps = HTMLAttributes<HTMLElement> & {
  readonly labelledBy: string;
};

export function ModalSurface({
  children,
  className,
  labelledBy,
  ...props
}: ModalSurfaceProps): ReactNode {
  return createElement(
    'section',
    { 'aria-labelledby': labelledBy, className: cx(styles.modalSurface, className), ...props },
    children,
  );
}

export type ModalBackdropProps = HTMLAttributes<HTMLDivElement>;

export function ModalBackdrop({ children, className, ...props }: ModalBackdropProps): ReactNode {
  useEffect(() => lockPageScroll(), []);

  return createElement(
    'div',
    { className: cx(styles.modalBackdrop, className), ...props },
    children,
  );
}

export type ModalDialogProps = HTMLAttributes<HTMLElement> & {
  readonly labelledBy: string;
};

export function ModalDialog({
  children,
  className,
  labelledBy,
  ...props
}: ModalDialogProps): ReactNode {
  return createElement(
    'section',
    {
      'aria-labelledby': labelledBy,
      'aria-modal': true,
      className: cx(styles.modalDialog, className),
      role: 'dialog',
      ...props,
    },
    children,
  );
}

export type ModalHeaderProps = {
  readonly closeLabel: string;
  readonly onClose: () => void;
  readonly title: ReactNode;
  readonly titleId: string;
};

export function ModalHeader({ closeLabel, onClose, title, titleId }: ModalHeaderProps): ReactNode {
  return createElement(
    'header',
    { className: styles.modalHeader },
    createElement('h2', { className: styles.modalTitle, id: titleId }, title),
    createElement(
      IconButton,
      { label: closeLabel, onClick: onClose },
      createElement(X, { 'aria-hidden': true, size: 17 }),
    ),
  );
}

export type ModalBodyProps = HTMLAttributes<HTMLDivElement>;

export function ModalBody({ children, className, ...props }: ModalBodyProps): ReactNode {
  return createElement('div', { className: cx(styles.modalBody, className), ...props }, children);
}

export type ModalFooterProps = HTMLAttributes<HTMLDivElement>;

export function ModalFooter({ children, className, ...props }: ModalFooterProps): ReactNode {
  return createElement(
    'footer',
    { className: cx(styles.modalFooter, className), ...props },
    children,
  );
}

export type Segment = {
  readonly id: string;
  readonly label: ReactNode;
  readonly disabled?: boolean;
  readonly title?: string;
};

export type SegmentedControlProps = {
  readonly ariaLabel: string;
  readonly className?: string;
  readonly onSelect: (id: string) => void;
  readonly selectedId: string;
  readonly segments: readonly Segment[];
};

// Shared roving-tablist internals. Both SegmentedControl (toggle) and Tabs
// (panel-nav-with-badges) render role="tablist" with role="tab" buttons and need identical
// arrow/Home/End roving over the *enabled* items, so the keyboard nav lives here once.
// Every roving button carries a `data-tablist-id` attribute so focus can be moved by id.

type RovingItem = {
  readonly id: string;
  readonly disabled?: boolean;
};

/**
 * Given a keydown key and the currently focused item id, return the id of the enabled item
 * the roving focus should move to, or undefined when the key is not a navigation key (or there
 * is nothing to move to). Disabled items are skipped; wrapping is circular.
 */
function resolveRovingTarget(
  key: string,
  currentId: string,
  items: readonly RovingItem[],
): string | undefined {
  const enabledItems = items.filter((item) => !item.disabled);
  const currentIndex = enabledItems.findIndex((item) => item.id === currentId);

  if (enabledItems.length === 0 || currentIndex === -1) {
    return undefined;
  }

  if (key === 'Home') {
    return enabledItems[0]?.id;
  }

  if (key === 'End') {
    return enabledItems.at(-1)?.id;
  }

  if (key === 'ArrowRight' || key === 'ArrowDown') {
    return enabledItems[(currentIndex + 1) % enabledItems.length]?.id;
  }

  if (key === 'ArrowLeft' || key === 'ArrowUp') {
    return enabledItems[(currentIndex - 1 + enabledItems.length) % enabledItems.length]?.id;
  }

  return undefined;
}

/** Move DOM focus to the role="tab" button with the given `data-tablist-id` within the tablist. */
function focusTablistItem(event: KeyboardEvent<HTMLButtonElement>, id: string): void {
  const tablist = event.currentTarget.closest('[role="tablist"]');
  const buttons = Array.from(tablist?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? []);
  const nextButton = buttons.find((button) => button.dataset.tablistId === id);

  nextButton?.focus();
}

export function SegmentedControl({
  ariaLabel,
  className,
  onSelect,
  selectedId,
  segments,
}: SegmentedControlProps): ReactNode {
  return createElement(
    'div',
    { 'aria-label': ariaLabel, className: cx(styles.segmentedControl, className), role: 'tablist' },
    segments.map((segment) => {
      const isSelected = segment.id === selectedId;

      return createElement(
        'button',
        {
          'aria-selected': isSelected,
          className: cx(styles.segment, isSelected ? styles.segmentSelected : undefined),
          'data-tablist-id': segment.id,
          disabled: segment.disabled,
          key: segment.id,
          onClick: () => onSelect(segment.id),
          onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
            const nextId = resolveRovingTarget(event.key, segment.id, segments);

            if (nextId === undefined) {
              return;
            }

            event.preventDefault();
            onSelect(nextId);
            focusTablistItem(event, nextId);
          },
          role: 'tab',
          tabIndex: isSelected ? 0 : -1,
          title: segment.title,
          type: 'button',
        },
        segment.label,
      );
    }),
  );
}

export type TabItem = {
  readonly id: string;
  readonly label: ReactNode;
  readonly badge?: ReactNode;
  readonly disabled?: boolean;
};

export type TabsProps = {
  readonly activeId: string;
  readonly ariaLabel: string;
  readonly className?: string;
  readonly getPanelId?: (id: string) => string;
  readonly items: readonly TabItem[];
  readonly onChange: (id: string) => void;
};

function defaultTabPanelId(id: string): string {
  return `tabpanel-${id}`;
}

export function tabPanelId(id: string, getPanelId: (id: string) => string = defaultTabPanelId): string {
  return getPanelId(id);
}

/**
 * Accessible tab bar primitive: role="tablist"/"tab", aria-selected, aria-controls,
 * roving tabIndex with arrow/Home/End keyboard navigation. Controlled component —
 * the caller owns activeId and decides what to render for the active tab.
 */
export function Tabs({
  activeId,
  ariaLabel,
  className,
  getPanelId = defaultTabPanelId,
  items,
  onChange,
}: TabsProps): ReactNode {
  return createElement(
    'div',
    { 'aria-label': ariaLabel, className: cx(styles.tabs, className), role: 'tablist' },
    items.map((item) => {
      const isSelected = item.id === activeId;

      return createElement(
        'button',
        {
          'aria-controls': getPanelId(item.id),
          'aria-selected': isSelected,
          className: cx(styles.tab, isSelected ? styles.tabSelected : undefined),
          'data-tablist-id': item.id,
          disabled: item.disabled,
          id: `tab-${item.id}`,
          key: item.id,
          onClick: () => onChange(item.id),
          onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
            const nextId = resolveRovingTarget(event.key, item.id, items);

            if (nextId === undefined) {
              return;
            }

            event.preventDefault();
            onChange(nextId);
            focusTablistItem(event, nextId);
          },
          role: 'tab',
          tabIndex: isSelected ? 0 : -1,
          type: 'button',
        },
        createElement('span', { className: styles.tabLabel }, item.label),
        item.badge === undefined
          ? null
          : createElement('span', { className: styles.tabBadge }, item.badge),
      );
    }),
  );
}

export type BadgeTone = Tone;

export type BadgeProps = HTMLAttributes<HTMLSpanElement> & {
  readonly tone?: BadgeTone;
};

const toneClasses: Record<Tone, string> = {
  danger: styles.toneDanger,
  default: styles.toneDefault,
  info: styles.toneInfo,
  success: styles.toneSuccess,
  warning: styles.toneWarning,
};

export function Badge({ children, className, tone = 'default', ...props }: BadgeProps): ReactNode {
  return createElement(
    'span',
    { className: cx(styles.badge, toneClasses[tone], className), ...props },
    children,
  );
}

export type StatusDotTone = Exclude<Tone, 'default'>;

export type StatusDotProps = HTMLAttributes<HTMLSpanElement> & {
  readonly label: string;
  readonly tone?: StatusDotTone;
};

export function StatusDot({
  className,
  label,
  title = label,
  tone = 'success',
  ...props
}: StatusDotProps): ReactNode {
  return createElement('span', {
    'aria-label': label,
    className: cx(styles.statusDot, toneClasses[tone], className),
    role: 'status',
    title,
    ...props,
  });
}

export type StatusChipProps = HTMLAttributes<HTMLSpanElement> & {
  readonly dotLabel: string;
  readonly tone?: StatusDotTone;
};

export function StatusChip({
  children,
  className,
  dotLabel,
  tone = 'success',
  ...props
}: StatusChipProps): ReactNode {
  return createElement(
    'span',
    { className: cx(styles.statusChip, toneClasses[tone], className), ...props },
    createElement(StatusDot, { label: dotLabel, tone }),
    children,
  );
}
