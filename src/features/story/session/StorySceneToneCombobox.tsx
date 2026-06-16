import { X } from 'lucide-react';
import { useId, useMemo, useState, type JSX, type KeyboardEvent } from 'react';
import styles from '../StorySessionScreen.module.css';

const MAX_TONE_TAGS = 12;
const MAX_TONE_TAG_LENGTH = 60;

export function StorySceneToneCombobox({
  ariaLabel,
  disabled = false,
  inputId,
  onChange,
  options,
  value,
}: {
  readonly ariaLabel: string;
  readonly disabled?: boolean;
  readonly inputId?: string;
  readonly onChange: (next: readonly string[]) => void;
  readonly options: readonly string[];
  readonly value: readonly string[];
}): JSX.Element {
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const listboxId = useId();

  const selectedKeys = useMemo(
    () => new Set(value.map((tag) => tag.trim().toLowerCase())),
    [value],
  );
  const suggestions = useMemo(() => {
    const needle = query.trim().toLowerCase();

    return options.filter(
      (option) =>
        !selectedKeys.has(option.toLowerCase()) &&
        (needle.length === 0 || option.toLowerCase().includes(needle)),
    );
  }, [options, query, selectedKeys]);

  const isFull = value.length >= MAX_TONE_TAGS;
  const showListbox = isOpen && !disabled && suggestions.length > 0;

  const addTag = (raw: string): void => {
    const tag = raw.trim();

    if (
      tag.length === 0 ||
      tag.length > MAX_TONE_TAG_LENGTH ||
      value.length >= MAX_TONE_TAGS ||
      selectedKeys.has(tag.toLowerCase())
    ) {
      return;
    }

    onChange([...value, tag]);
  };

  const commitInput = (raw: string): void => {
    const parts = raw.split(/[,\n]/u);
    const next = [...value];
    const nextKeys = new Set(selectedKeys);

    for (const part of parts) {
      const tag = part.trim();

      if (
        tag.length === 0 ||
        tag.length > MAX_TONE_TAG_LENGTH ||
        next.length >= MAX_TONE_TAGS ||
        nextKeys.has(tag.toLowerCase())
      ) {
        continue;
      }

      next.push(tag);
      nextKeys.add(tag.toLowerCase());
    }

    if (next.length !== value.length) {
      onChange(next);
    }

    setQuery('');
    setActiveIndex(-1);
  };

  const removeTag = (tag: string): void => {
    onChange(value.filter((item) => item !== tag));
  };

  const handleInputChange = (raw: string): void => {
    if (raw.includes(',') || raw.includes('\n')) {
      commitInput(raw);
      return;
    }

    setQuery(raw);
    setActiveIndex(-1);
    setIsOpen(true);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      const active = activeIndex >= 0 ? suggestions[activeIndex] : undefined;

      if (active !== undefined) {
        addTag(active);
        setQuery('');
        setActiveIndex(-1);
      } else {
        commitInput(query);
      }

      return;
    }

    if (event.key === 'ArrowDown' && suggestions.length > 0) {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((index) => (index + 1 >= suggestions.length ? 0 : index + 1));
      return;
    }

    if (event.key === 'ArrowUp' && suggestions.length > 0) {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((index) => (index <= 0 ? suggestions.length - 1 : index - 1));
      return;
    }

    if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      setIsOpen(false);
      setActiveIndex(-1);
      return;
    }

    if (event.key === 'Backspace' && query.length === 0 && value.length > 0) {
      const last = value[value.length - 1];

      if (last !== undefined) {
        removeTag(last);
      }
    }
  };

  return (
    <div className={styles.toneCombobox} data-disabled={disabled}>
      {value.length > 0 ? (
        <ul className={styles.toneTagList}>
          {value.map((tag) => (
            <li className={styles.toneTag} key={tag}>
              <span>{tag}</span>
              <button
                aria-label={`Убрать тон ${tag}`}
                className={styles.toneTagRemove}
                disabled={disabled}
                onClick={() => removeTag(tag)}
                type="button"
              >
                <X aria-hidden="true" size={13} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className={styles.toneComboboxField}>
        <input
          aria-autocomplete="list"
          aria-controls={listboxId}
          aria-expanded={showListbox}
          aria-label={ariaLabel}
          autoComplete="off"
          disabled={disabled}
          id={inputId}
          onBlur={() => setIsOpen(false)}
          onChange={(event) => handleInputChange(event.currentTarget.value)}
          onFocus={() => setIsOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder={isFull ? 'Достигнут предел тегов' : 'Выберите тон или впишите свой'}
          role="combobox"
          value={query}
        />
        {showListbox ? (
          <ul className={styles.toneSuggestions} id={listboxId} role="listbox">
            {suggestions.map((option, index) => (
              <li key={option} role="presentation">
                <button
                  aria-selected={index === activeIndex}
                  className={styles.toneSuggestion}
                  data-active={index === activeIndex}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    addTag(option);
                    setQuery('');
                    setActiveIndex(-1);
                  }}
                  role="option"
                  type="button"
                >
                  {option}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
