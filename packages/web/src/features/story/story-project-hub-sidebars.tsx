import { useState, type JSX } from 'react';
import {
  Archive,
  History,
  Pin,
  PinOff,
  Plus,
  Save,
  SlidersHorizontal,
  Trash2,
  WandSparkles,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  Button,
  IconButton,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  StatusChip,
} from '@shared/ui';
import { formatStoryEntityRef, readStoryEntityNameAttribute } from '@shared/story-entity-refs';
import type {
  StoryCodexEntity,
  StoryCodexRelation,
  StoryHubLayerId,
  StoryHubMemoryItem,
  StoryMapNode,
} from './story-project-hub-map-model';
import {
  getRelationDisplayDetails,
  getRelationDisplayTitle,
} from './story-project-hub-relation-display';
import { relationTools, type RelationToolId } from './story-project-hub-relation-tools';
import styles from './story-project-hub-sidebars.module.css';

export type ReadinessAuditState =
  | {
      readonly stage: 'done';
      readonly content: string;
    }
  | {
      readonly stage: 'error';
      readonly message: string;
    }
  | {
      readonly stage: 'running';
      readonly message: string;
    };

export type StoryLayerSidebarMode = 'assistant' | 'tools';

export type StoryLayerActionStatus = {
  readonly message: string;
  readonly tone: 'danger' | 'info' | 'success' | 'warning';
};

export type StoryHubLayer = {
  readonly buttonLabel: string;
  readonly icon: LucideIcon;
  readonly id: StoryHubLayerId;
  readonly label: string;
  readonly summary: string;
};

export function StoryNodeInspector({
  memoryActionPending = false,
  memoryItem = null,
  node,
  onCanonOpen,
  onCharacterOpen,
  onClose,
  onDraftOpen,
  onGroupOpen,
  onLocationOpen,
  onMemoryDelete,
  onMemoryUpdate,
  onSceneOpen,
  onStorylineOpen,
}: {
  readonly memoryActionPending?: boolean;
  readonly memoryItem?: StoryHubMemoryItem | null;
  readonly node: StoryMapNode;
  readonly onCanonOpen: (canonId: string) => void;
  readonly onCharacterOpen: (characterId: string) => void;
  readonly onClose: () => void;
  readonly onDraftOpen: () => void;
  readonly onGroupOpen: (groupId: string) => void;
  readonly onLocationOpen: (locationId: string) => void;
  readonly onMemoryDelete?: (memoryItemId: string) => void;
  readonly onMemoryUpdate?: (
    memoryItemId: string,
    patch: { readonly content?: string; readonly pinned?: boolean },
  ) => void;
  readonly onSceneOpen: (sceneId: string) => void;
  readonly onStorylineOpen: (storylineId: string) => void;
}): JSX.Element {
  if (memoryItem !== null) {
    return (
      <StoryMemoryNodeInspector
        memoryActionPending={memoryActionPending}
        memoryItem={memoryItem}
        node={node}
        onClose={onClose}
        {...(onMemoryDelete === undefined ? {} : { onMemoryDelete })}
        {...(onMemoryUpdate === undefined ? {} : { onMemoryUpdate })}
      />
    );
  }

  const openNode =
    node.id === 'story-draft'
      ? onDraftOpen
      : node.layerId === 'characters'
        ? () => onCharacterOpen(node.id)
        : node.layerId === 'groups'
          ? () => onGroupOpen(node.id)
          : node.layerId === 'locations'
            ? () => onLocationOpen(node.id)
            : node.layerId === 'canon'
              ? () => onCanonOpen(node.id)
              : node.layerId === 'storylines'
                ? () => onStorylineOpen(node.id)
                : node.layerId === 'scenes'
                  ? () => onSceneOpen(node.id)
                  : undefined;

  return (
    <aside aria-label="Быстрый просмотр ноды" className={styles.nodeInspector} role="complementary">
      <header className={styles.inspectorHeader}>
        <div className={styles.inspectorTitle}>
          <span className={styles.kicker}>{node.typeLabel}</span>
          <h2>{node.title}</h2>
        </div>
        <IconButton label="Закрыть быстрый просмотр" onClick={onClose}>
          <X size={17} aria-hidden="true" />
        </IconButton>
      </header>
      <div className={styles.inspectorTabs} role="tablist" aria-label="Режим быстрого просмотра">
        <button aria-selected="true" role="tab" type="button">
          Сводка
        </button>
        <button aria-selected="false" role="tab" type="button">
          AI
        </button>
        <button aria-selected="false" role="tab" type="button">
          Тулы
        </button>
      </div>
      <div className={styles.inspectorBody}>
        <section className={styles.inspectorBlock}>
          <h3>Сводка</h3>
          <p>{node.summary}</p>
        </section>
        <section className={styles.inspectorBlock}>
          <h3>Что известно</h3>
          <p>{node.detail}</p>
        </section>
        <section className={styles.inspectorBlock}>
          <h3>Следующее действие</h3>
          <p>Открыть отдельный экран сущности и доработать поля вместе с AI ассистентом.</p>
        </section>
      </div>
      <footer className={styles.inspectorActions}>
        <Button disabled={openNode === undefined} onClick={openNode} variant="primary">
          {node.openLabel}
        </Button>
        <Button disabled>Спросить AI по этой ноде</Button>
      </footer>
    </aside>
  );
}

