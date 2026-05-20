import type { JSX } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { LucideIcon } from 'lucide-react';
import { FileText, FolderOpen, Search, Settings, Sparkles, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { UiOverlay } from '@app/state';
import {
  selectCommandPaletteQuery,
  selectSetCommandPaletteQuery,
  useUiStore,
} from '@app/state';
import { IconButton, ModalSurface, StatusChip, TextInput } from '@shared/ui';
import {
  buildCommandPaletteCommands,
  filterCommandPaletteCommands,
  getNextCommandIndex,
  type CommandPaletteCommand,
} from './command-palette-model';
import styles from './CommandPalette.module.css';

type CommandPaletteProps = {
  readonly hasChatScope: boolean;
  readonly navigate: (to: string) => void;
  readonly onClose: () => void;
  readonly openOverlay: (overlay: UiOverlay) => void;
};

export function CommandPalette({
  hasChatScope,
  navigate,
  onClose,
  openOverlay,
}: CommandPaletteProps): JSX.Element {
  const { t } = useTranslation();
  const query = useUiStore(selectCommandPaletteQuery);
  const setQuery = useUiStore(selectSetCommandPaletteQuery);
  const [activeIndex, setActiveIndex] = useState(0);
  const projectsQuery = useQuery({
    queryKey: ['command-palette', 'projects'],
    queryFn: () => window.infinity.projects.list(),
    retry: false,
  });
  const commands = useMemo(
    () =>
      buildCommandPaletteCommands({
        hasChatScope,
        projects: projectsQuery.data ?? [],
      }),
    [hasChatScope, projectsQuery.data],
  );
  const filteredCommands = useMemo(
    () => filterCommandPaletteCommands(commands, query),
    [commands, query],
  );
  const activeCommand = filteredCommands[activeIndex];

  useEffect(() => {
    setActiveIndex(getNextCommandIndex(filteredCommands, -1, 1));
  }, [filteredCommands]);

  function execute(command: CommandPaletteCommand | undefined): void {
    if (!command || command.disabled) {
      return;
    }

    if (command.action.type === 'route') {
      navigate(command.action.to);
      onClose();
      return;
    }

    openOverlay(command.action.overlay);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((current) => getNextCommandIndex(filteredCommands, current, 1));
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((current) => getNextCommandIndex(filteredCommands, current, -1));
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      execute(activeCommand);
    }
  }

  return (
    <div className={styles.backdrop}>
      <ModalSurface
        aria-modal="true"
        className={styles.surface}
        labelledBy="command-palette-title"
        role="dialog"
      >
        <header className={styles.header}>
          <div className={styles.titleBlock}>
            <h2 id="command-palette-title">{t('commandPalette.title')}</h2>
            <span>{t('commandPalette.shortcut')}</span>
          </div>
          <IconButton label={t('commandPalette.close')} onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </IconButton>
        </header>

        <label className={styles.searchField}>
          <Search size={17} aria-hidden="true" />
          <TextInput
            aria-label={t('commandPalette.inputLabel')}
            autoFocus
            onChange={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={handleKeyDown}
            placeholder={t('commandPalette.placeholder')}
            role="combobox"
            value={query}
          />
        </label>

        {projectsQuery.isError ? (
          <StatusChip dotLabel={t('commandPalette.projectLoadError')} tone="warning">
            {t('commandPalette.projectLoadError')}
          </StatusChip>
        ) : null}

        <ol className={styles.results} role="listbox">
          {filteredCommands.map((command, index) => (
            <CommandRow
              command={command}
              key={command.id}
              onExecute={() => execute(command)}
              selected={index === activeIndex}
            />
          ))}
        </ol>
      </ModalSurface>
    </div>
  );
}

function CommandRow({
  command,
  onExecute,
  selected,
}: {
  readonly command: CommandPaletteCommand;
  readonly onExecute: () => void;
  readonly selected: boolean;
}): JSX.Element {
  const Icon = getCommandIcon(command.id);

  return (
    <li
      aria-disabled={command.disabled ? 'true' : undefined}
      aria-selected={selected}
      className={styles.result}
      onClick={command.disabled ? undefined : onExecute}
      role="option"
    >
      <Icon size={17} aria-hidden="true" />
      <span className={styles.commandText}>
        <strong>{command.title}</strong>
        <span>{command.disabledReason ?? command.description}</span>
      </span>
      <span className={styles.section}>{command.section}</span>
    </li>
  );
}

function getCommandIcon(commandId: string): LucideIcon {
  if (commandId.startsWith('project:') || commandId === 'route:projects') {
    return FolderOpen;
  }

  if (commandId === 'route:new-project') {
    return Sparkles;
  }

  if (commandId.includes('search')) {
    return Search;
  }

  if (commandId.includes('files') || commandId.includes('background')) {
    return FileText;
  }

  return Settings;
}
