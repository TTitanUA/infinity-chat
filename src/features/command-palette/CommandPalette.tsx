import type { JSX } from 'react';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileText, FolderOpen, Search, Settings, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { UiOverlay } from '@app/state';
import {
  selectCommandPaletteQuery,
  selectSetCommandPaletteQuery,
  useUiStore,
} from '@app/state';
import {
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalHeader,
  StatusChip,
  TextInput,
} from '@shared/ui';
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
  const [preferredActiveIndex, setPreferredActiveIndex] = useState(0);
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
  const activeIndex = getSafeCommandIndex(filteredCommands, preferredActiveIndex);
  const activeCommand = filteredCommands[activeIndex];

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
      setPreferredActiveIndex(getNextCommandIndex(filteredCommands, activeIndex, 1));
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setPreferredActiveIndex(getNextCommandIndex(filteredCommands, activeIndex, -1));
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      execute(activeCommand);
    }
  }

  return (
    <ModalBackdrop className={styles.backdropVariant}>
      <ModalDialog
        className={styles.surface}
        labelledBy="command-palette-title"
      >
        <ModalHeader
          closeLabel={t('commandPalette.close')}
          onClose={onClose}
          title={t('commandPalette.title')}
          titleId="command-palette-title"
        />

        <ModalBody className={styles.body}>
          <p className={styles.description}>{t('commandPalette.shortcut')}</p>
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

          <div className={styles.statusSlot}>
            {projectsQuery.isError ? (
              <StatusChip dotLabel={t('commandPalette.projectLoadError')} tone="warning">
                {t('commandPalette.projectLoadError')}
              </StatusChip>
            ) : null}
          </div>

          <div className={styles.scrollRegion}>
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
          </div>
        </ModalBody>
      </ModalDialog>
    </ModalBackdrop>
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
  return (
    <li
      aria-disabled={command.disabled ? 'true' : undefined}
      aria-selected={selected}
      className={styles.result}
      onClick={command.disabled ? undefined : onExecute}
      role="option"
    >
      <CommandIcon commandId={command.id} />
      <span className={styles.commandText}>
        <strong>{command.title}</strong>
        <span>{command.disabledReason ?? command.description}</span>
      </span>
      <span className={styles.section}>{command.section}</span>
    </li>
  );
}

function CommandIcon({ commandId }: { readonly commandId: string }): JSX.Element {
  if (commandId.startsWith('project:') || commandId === 'route:projects') {
    return <FolderOpen size={17} aria-hidden="true" />;
  }

  if (commandId === 'route:new-project') {
    return <Sparkles size={17} aria-hidden="true" />;
  }

  if (commandId.includes('search')) {
    return <Search size={17} aria-hidden="true" />;
  }

  if (commandId.includes('files') || commandId.includes('background')) {
    return <FileText size={17} aria-hidden="true" />;
  }

  return <Settings size={17} aria-hidden="true" />;
}

function getSafeCommandIndex(
  commands: readonly CommandPaletteCommand[],
  preferredIndex: number,
): number {
  if (!commands[preferredIndex]?.disabled) {
    return preferredIndex;
  }

  return getNextCommandIndex(commands, -1, 1);
}