// Память (Ф6.3 follow-up): инспектор узла-памяти редактируем — содержимое, закрепление, удаление
// через `memory:update`/`memory:delete`. Прочие узлы остаются view-only с переходом на экран сущности.
function StoryMemoryNodeInspector({
  memoryActionPending,
  memoryItem,
  node,
  onClose,
  onMemoryDelete,
  onMemoryUpdate,
}: {
  readonly memoryActionPending: boolean;
  readonly memoryItem: StoryHubMemoryItem;
  readonly node: StoryMapNode;
  readonly onClose: () => void;
  readonly onMemoryDelete?: (memoryItemId: string) => void;
  readonly onMemoryUpdate?: (
    memoryItemId: string,
    patch: { readonly content?: string; readonly pinned?: boolean },
  ) => void;
}): JSX.Element {
  const [contentDraft, setContentDraft] = useState(memoryItem.content);
  const trimmedDraft = contentDraft.trim();
  const isUnchanged = trimmedDraft === memoryItem.content.trim();
  const canSave = !memoryActionPending && trimmedDraft.length > 0 && !isUnchanged;

  // История версий факта (Ф4b): текущее значение — выше, прошлые версии лежат в superseded-цепочке со
  // штампом ординала хребта. Грузим по запросу (нужен только при открытии), это вспомогательно — сбой
  // не ломает редактор памяти.
  const [historyEntries, setHistoryEntries] = useState<readonly StoryHubMemoryItem[] | null>(null);
  const [historyStatus, setHistoryStatus] = useState<'idle' | 'loading' | 'loaded' | 'error'>(
    'idle',
  );

  async function loadMemoryHistory(): Promise<void> {
    if (memoryItem.projectId === null || historyStatus === 'loading') {
      return;
    }

    setHistoryStatus('loading');

    try {
      const entries = await window.infinity.memory.listItemHistory({
        projectId: memoryItem.projectId,
        memoryItemId: memoryItem.id,
      });

      setHistoryEntries(entries);
      setHistoryStatus('loaded');
    } catch {
      setHistoryEntries(null);
      setHistoryStatus('error');
    }
  }

  return (
    <aside aria-label="Быстрый просмотр ноды" className={styles.nodeInspector} role="complementary">
      <header className={styles.inspectorHeader}>
        <div className={styles.inspectorTitle}>
          <span className={styles.kicker}>{node.typeLabel}</span>
          <h2>{node.title}</h2>
        </div>
        <IconButton label="Закрыть быстрый просмотр" onClick={onClose}>
          <X size={17} aria-hidden="true" />
        </IconButton>
      </header>
      <div className={styles.inspectorTabs} role="tablist" aria-label="Режим быстрого просмотра">
        <button aria-selected="true" role="tab" type="button">
          Память
        </button>
      </div>
      <div className={styles.inspectorBody}>
        <section className={styles.inspectorBlock}>
          <h3>Содержимое памяти</h3>
          <textarea
            aria-label="Содержимое памяти"
            className={styles.memoryContentTextarea}
            disabled={memoryActionPending}
            onChange={(event) => setContentDraft(event.currentTarget.value)}
            rows={5}
            value={contentDraft}
          />
        </section>
        <section className={styles.inspectorBlock}>
          <h3>Статус</h3>
          <p>{memoryItem.pinned ? '📌 Закреплено — не вытесняется при сжатии.' : 'Не закреплено.'}</p>
          {memoryItem.storyTimeOrdinal !== null ? (
            <p>Усвоено на сцене #{memoryItem.storyTimeOrdinal} (позиция в хронологии).</p>
          ) : null}
        </section>
        <section className={styles.inspectorBlock}>
          <h3>История версий</h3>
          {historyStatus === 'idle' ? (
            <Button disabled={memoryItem.projectId === null} onClick={() => void loadMemoryHistory()} variant="secondary">
              <History size={16} aria-hidden="true" />
              Показать историю
            </Button>
          ) : null}
          {historyStatus === 'loading' ? <p>Загружаем историю…</p> : null}
          {historyStatus === 'error' ? <p>Не удалось загрузить историю.</p> : null}
          {historyStatus === 'loaded' ? (
            (historyEntries?.length ?? 0) <= 1 ? (
              <p>Факт ещё не менялся — версия одна.</p>
            ) : (
              <ol className={styles.memoryHistoryList}>
                {(historyEntries ?? []).map((entry) => (
                  <li
                    key={entry.id}
                    {...(entry.id === memoryItem.id ? { 'aria-current': 'true' } : {})}
                  >
                    <strong>
                      {entry.storyTimeOrdinal === null ? '—' : `#${entry.storyTimeOrdinal}`}
                      {entry.id === memoryItem.id ? ' · текущее' : ''}
                    </strong>
                    <span>{entry.content}</span>
                  </li>
                ))}
              </ol>
            )
          ) : null}
        </section>
      </div>
      <footer className={styles.inspectorActions}>
        <Button
          disabled={!canSave}
          onClick={() => onMemoryUpdate?.(memoryItem.id, { content: trimmedDraft })}
          variant="primary"
        >
          <Save size={16} aria-hidden="true" />
          {memoryActionPending ? 'Сохраняю...' : 'Сохранить'}
        </Button>
        <Button
          disabled={memoryActionPending}
          onClick={() => onMemoryUpdate?.(memoryItem.id, { pinned: !memoryItem.pinned })}
          variant="secondary"
        >
          {memoryItem.pinned ? (
            <PinOff size={16} aria-hidden="true" />
          ) : (
            <Pin size={16} aria-hidden="true" />
          )}
          {memoryItem.pinned ? 'Открепить' : 'Закрепить'}
        </Button>
        <Button
          disabled={memoryActionPending}
          onClick={() => onMemoryDelete?.(memoryItem.id)}
          variant="ghost"
        >
          <Trash2 size={16} aria-hidden="true" />
          Удалить
        </Button>
      </footer>
    </aside>
  );
}

