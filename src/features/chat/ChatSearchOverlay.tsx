import type { JSX } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import {
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalHeader,
  SegmentedControl,
  StatusChip,
  TextInput,
} from '@shared/ui';
import { chatQueryKeys } from './chat-query-keys';
import { splitSearchSnippet } from './chat-search-model';
import styles from './ChatScreen.module.css';

type SearchScope = 'project' | 'session';
type SearchRole = 'all' | 'assistant' | 'user';
type SearchMessages = (
  input: IpcRequest<'messages:search'>,
) => Promise<IpcResponse<'messages:search'>>;
type SearchResult = IpcResponse<'messages:search'>[number];

type ChatSearchOverlayProps = {
  readonly defaultScope?: SearchScope;
  readonly hideScopeSwitcher?: boolean;
  readonly onClose: () => void;
  readonly onJumpToMessage: (messageId: string, result: SearchResult) => Promise<void> | void;
  readonly projectId: string;
  readonly searchMessages?: SearchMessages;
  readonly sessionId: string | null;
};

const searchScopes: readonly SearchScope[] = ['session', 'project'];
const searchRoles: readonly SearchRole[] = ['all', 'user', 'assistant'];

export function ChatSearchOverlay({
  defaultScope = 'session',
  hideScopeSwitcher = false,
  onClose,
  onJumpToMessage,
  projectId,
  searchMessages = (input) => window.infinity.messages.search(input),
  sessionId,
}: ChatSearchOverlayProps): JSX.Element {
  const { t } = useTranslation();
  const [jumpingMessageId, setJumpingMessageId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [role, setRole] = useState<SearchRole>('all');
  const [scope, setScope] = useState<SearchScope>(sessionId === null ? 'project' : defaultScope);
  const effectiveScope: SearchScope = sessionId === null ? 'project' : scope;
  const scopeSwitcherHidden = hideScopeSwitcher || sessionId === null;
  const usesProjectOnlyCopy = scopeSwitcherHidden && effectiveScope === 'project';
  const trimmedQuery = query.trim();
  const selectedRole = role === 'all' ? null : role;
  const searchInput = useMemo(
    () =>
      buildSearchInput({
        projectId,
        query: trimmedQuery,
        role: selectedRole,
        scope: effectiveScope,
        sessionId,
      }),
    [effectiveScope, projectId, selectedRole, sessionId, trimmedQuery],
  );
  const searchQuery = useQuery({
    queryKey: chatQueryKeys.messageSearch({
      projectId,
      query: trimmedQuery,
      role: selectedRole,
      scope: effectiveScope,
      sessionId,
    }),
    queryFn: () => searchMessages(searchInput),
    enabled: trimmedQuery.length >= 2,
  });
  const results = searchQuery.data ?? [];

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

  function handleScopeSelect(nextScope: string): void {
    if (sessionId === null && nextScope === 'session') {
      return;
    }

    if (isSearchScope(nextScope)) {
      setScope(nextScope);
    }
  }

  function handleRoleSelect(nextRole: string): void {
    if (isSearchRole(nextRole)) {
      setRole(nextRole);
    }
  }

  async function handleJump(messageId: string, result: SearchResult): Promise<void> {
    setJumpingMessageId(messageId);

    try {
      await onJumpToMessage(messageId, result);
    } finally {
      setJumpingMessageId(null);
    }
  }

  return (
    <ModalBackdrop className={styles.searchOverlayBackdrop}>
      <ModalDialog className={styles.searchOverlaySurface} labelledBy="chat-search-title">
        <ModalHeader
          closeLabel={t('chat.searchClose')}
          onClose={onClose}
          title={t('chat.searchTitle')}
          titleId="chat-search-title"
        />

        <ModalBody className={styles.searchOverlayBody}>
          <p className={styles.searchOverlayDescription}>
            {t(usesProjectOnlyCopy ? 'chat.searchProjectSubtitle' : 'chat.searchSubtitle')}
          </p>

          <div className={styles.searchControls}>
            <label className={styles.searchField}>
              <Search size={17} aria-hidden="true" />
              <TextInput
                aria-label={t('chat.searchInputLabel')}
                autoFocus
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('chat.searchPlaceholder')}
                value={query}
              />
            </label>
            {scopeSwitcherHidden ? null : (
              <SegmentedControl
                ariaLabel={t('chat.searchScopeLabel')}
                onSelect={handleScopeSelect}
                selectedId={effectiveScope}
                segments={[
                  { id: 'session', label: t('chat.searchScopeSession') },
                  { id: 'project', label: t('chat.searchScopeProject') },
                ]}
              />
            )}
            <SegmentedControl
              ariaLabel={t('chat.searchRoleLabel')}
              onSelect={handleRoleSelect}
              selectedId={role}
              segments={[
                { id: 'all', label: t('chat.searchRoleAll') },
                { id: 'user', label: t('chat.userLabel') },
                { id: 'assistant', label: t('chat.assistantLabel') },
              ]}
            />
          </div>

          <div className={styles.searchResultsRegion}>
            <SearchOverlayResults
              jumpingMessageId={jumpingMessageId}
              minQueryMet={trimmedQuery.length >= 2}
              onJump={(messageId, result) => {
                void handleJump(messageId, result);
              }}
              results={results}
              searchError={searchQuery.error}
              searching={searchQuery.isFetching}
            />
          </div>
        </ModalBody>
      </ModalDialog>
    </ModalBackdrop>
  );
}

