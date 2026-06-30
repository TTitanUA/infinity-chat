import { useEffect, useMemo, useState, type JSX } from 'react';
import { ArrowLeft, Brain, Pin, PinOff, Trash2 } from 'lucide-react';
import { Button, IconButton } from '@shared/ui';
import type { IpcResponse } from '@shared/ipc';
import styles from './StoryMemoryScreen.module.css';

type MemoryItem = IpcResponse<'memory:listProjectMemory'>[number];
type LoadStatus = 'loading' | 'loaded' | 'error';
type ScopeFilter = 'all' | MemoryItem['scopeType'];
type TypeFilter = 'all' | MemoryItem['type'];

const PAGE_SIZE = 25;

const SCOPE_LABELS: Record<MemoryItem['scopeType'], string> = {
  user: 'глобальная',
  project: 'проект',
  session: 'сессия',
  file: 'файл',
};

const TYPE_LABELS: Record<MemoryItem['type'], string> = {
  fact: 'факт',
  preference: 'предпочтение',
  rule: 'правило',
  note: 'заметка',
  'project-state': 'состояние проекта',
  'session-state': 'состояние сессии',
};

const SCOPE_OPTIONS: readonly MemoryItem['scopeType'][] = ['user', 'project', 'session', 'file'];
const TYPE_OPTIONS: readonly MemoryItem['type'][] = [
  'fact',
  'preference',
  'rule',
  'note',
  'project-state',
  'session-state',
];

function describeReach(reach: MemoryItem['reachJson']): string {
  if (reach.all) {
    return 'знают все';
  }

  if (reach.holders.length === 0) {
    return 'знает: никто';
  }

  return `знают: ${reach.holders.length}`;
}

export type StoryMemoryScreenProps = {
  readonly projectId: string;
  readonly onBack?: (() => void) | undefined;
};