export function StoryRelationsToolsSidebar({
  actionStatus,
  entities,
  isExtractingRelations,
  onClose,
  onCreateRelationsFromDraft,
  onRelationDeleteRequest,
  onRelationOpen,
  relations,
}: {
  readonly actionStatus: StoryLayerActionStatus | null;
  readonly entities: readonly StoryCodexEntity[];
  readonly isExtractingRelations: boolean;
  readonly onClose: () => void;
  readonly onCreateRelationsFromDraft: (toolId: RelationToolId) => void;
  readonly onRelationDeleteRequest: (relationId: string) => void;
  readonly onRelationOpen: (relationId: string) => void;
  readonly relations: readonly StoryCodexRelation[];
}): JSX.Element {
  const entityLabelById = new Map(
    entities.map((entity) => [entity.id, formatRelationEntityReference(entity)] as const),
  );

  return (
    <aside aria-label="Инструменты связей" className={styles.nodeInspector} role="complementary">
      <header className={styles.inspectorHeader}>
        <div className={styles.inspectorTitle}>
          <span className={styles.kicker}>карта отношений</span>
          <h2>Связи</h2>
        </div>
        <IconButton label="Закрыть инструменты связей" onClick={onClose}>
          <X size={17} aria-hidden="true" />
        </IconButton>
      </header>
      <div className={styles.inspectorTabs} role="tablist" aria-label="Режим инструментов связей">
        <button aria-selected="true" role="tab" type="button">
          Тулы
        </button>
      </div>
      <div className={styles.inspectorBody}>
        <section className={styles.inspectorBlock}>
          <h3>Черновик</h3>
          <p>AI-тулы читают черновик и создают связи только между уже существующими сущностями.</p>
          <div className={styles.relationDraftToolList}>
            {relationTools.map((tool) => (
              <button
                aria-label={tool.buttonLabel}
                className={styles.relationDraftToolButton}
                disabled={isExtractingRelations}
                key={tool.id}
                onClick={() => onCreateRelationsFromDraft(tool.id)}
                type="button"
              >
                <WandSparkles size={16} aria-hidden="true" />
                <span>
                  <strong>{tool.buttonLabel}</strong>
                  <small>{tool.description}</small>
                </span>
              </button>
            ))}
          </div>
        </section>
        <section className={styles.inspectorBlock}>
          <h3>Существующие связи</h3>
          {relations.length > 0 ? (
            <div className={styles.relationToolList}>
              {relations.map((relation) => {
                const title = getRelationDisplayTitle(relation);
                const details = getRelationDisplayDetails(relation, entityLabelById);

                return (
                  <article className={styles.relationToolItem} key={relation.id}>
                    <button
                      aria-label={`${title} ${details}`}
                      className={styles.relationToolOpenButton}
                      onClick={() => onRelationOpen(relation.id)}
                      type="button"
                    >
                      <strong>{title}</strong>
                      <span>{details}</span>
                    </button>
                    <IconButton
                      className={styles.relationToolDeleteButton}
                      label={`Вывести связь из игры ${title}: ${details}`}
                      onClick={() => onRelationDeleteRequest(relation.id)}
                      tone="danger"
                    >
                      <Archive size={15} aria-hidden="true" />
                    </IconButton>
                  </article>
                );
              })}
            </div>
          ) : (
            <p>Пока нет связей между сущностями.</p>
          )}
        </section>
      </div>
      <footer className={styles.inspectorActions}>
        {actionStatus ? (
          <StatusChip dotLabel={actionStatus.message} tone={actionStatus.tone}>
            {actionStatus.message}
          </StatusChip>
        ) : null}
      </footer>
    </aside>
  );
}

