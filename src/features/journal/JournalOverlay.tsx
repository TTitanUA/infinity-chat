import type { JSX } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCw, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { IpcResponse } from '@shared/ipc';
import {
  Badge,
  Button,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalHeader,
  StatusChip,
  TextInput,
} from '@shared/ui';
import {
  buildJournalListInput,
  defaultJournalFilterState,
  formatJournalTimestamp,
  type JournalAreaFilter,
  type JournalFilterState,
  type JournalLevelFilter,
} from './journal-filter-model';
import { journalQueryKeys } from './journal-query-keys';
import styles from './JournalOverlay.module.css';

type JournalEntry = IpcResponse<'journal:list'>['entries'][number];
type ExpandedSection = 'details' | 'payload' | 'error';

type JournalOverlayProps = {
  readonly onClose: () => void;
};

const JOURNAL_QUERY_DEBOUNCE_MS = 300;
const levelOptions: readonly JournalLevelFilter[] = [
  'all',
  'trace',
  'debug',
  'info',
  'warn',
  'error',
];
const areaOptions: readonly JournalAreaFilter[] = [
  'all',
  'chat',
  'ipc',
  'files',
  'startup',
  'shutdown',
  'journal',
];

export function JournalOverlay({ onClose }: JournalOverlayProps): JSX.Element {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState<JournalFilterState>(defaultJournalFilterState);
  const [confirmClear, setConfirmClear] = useState(false);
  const debouncedQuery = useDebouncedValue(filters.query, JOURNAL_QUERY_DEBOUNCE_MS);
  const inputFilters = useMemo(
    () => ({ ...filters, query: debouncedQuery }),
    [debouncedQuery, filters],
  );
  const input = useMemo(() => buildJournalListInput(inputFilters), [inputFilters]);
  const entriesQuery = useQuery({
    queryKey: journalQueryKeys.entries(input),
    queryFn: () => window.infinity.journal.list(input),
  });
  const clearMutation = useMutation({
    mutationFn: () => window.infinity.journal.clear({}),
    onSuccess: () => {
      setConfirmClear(false);
      void queryClient.invalidateQueries({ queryKey: ['journal'] });
    },
  });

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);

    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  function patchFilters(patch: Partial<JournalFilterState>): void {
    setFilters((current) => ({ ...current, ...patch }));
  }

  return (
    <ModalBackdrop className={styles.backdropVariant}>
      <ModalDialog
        className={styles.surface}
        labelledBy="journal-title"
      >
        <ModalHeader
          closeLabel={t('journal.close')}
          onClose={onClose}
          title={t('journal.title')}
          titleId="journal-title"
        />

        <ModalBody className={styles.body}>
          <p className={styles.description}>{t('journal.description')}</p>

          <div className={styles.toolbar}>
            <div className={styles.primaryControls}>
              <label className={styles.control}>
                <span>{t('journal.query')}</span>
                <TextInput
                  aria-label={t('journal.query')}
                  onChange={(event) => patchFilters({ query: event.target.value })}
                  value={filters.query}
                />
              </label>
              <label className={styles.control}>
                <span>{t('journal.area')}</span>
                <select
                  aria-label={t('journal.area')}
                  onChange={(event) =>
                    patchFilters({ area: event.target.value as JournalAreaFilter })
                  }
                  value={filters.area}
                >
                  {areaOptions.map((area) => (
                    <option key={area} value={area}>
                      {t(`journal.areas.${area}`)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className={styles.secondaryControls}>
              <label className={styles.control}>
                <span>{t('journal.level')}</span>
                <select
                  aria-label={t('journal.level')}
                  onChange={(event) =>
                    patchFilters({ level: event.target.value as JournalLevelFilter })
                  }
                  value={filters.level}
                >
                  {levelOptions.map((level) => (
                    <option key={level} value={level}>
                      {level === 'all' ? t('journal.all') : level}
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.control}>
                <span>{t('journal.since')}</span>
                <TextInput
                  aria-label={t('journal.since')}
                  onChange={(event) => patchFilters({ since: event.target.value })}
                  type="datetime-local"
                  value={filters.since}
                />
              </label>
              <label className={styles.control}>
                <span>{t('journal.until')}</span>
                <TextInput
                  aria-label={t('journal.until')}
                  onChange={(event) => patchFilters({ until: event.target.value })}
                  type="datetime-local"
                  value={filters.until}
                />
              </label>
              <div className={styles.actions}>
                <Button
                  disabled={entriesQuery.isFetching}
                  onClick={() => void entriesQuery.refetch()}
                  variant="secondary"
                >
                  <RotateCw size={15} aria-hidden="true" />
                  {t('journal.refresh')}
                </Button>
                {confirmClear ? (
                  <Button
                    disabled={clearMutation.isPending}
                    onClick={() => clearMutation.mutate()}
                    variant="primary"
                  >
                    <Trash2 size={15} aria-hidden="true" />
                    {t('journal.confirmClear')}
                  </Button>
                ) : (
                  <Button onClick={() => setConfirmClear(true)} variant="secondary">
                    <Trash2 size={15} aria-hidden="true" />
                    {t('journal.clear')}
                  </Button>
                )}
              </div>
            </div>
          </div>

          <div className={styles.scrollRegion}>
            <JournalEntryList
              entries={entriesQuery.data?.entries ?? []}
              isError={entriesQuery.isError || clearMutation.isError}
              isLoading={entriesQuery.isLoading}
            />
          </div>
        </ModalBody>
      </ModalDialog>
    </ModalBackdrop>
  );
}

function JournalEntryList({
  entries,
  isError,
  isLoading,
}: {
  readonly entries: readonly JournalEntry[];
  readonly isError: boolean;
  readonly isLoading: boolean;
}): JSX.Element {
  const { t } = useTranslation();

  if (isLoading) {
    return <p className={styles.quietState}>{t('journal.loading')}</p>;
  }

  if (isError) {
    return (
      <div className={styles.quietState}>
        <StatusChip dotLabel={t('journal.loadError')} tone="warning">
          {t('journal.loadError')}
        </StatusChip>
      </div>
    );
  }

  if (entries.length === 0) {
    return <p className={styles.quietState}>{t('journal.empty')}</p>;
  }

  return (
    <ol className={styles.list}>
      {entries.map((entry) => (
        <JournalEntryRow entry={entry} key={entry.id} />
      ))}
    </ol>
  );
}

function JournalEntryRow({ entry }: { readonly entry: JournalEntry }): JSX.Element {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState<ExpandedSection | null>(null);
  const hasPayload = entry.payload !== null;
  const hasError = entry.error !== null;

  function toggle(section: ExpandedSection): void {
    setExpanded((current) => (current === section ? null : section));
  }

  return (
    <li className={styles.row}>
      <div className={styles.rowMain}>
        <div className={styles.rowHeader}>
          <time dateTime={entry.createdAt}>{formatJournalTimestamp(entry.createdAt)}</time>
          <Badge tone={getLevelTone(entry.level)}>{entry.level}</Badge>
          <span>{entry.area}</span>
          <strong>{entry.event}</strong>
        </div>
        <p className={styles.message}>{entry.message}</p>
        <div className={styles.meta}>
          {entry.runId === null ? null : <span>run={entry.runId}</span>}
          {entry.durationMs === null ? null : <span>{entry.durationMs}ms</span>}
          <span>{entry.source}</span>
        </div>
        <div className={styles.entryActions}>
          <Button onClick={() => toggle('details')} variant="ghost">
            {t('journal.details')}
          </Button>
          {hasPayload ? (
            <Button onClick={() => toggle('payload')} variant="ghost">
              {t('journal.payload')}
            </Button>
          ) : null}
          {hasError ? (
            <Button onClick={() => toggle('error')} variant="ghost">
              {t('journal.error')}
            </Button>
          ) : null}
        </div>
      </div>
      {expanded === 'details' ? (
        <pre className={styles.payload}>{formatJson(entry.details)}</pre>
      ) : null}
      {expanded === 'payload' && entry.payload !== null ? (
        <pre className={styles.payload}>{formatJson(entry.payload)}</pre>
      ) : null}
      {expanded === 'error' && entry.error !== null ? (
        <pre className={styles.payload}>{formatJson(entry.error)}</pre>
      ) : null}
    </li>
  );
}

function getLevelTone(level: JournalEntry['level']): 'default' | 'info' | 'warning' | 'danger' {
  if (level === 'error') {
    return 'danger';
  }

  if (level === 'warn') {
    return 'warning';
  }

  if (level === 'info') {
    return 'info';
  }

  return 'default';
}

function formatJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debouncedValue, setDebouncedValue] = useState(value);

  useEffect(() => {
    if (Object.is(value, debouncedValue)) {
      return;
    }

    const timerId = window.setTimeout(() => setDebouncedValue(value), delayMs);

    return () => window.clearTimeout(timerId);
  }, [debouncedValue, delayMs, value]);

  return debouncedValue;
}