function SearchOverlayResults({
  jumpingMessageId,
  minQueryMet,
  onJump,
  results,
  searchError,
  searching,
}: {
  readonly jumpingMessageId: string | null;
  readonly minQueryMet: boolean;
  readonly onJump: (messageId: string, result: SearchResult) => void;
  readonly results: readonly SearchResult[];
  readonly searchError: unknown;
  readonly searching: boolean;
}): JSX.Element {
  const { t } = useTranslation();

  if (!minQueryMet) {
    return <p className={styles.searchQuietState}>{t('chat.searchMinLength')}</p>;
  }

  if (searchError) {
    return (
      <div className={styles.searchStatusRow}>
        <StatusChip dotLabel={t('chat.searchError')} tone="warning">
          {t('chat.searchError')}
        </StatusChip>
      </div>
    );
  }

  if (searching && results.length === 0) {
    return (
      <div className={styles.searchStatusRow}>
        <StatusChip dotLabel={t('chat.searching')} tone="info">
          {t('chat.searching')}
        </StatusChip>
      </div>
    );
  }

  if (results.length === 0) {
    return <p className={styles.searchQuietState}>{t('chat.searchNoResults')}</p>;
  }

  return (
    <ol className={styles.searchResults}>
      {results.map((result) => (
        <SearchResultRow
          jumping={jumpingMessageId === result.message.id}
          key={result.message.id}
          onJump={onJump}
          result={result}
        />
      ))}
    </ol>
  );
}

function SearchResultRow({
  jumping,
  onJump,
  result,
}: {
  readonly jumping: boolean;
  readonly onJump: (messageId: string, result: SearchResult) => void;
  readonly result: SearchResult;
}): JSX.Element {
  const { t } = useTranslation();

  return (
    <li className={styles.searchResult}>
      <button
        className={styles.searchResultButton}
        disabled={jumping}
        onClick={() => onJump(result.message.id, result)}
        type="button"
      >
        <span className={styles.searchResultMeta}>
          {getRoleLabel(result.message.role, t)}
          <time dateTime={result.message.createdAt}>
            {formatSearchResultDate(result.message.createdAt)}
          </time>
        </span>
        <span className={styles.searchSnippet}>
          {splitSearchSnippet(result.snippet).map((part, index) =>
            part.hit ? (
              <mark key={`${part.text}:${index}`}>{part.text}</mark>
            ) : (
              <span key={`${part.text}:${index}`}>{part.text}</span>
            ),
          )}
        </span>
        <span className={styles.searchResultAction}>
          {jumping ? t('chat.searchJumping') : t('chat.searchJump')}
        </span>
      </button>
    </li>
  );
}

function buildSearchInput({
  projectId,
  query,
  role,
  scope,
  sessionId,
}: {
  readonly projectId: string;
  readonly query: string;
  readonly role: 'assistant' | 'user' | null;
  readonly scope: SearchScope;
  readonly sessionId: string | null;
}): IpcRequest<'messages:search'> {
  return {
    ...(scope === 'session' && sessionId !== null ? { sessionId } : { projectId }),
    ...(role === null ? {} : { role }),
    query,
    limit: 20,
    contextLimit: 2,
  };
}

function isSearchScope(value: string): value is SearchScope {
  return searchScopes.some((scope) => scope === value);
}

function isSearchRole(value: string): value is SearchRole {
  return searchRoles.some((role) => role === value);
}

function getRoleLabel(
  role: SearchResult['message']['role'],
  translate: (key: string) => string,
): string {
  if (role === 'user') {
    return translate('chat.userLabel');
  }

  if (role === 'assistant') {
    return translate('chat.assistantLabel');
  }

  if (role === 'system') {
    return translate('chat.systemLabel');
  }

  return translate('chat.toolLabel');
}

function formatSearchResultDate(timestamp: string): string {
  const date = new Date(timestamp);

  if (Number.isNaN(date.getTime())) {
    return '';
  }

  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    month: '2-digit',
    timeZone: 'Europe/Kiev',
  }).format(date);
}