export function DeleteHubRelationDialog({
  errorMessage,
  isDeleting,
  onCancel,
  onConfirm,
  relationDetails,
  relationTitle,
}: {
  readonly errorMessage: string;
  readonly isDeleting: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
  readonly relationDetails: string;
  readonly relationTitle: string;
}): JSX.Element {
  return (
    <ModalBackdrop>
      <ModalDialog labelledBy="delete-hub-relation-title">
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onCancel}
          title="Вывести связь из игры?"
          titleId="delete-hub-relation-title"
        />
        <ModalBody>
          <p>
            Связь <strong>{relationTitle}</strong> ({relationDetails}) будет архивирована и исчезнет
            с карты отношений.
          </p>
          {errorMessage.length > 0 ? (
            <p className={styles.dialogError} role="alert">
              {errorMessage}
            </p>
          ) : null}
        </ModalBody>
        <ModalFooter>
          <Button disabled={isDeleting} onClick={onCancel} variant="ghost">
            Отмена
          </Button>
          <Button disabled={isDeleting} onClick={onConfirm} variant="primary">
            <Archive size={16} aria-hidden="true" />
            {isDeleting ? 'Вывожу...' : 'Вывести из игры'}
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}

export function StoryReadinessAuditDialog({
  onClose,
  state,
}: {
  readonly onClose: () => void;
  readonly state: ReadinessAuditState;
}): JSX.Element {
  const contentLines =
    state.stage === 'done'
      ? state.content
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
      : [];

  return (
    <ModalBackdrop>
      <ModalDialog labelledBy="story-readiness-audit-title">
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onClose}
          title="Аудит готовности к сценам"
          titleId="story-readiness-audit-title"
        />
        <ModalBody>
          {state.stage === 'running' ? <p>{state.message}</p> : null}
          {state.stage === 'error' ? (
            <p className={styles.dialogError} role="alert">
              {state.message}
            </p>
          ) : null}
          {state.stage === 'done' ? (
            <div className={styles.auditResult}>
              {contentLines.map((line, index) => (
                <p key={`${index}-${line}`}>{line}</p>
              ))}
            </div>
          ) : null}
        </ModalBody>
        <ModalFooter>
          <Button disabled={state.stage === 'running'} onClick={onClose} variant="primary">
            Закрыть
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}

function formatRelationEntityReference(entity: StoryCodexEntity): string {
  const name = readStoryEntityNameAttribute(entity.attributes);

  return formatStoryEntityRef({
    id: entity.id,
    kindId: entity.kindId,
    label: entity.label,
    ...(name === undefined ? {} : { name }),
    refSlug: entity.refSlug,
  });
}

