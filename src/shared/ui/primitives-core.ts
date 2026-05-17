import { createElement } from 'react';
import type {
  ButtonHTMLAttributes,
  HTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  TextareaHTMLAttributes,
} from 'react';
import styles from './primitives.module.css';

type Tone = 'default' | 'success' | 'warning' | 'danger' | 'info';

function cx(...classes: Array<string | undefined>): string {
  return classes.filter(Boolean).join(' ');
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

export type ComposerBaseProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  readonly leadingActions?: ReactNode;
  readonly trailingActions?: ReactNode;
};

export function ComposerBase({
  className,
  leadingActions,
  trailingActions,
  ...props
}: ComposerBaseProps): ReactNode {
  return createElement(
    'div',
    { className: styles.composerBase },
    leadingActions
      ? createElement('div', { className: styles.composerActions }, leadingActions)
      : null,
    createElement('textarea', {
      className: cx(styles.composerTextarea, className),
      rows: 3,
      ...props,
    }),
    trailingActions
      ? createElement('div', { className: styles.composerActions }, trailingActions)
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

export type Segment = {
  readonly id: string;
  readonly label: ReactNode;
  readonly disabled?: boolean;
};

export type SegmentedControlProps = {
  readonly ariaLabel: string;
  readonly className?: string;
  readonly onSelect: (id: string) => void;
  readonly selectedId: string;
  readonly segments: readonly Segment[];
};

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
          disabled: segment.disabled,
          key: segment.id,
          onClick: () => onSelect(segment.id),
          role: 'tab',
          type: 'button',
        },
        segment.label,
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
  readonly dotLabel?: string;
  readonly tone?: StatusDotTone;
};

export function StatusChip({
  children,
  className,
  dotLabel = 'Status',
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