export function StoryMemoryScreen({ projectId, onBack }: StoryMemoryScreenProps): JSX.Element {
  const [items, setItems] = useState<readonly MemoryItem[]>([]);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [query, setQuery] = useState('');
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [page, setPage] = useState(0);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function loadMemory(): Promise<void> {
      setLoadStatus('loading');

      try {
        const loaded = await window.infinity.memory.listProjectMemory({
          projectId,
          sessionId: null,
        });

        if (!cancelled) {
          setItems(loaded);
          setLoadStatus('loaded');
        }
      } catch {
        if (!cancelled) {
          setLoadStatus('error');
        }
      }
    }

    void loadMemory();

    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();

    return items.filter(
      (item) =>
        (scopeFilter === 'all' || item.scopeType === scopeFilter) &&
        (typeFilter === 'all' || item.type === typeFilter) &&
        (needle === '' || item.content.toLowerCase().includes(needle)),
    );
  }, [items, query, scopeFilter, typeFilter]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageItems = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  async function handleTogglePin(item: MemoryItem): Promise<void> {
    setActionError('');

    try {
      const updated = await window.infinity.memory.update({ id: item.id, pinned: !item.pinned });
      setItems((current) => current.map((row) => (row.id === updated.id ? updated : row)));
    } catch {
      setActionError('Не удалось изменить закрепление.');
    }
  }

  async function handleDelete(id: string): Promise<void> {
    setActionError('');

    try {
      await window.infinity.memory.delete({ id });
      setItems((current) => current.filter((row) => row.id !== id));
      setPendingDeleteId(null);
    } catch {
      setActionError('Не удалось удалить запись памяти.');
    }
  }

  return (
    <div className={styles.screen}>
      <section aria-labelledby="memory-title" className={styles.surface}>
        <header className={styles.header}>
          <div className={styles.headingGroup}>
            {onBack ? (
              <Button className={styles.backButton} onClick={onBack}>
                <ArrowLeft size={16} aria-hidden="true" />
                Назад
              </Button>
            ) : null}
            <span className={styles.kicker}>
              <Brain size={16} aria-hidden="true" />
              Память проекта
            </span>
            <h1 id="memory-title">Память</h1>
          </div>
        </header>

        <p className={styles.intro}>
          Долгосрочная память проекта. «Знают» показывает охват факта (reach): кто из персонажей его
          знает — мирознаемое доходит до всех, узкий охват — только своим.
        </p>

        <div className={styles.toolbar}>
          <label className={styles.search}>
            <input
              aria-label="Поиск по памяти"
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(0);
              }}
              placeholder="Поиск по содержимому…"
              type="search"
              value={query}
            />
          </label>
          <label className={styles.filter}>
            <select
              aria-label="Фильтр по охвату"
              onChange={(event) => {
                setScopeFilter(event.target.value as ScopeFilter);
                setPage(0);
              }}
              value={scopeFilter}
            >
              <option value="all">Все scope</option>
              {SCOPE_OPTIONS.map((scope) => (
                <option key={scope} value={scope}>
                  {SCOPE_LABELS[scope]}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.filter}>
            <select
              aria-label="Фильтр по типу"
              onChange={(event) => {
                setTypeFilter(event.target.value as TypeFilter);
                setPage(0);
              }}
              value={typeFilter}
            >
              <option value="all">Все типы</option>
              {TYPE_OPTIONS.map((type) => (
                <option key={type} value={type}>
                  {TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </label>
        </div>

        {actionError.length > 0 ? (
          <p className={styles.saveError} role="alert">
            {actionError}
          </p>
        ) : null}

        {renderContent()}
      </section>
    </div>
  );

  function renderContent(): JSX.Element {
    if (loadStatus === 'loading') {
      return <p className={styles.message}>Загружаем память…</p>;
    }

    if (loadStatus === 'error') {
      return <p className={styles.message}>Не удалось загрузить память проекта.</p>;
    }

    if (items.length === 0) {
      return <p className={styles.message}>В проекте пока нет записей памяти.</p>;
    }

    if (filtered.length === 0) {
      return <p className={styles.message}>Ничего не найдено по текущему фильтру.</p>;
    }

    return (
      <>
        <ul className={styles.list}>
          {pageItems.map((item) => (
            <li className={styles.card} key={item.id}>
              <div className={styles.cardBody}>
                <p className={styles.content}>{item.content}</p>
                <div className={styles.badges}>
                  <span className={styles.badge}>{TYPE_LABELS[item.type]}</span>
                  <span className={styles.badge}>{SCOPE_LABELS[item.scopeType]}</span>
                  <span
                    className={`${styles.badge} ${
                      item.reachJson.all ? styles.badgeReachAll : styles.badgeReachNarrow
                    }`}
                  >
                    {describeReach(item.reachJson)}
                  </span>
                  {item.pinned ? (
                    <span className={`${styles.badge} ${styles.badgePinned}`}>закреплено</span>
                  ) : null}
                  {item.storyTimeOrdinal !== null ? (
                    <span className={styles.badge}>сцена #{item.storyTimeOrdinal}</span>
                  ) : null}
                </div>
              </div>
              <div className={styles.cardActions}>
                <IconButton
                  label={item.pinned ? 'Открепить' : 'Закрепить'}
                  onClick={() => void handleTogglePin(item)}
                >
                  {item.pinned ? (
                    <PinOff size={16} aria-hidden="true" />
                  ) : (
                    <Pin size={16} aria-hidden="true" />
                  )}
                </IconButton>
                {pendingDeleteId === item.id ? (
                  <>
                    <Button onClick={() => void handleDelete(item.id)} variant="primary">
                      Удалить
                    </Button>
                    <Button onClick={() => setPendingDeleteId(null)}>Отмена</Button>
                  </>
                ) : (
                  <IconButton
                    label="Удалить запись"
                    onClick={() => setPendingDeleteId(item.id)}
                    tone="danger"
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </IconButton>
                )}
              </div>
            </li>
          ))}
        </ul>

        <div className={styles.pagination}>
          <span>
            {filtered.length} записей · страница {safePage + 1} из {pageCount}
          </span>
          <span className={styles.pager}>
            <Button disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>
              Назад
            </Button>
            <Button disabled={safePage >= pageCount - 1} onClick={() => setPage(safePage + 1)}>
              Вперёд
            </Button>
          </span>
        </div>
      </>
    );
  }
}