export function StoryLayerToolsSidebar({
  actionStatus,
  canCreateEntity,
  canExtractCanon,
  canExtractCharacters,
  canExtractGroups,
  canExtractLocations,
  canExtractStorylines,
  canOpenProfileFields,
  createEntityLabel,
  isCreatingEntity,
  isExtractingCanon,
  isExtractingCharacters,
  isExtractingGroups,
  isExtractingLocations,
  isExtractingStorylines,
  isRunningReadinessAudit,
  layer,
  mode,
  onCreateCanonFromDraft,
  onCreateCharactersFromDraft,
  onCreateEntity,
  onCreateGroupsFromDraft,
  onCreateLocationsFromDraft,
  onCreateStorylinesFromDraft,
  onExtractCharacterBeliefs,
  onClose,
  onModeChange,
  onProfileFieldsOpen,
  onRunReadinessAudit,
  profileFieldsLabel,
}: {
  readonly actionStatus: StoryLayerActionStatus | null;
  readonly canCreateEntity: boolean;
  readonly canExtractCanon: boolean;
  readonly canExtractCharacters: boolean;
  readonly canExtractGroups: boolean;
  readonly canExtractLocations: boolean;
  readonly canExtractStorylines: boolean;
  readonly canOpenProfileFields: boolean;
  readonly createEntityLabel: string;
  readonly isCreatingEntity: boolean;
  readonly isExtractingCanon: boolean;
  readonly isExtractingCharacters: boolean;
  readonly isExtractingGroups: boolean;
  readonly isExtractingLocations: boolean;
  readonly isExtractingStorylines: boolean;
  readonly isRunningReadinessAudit: boolean;
  readonly layer: StoryHubLayer;
  readonly mode: StoryLayerSidebarMode;
  readonly onCreateCanonFromDraft: () => void;
  readonly onCreateCharactersFromDraft: () => void;
  readonly onCreateEntity: () => void;
  readonly onCreateGroupsFromDraft: () => void;
  readonly onCreateLocationsFromDraft: () => void;
  readonly onCreateStorylinesFromDraft: () => void;
  readonly onExtractCharacterBeliefs: () => void;
  readonly onClose: () => void;
  readonly onModeChange: (mode: StoryLayerSidebarMode) => void;
  readonly onProfileFieldsOpen: () => void;
  readonly onRunReadinessAudit: () => void;
  readonly profileFieldsLabel: string;
}): JSX.Element {
  const isToolsMode = mode === 'tools';

  return (
    <aside aria-label="Инструменты слоя" className={styles.nodeInspector} role="complementary">
      <header className={styles.inspectorHeader}>
        <div className={styles.inspectorTitle}>
          <span className={styles.kicker}>слой карты</span>
          <h2>{layer.label}</h2>
        </div>
        <IconButton label="Закрыть инструменты слоя" onClick={onClose}>
          <X size={17} aria-hidden="true" />
        </IconButton>
      </header>
      <div className={styles.inspectorTabs} role="tablist" aria-label="Режим инструментов слоя">
        <button aria-selected="false" role="tab" type="button">
          Сводка
        </button>
        <button
          aria-selected={mode === 'assistant'}
          onClick={() => onModeChange('assistant')}
          role="tab"
          type="button"
        >
          AI
        </button>
        <button
          aria-selected={mode === 'tools'}
          onClick={() => onModeChange('tools')}
          role="tab"
          type="button"
        >
          Тулы
        </button>
      </div>
      <div className={styles.inspectorBody}>
        <section className={styles.inspectorBlock}>
          <h3>{mode === 'assistant' ? 'AI по слою' : 'Тулы слоя'}</h3>
          <p>{layer.summary}</p>
        </section>
        {isToolsMode ? (
          <>
            <section className={styles.inspectorBlock}>
              <h3>Схема сущностей</h3>
              <p>
                Поля профиля управляют тем, какие свойства есть у сущностей этого слоя и что AI
                может заполнять.
              </p>
              <Button disabled={!canOpenProfileFields} onClick={onProfileFieldsOpen}>
                <SlidersHorizontal size={16} aria-hidden="true" />
                {profileFieldsLabel}
              </Button>
            </section>
            <section className={styles.inspectorBlock}>
              <h3>Создание</h3>
              <p>
                Создает пустую сущность в активном слое, чтобы потом открыть ее экран настройки.
              </p>
              <Button disabled={!canCreateEntity || isCreatingEntity} onClick={onCreateEntity}>
                <Plus size={16} aria-hidden="true" />
                {isCreatingEntity ? 'Создаю...' : createEntityLabel}
              </Button>
            </section>
            <section className={styles.inspectorBlock}>
              <h3>Перед сценами</h3>
              <p>
                AI-аудит проверяет, хватает ли черновика, сущностей, связей и линий истории для
                первых сцен.
              </p>
              <Button
                disabled={isRunningReadinessAudit}
                onClick={onRunReadinessAudit}
                variant="secondary"
              >
                <WandSparkles size={16} aria-hidden="true" />
                {isRunningReadinessAudit ? 'Проверяю...' : 'Проверить готовность к сценам'}
              </Button>
            </section>
            {canExtractCharacters ? (
              <section className={styles.inspectorBlock}>
                <h3>Черновик</h3>
                <p>
                  AI-тул слоя: модель читает черновик, возвращает JSON tool-call, а найденные
                  персонажи создаются в кодексе.
                </p>
                <Button
                  disabled={isExtractingCharacters}
                  onClick={onCreateCharactersFromDraft}
                  variant="primary"
                >
                  <WandSparkles size={16} aria-hidden="true" />
                  {isExtractingCharacters ? 'Создаю...' : 'Создать персонажей из черновика'}
                </Button>
              </section>
            ) : null}
            {canExtractCharacters ? (
              <section className={styles.inspectorBlock}>
                <h3>Убеждения (T3)</h3>
                <p>
                  AI читает черновик и предлагает устойчивые мнения персонажей друг о друге. Отметьте
                  нужные — они запишутся как durable-убеждения.
                </p>
                <Button onClick={onExtractCharacterBeliefs} variant="secondary">
                  <WandSparkles size={16} aria-hidden="true" />
                  Извлечь убеждения из черновика
                </Button>
              </section>
            ) : null}
            {canExtractGroups ? (
              <section className={styles.inspectorBlock}>
                <h3>Черновик</h3>
                <p>
                  AI-тул слоя: модель читает черновик, валидирует коллективные сущности и создает
                  выбранные группы в кодексе.
                </p>
                <Button
                  disabled={isExtractingGroups}
                  onClick={onCreateGroupsFromDraft}
                  variant="primary"
                >
                  <WandSparkles size={16} aria-hidden="true" />
                  {isExtractingGroups ? 'Создаю...' : 'Создать группы из черновика'}
                </Button>
              </section>
            ) : null}
            {canExtractLocations ? (
              <section className={styles.inspectorBlock}>
                <h3>Черновик</h3>
                <p>
                  AI-тул слоя: модель читает черновик, возвращает JSON tool-call, а найденные
                  локации создаются в кодексе после выбора.
                </p>
                <Button
                  disabled={isExtractingLocations}
                  onClick={onCreateLocationsFromDraft}
                  variant="primary"
                >
                  <WandSparkles size={16} aria-hidden="true" />
                  {isExtractingLocations ? 'Создаю...' : 'Создать локации из черновика'}
                </Button>
              </section>
            ) : null}
            {canExtractCanon ? (
              <section className={styles.inspectorBlock}>
                <h3>Черновик</h3>
                <p>
                  AI-тул слоя: модель читает черновик, отделяет принятые факты от вопросов и создает
                  выбранные факты канона в кодексе.
                </p>
                <Button
                  disabled={isExtractingCanon}
                  onClick={onCreateCanonFromDraft}
                  variant="primary"
                >
                  <WandSparkles size={16} aria-hidden="true" />
                  {isExtractingCanon ? 'Создаю...' : 'Создать факты канона из черновика'}
                </Button>
              </section>
            ) : null}
            {canExtractStorylines ? (
              <section className={styles.inspectorBlock}>
                <h3>Черновик</h3>
                <p>
                  AI-тул слоя: модель читает черновик, отделяет сюжетные линии от сущностей и
                  создает выбранные линии истории в кодексе.
                </p>
                <Button
                  disabled={isExtractingStorylines}
                  onClick={onCreateStorylinesFromDraft}
                  variant="primary"
                >
                  <WandSparkles size={16} aria-hidden="true" />
                  {isExtractingStorylines ? 'Создаю...' : 'Создать линии из черновика'}
                </Button>
              </section>
            ) : null}
          </>
        ) : (
          <section className={styles.inspectorBlock}>
            <h3>AI по слою</h3>
            <p>
              Здесь будет чат и инструменты, которые работают со всеми сущностями активного слоя, а
              не с отдельной нодой.
            </p>
          </section>
        )}
      </div>
      <footer className={styles.inspectorActions}>
        {actionStatus ? (
          <StatusChip dotLabel={actionStatus.message} tone={actionStatus.tone}>
            {actionStatus.message}
          </StatusChip>
        ) : null}
      </footer>
    </aside>
  );
}
