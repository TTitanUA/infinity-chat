import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Bot, Pencil, Plus, Save, X } from 'lucide-react';
import type { FormEvent, JSX, ReactNode } from 'react';
import { useMemo, useState } from 'react';
import type { IpcRequest } from '@shared/ipc';
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  SegmentedControl,
  StatusChip,
  TextInput,
} from '@shared/ui';
import type { StoryEntityVisibility, StoryEventStatus } from '@shared/story-codex';
import { formatStoryEntityRef } from '@shared/story-entity-refs';
import { storyCodexQueryKeys } from './story-codex-query-keys';
import {
  buildStoryCodexEnableAgentInput,
  buildStoryCodexEntitySaveInput,
  buildStoryCodexEventSaveInput,
  buildStoryCodexRelationSaveInput,
  createStoryCodexEntityDraft,
  createStoryCodexEventDraft,
  createStoryCodexRelationDraft,
  createStoryCodexRelationEditDraft,
  describeStoryCodexVisibility,
  emptyStoryCodexEntityDraft,
  emptyStoryCodexEventDraft,
  firstPresentStoryCodexError,
  type StoryCodexActiveTab,
  type StoryCodexCharacterAgent,
  type StoryCodexCharacterEntity,
  type StoryCodexEntityDraft,
  type StoryCodexEvent,
  type StoryCodexEventDraft,
  type StoryCodexEventLinkDraft,
  type StoryCodexRelation,
  type StoryCodexRelationDraft,
} from './story-codex-drawer-model';
import styles from './StoryCodexDrawer.module.css';

type StoryCodexDrawerProps = {
  readonly onClose: () => void;
  readonly projectId: string;
  readonly sessionId: string | null;
};

export function StoryCodexDrawer({
  onClose,
  projectId,
  sessionId,
}: StoryCodexDrawerProps): JSX.Element {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<StoryCodexActiveTab>('characters');
  const [entityDraft, setEntityDraft] = useState<StoryCodexEntityDraft | null>(null);
  const [eventDraft, setEventDraft] = useState<StoryCodexEventDraft | null>(null);
  const [relationDraft, setRelationDraft] = useState<StoryCodexRelationDraft | null>(null);

  const charactersQuery = useQuery({
    queryKey: storyCodexQueryKeys.characters(projectId),
    queryFn: () => window.infinity.storyCodex.listEntities({ projectId, kindId: 'character' }),
  });
  const agentsQuery = useQuery({
    queryKey: storyCodexQueryKeys.agents(projectId),
    queryFn: () => window.infinity.storyCharacterAgents.list({ projectId }),
  });
  const eventsQuery = useQuery({
    enabled: activeTab === 'events',
    queryKey: storyCodexQueryKeys.events(projectId),
    queryFn: () => window.infinity.storyCodex.listEvents({ projectId }),
  });
  const relationsQuery = useQuery({
    enabled: activeTab === 'relations',
    queryKey: storyCodexQueryKeys.relations(projectId),
    queryFn: () => window.infinity.storyCodex.listRelations({ projectId }),
  });

  const characters = charactersQuery.data ?? [];
  const agentsByEntityId = useMemo(
    () => new Map((agentsQuery.data ?? []).map((agent) => [agent.entityId, agent])),
    [agentsQuery.data],
  );

  async function invalidateCharacters(): Promise<void> {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: storyCodexQueryKeys.characters(projectId) }),
      queryClient.invalidateQueries({ queryKey: storyCodexQueryKeys.agents(projectId) }),
    ]);
  }

  async function invalidateEvents(): Promise<void> {
    await queryClient.invalidateQueries({
      queryKey: storyCodexQueryKeys.events(projectId),
    });
  }

  async function invalidateRelations(): Promise<void> {
    await queryClient.invalidateQueries({ queryKey: storyCodexQueryKeys.relations(projectId) });
  }

  const createEntityMutation = useMutation({
    mutationFn: (input: IpcRequest<'storyCodex:createEntity'>) =>
      window.infinity.storyCodex.createEntity(input),
    onSuccess: () => {
      setEntityDraft(null);
      void invalidateCharacters();
    },
  });
  const updateEntityMutation = useMutation({
    mutationFn: (input: IpcRequest<'storyCodex:updateEntity'>) =>
      window.infinity.storyCodex.updateEntity(input),
    onSuccess: () => {
      setEntityDraft(null);
      void invalidateCharacters();
    },
  });
  const archiveEntityMutation = useMutation({
    mutationFn: (input: IpcRequest<'storyCodex:archiveEntity'>) =>
      window.infinity.storyCodex.archiveEntity(input),
    onSuccess: () => {
      void invalidateCharacters();
    },
  });
  const updateAgentMutation = useMutation({
    mutationFn: (input: IpcRequest<'storyCharacterAgents:update'>) =>
      window.infinity.storyCharacterAgents.update(input),
    onSuccess: () => {
      void invalidateCharacters();
    },
  });
  const createEventMutation = useMutation({
    mutationFn: (input: IpcRequest<'storyCodex:createEvent'>) =>
      window.infinity.storyCodex.createEvent(input),
    onSuccess: () => {
      setEventDraft(null);
      void invalidateEvents();
    },
  });
  const updateEventMutation = useMutation({
    mutationFn: (input: IpcRequest<'storyCodex:updateEvent'>) =>
      window.infinity.storyCodex.updateEvent(input),
    onSuccess: () => {
      setEventDraft(null);
      void invalidateEvents();
    },
  });
  const archiveEventMutation = useMutation({
    mutationFn: (input: IpcRequest<'storyCodex:archiveEvent'>) =>
      window.infinity.storyCodex.archiveEvent(input),
    onSuccess: () => {
      void invalidateEvents();
    },
  });
  const createRelationMutation = useMutation({
    mutationFn: (input: IpcRequest<'storyCodex:createRelation'>) =>
      window.infinity.storyCodex.createRelation(input),
    onSuccess: () => {
      setRelationDraft(null);
      void invalidateRelations();
    },
  });
  const updateRelationMutation = useMutation({
    mutationFn: (input: IpcRequest<'storyCodex:updateRelation'>) =>
      window.infinity.storyCodex.updateRelation(input),
    onSuccess: () => {
      setRelationDraft(null);
      void invalidateRelations();
    },
  });
  const archiveRelationMutation = useMutation({
    mutationFn: (input: IpcRequest<'storyCodex:archiveRelation'>) =>
      window.infinity.storyCodex.archiveRelation(input),
    onSuccess: () => {
      void invalidateRelations();
    },
  });
  const operationError = firstPresentStoryCodexError([
    charactersQuery.isError ? 'Не удалось загрузить персонажей.' : null,
    agentsQuery.isError ? 'Не удалось загрузить агентов персонажей.' : null,
    eventsQuery.isError ? 'Не удалось загрузить события.' : null,
    relationsQuery.isError ? 'Не удалось загрузить связи.' : null,
    createEntityMutation.isError || updateEntityMutation.isError
      ? 'Не удалось сохранить персонажа.'
      : null,
    archiveEntityMutation.isError ? 'Не удалось архивировать персонажа.' : null,
    updateAgentMutation.isError ? 'Не удалось обновить агента персонажа.' : null,
    createEventMutation.isError || updateEventMutation.isError
      ? 'Не удалось сохранить событие.'
      : null,
    archiveEventMutation.isError ? 'Не удалось архивировать событие.' : null,
    createRelationMutation.isError || updateRelationMutation.isError
      ? 'Не удалось сохранить связь.'
      : null,
    archiveRelationMutation.isError ? 'Не удалось архивировать связь.' : null,
  ]);

  function openCreateCharacter(): void {
    setEntityDraft(emptyStoryCodexEntityDraft);
  }

  function openEditCharacter(entity: StoryCodexCharacterEntity): void {
    setEntityDraft(createStoryCodexEntityDraft(entity));
  }

  function openCreateEvent(): void {
    setEventDraft(emptyStoryCodexEventDraft);
  }

  function openEditEvent(event: StoryCodexEvent): void {
    setEventDraft(createStoryCodexEventDraft(event));
  }

  function openCreateRelation(): void {
    setRelationDraft(createStoryCodexRelationDraft(characters));
  }

  function openEditRelation(relation: StoryCodexRelation): void {
    setRelationDraft(createStoryCodexRelationEditDraft(relation));
  }

  function handleEnableAgent(entity: StoryCodexCharacterEntity): void {
    updateAgentMutation.mutate(buildStoryCodexEnableAgentInput(projectId, entity));
  }

  return (
    <aside aria-labelledby="story-codex-title" className={styles.drawer} role="complementary">
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <h2 id="story-codex-title">Кодекс истории</h2>
          <p>Персонажи, факты сцены и связи</p>
        </div>
        <IconButton label="Закрыть кодекс" onClick={onClose}>
          <X aria-hidden="true" size={17} />
        </IconButton>
      </header>

      <div className={styles.toolbar}>
        <SegmentedControl
          ariaLabel="Кодекс истории"
          className={styles.tabs ?? ''}
          onSelect={(id) => setActiveTab(id as StoryCodexActiveTab)}
          selectedId={activeTab}
          segments={[
            { id: 'characters', label: 'Персонажи' },
            { id: 'events', label: 'События' },
            { id: 'relations', label: 'Связи' },
          ]}
        />
        {activeTab === 'characters' ? (
          <Button onClick={openCreateCharacter} variant="primary">
            <Plus aria-hidden="true" size={16} />
            Добавить персонажа
          </Button>
        ) : null}
        {activeTab === 'events' ? (
          <Button onClick={openCreateEvent} variant="primary">
            <Plus aria-hidden="true" size={16} />
            Добавить событие
          </Button>
        ) : null}
        {activeTab === 'relations' ? (
          <Button
            disabled={characters.length < 2}
            onClick={openCreateRelation}
            title={characters.length < 2 ? 'Нужны минимум два персонажа' : undefined}
            variant="primary"
          >
            <Plus aria-hidden="true" size={16} />
            Добавить связь
          </Button>
        ) : null}
        {operationError ? (
          <div className={styles.errorBanner} role="alert">
            <StatusChip dotLabel="Ошибка кодекса" tone="danger">
              {operationError}
            </StatusChip>
          </div>
        ) : null}
      </div>

      {activeTab === 'characters' ? (
        <CharacterList
          agentsByEntityId={agentsByEntityId}
          characters={characters}
          isLoading={charactersQuery.isLoading || agentsQuery.isLoading}
          onArchive={(entity) => archiveEntityMutation.mutate({ projectId, id: entity.id })}
          onEdit={openEditCharacter}
          onEnableAgent={handleEnableAgent}
        />
      ) : null}
      {activeTab === 'events' ? (
        <EventList
          events={eventsQuery.data ?? []}
          isLoading={eventsQuery.isLoading}
          onArchive={(event) => archiveEventMutation.mutate({ projectId, id: event.id })}
          onEdit={openEditEvent}
        />
      ) : null}
      {activeTab === 'relations' ? (
        <RelationList
          characters={characters}
          isLoading={relationsQuery.isLoading}
          onArchive={(relation) => archiveRelationMutation.mutate({ projectId, id: relation.id })}
          onEdit={openEditRelation}
          relations={relationsQuery.data ?? []}
        />
      ) : null}

      {entityDraft !== null ? (
        <EntityDraftDialog
          draft={entityDraft}
          isPending={createEntityMutation.isPending || updateEntityMutation.isPending}
          onCancel={() => setEntityDraft(null)}
          onChange={(patch) =>
            setEntityDraft((current) => (current ? { ...current, ...patch } : current))
          }
          onSubmit={(event) => {
            event.preventDefault();
            const saveInput = buildStoryCodexEntitySaveInput(projectId, entityDraft);

            if (saveInput?.action === 'create') {
              createEntityMutation.mutate(saveInput.input);
              return;
            }

            if (saveInput?.action === 'update') {
              updateEntityMutation.mutate(saveInput.input);
            }
          }}
        />
      ) : null}
      {eventDraft !== null ? (
        <EventDraftDialog
          characters={characters}
          draft={eventDraft}
          isPending={createEventMutation.isPending || updateEventMutation.isPending}
          onCancel={() => setEventDraft(null)}
          onChange={(patch) =>
            setEventDraft((current) => (current ? { ...current, ...patch } : current))
          }
          onSubmit={(event) => {
            event.preventDefault();
            const saveInput = buildStoryCodexEventSaveInput(projectId, sessionId, eventDraft);

            if (saveInput?.action === 'create') {
              createEventMutation.mutate(saveInput.input);
              return;
            }

            if (saveInput?.action === 'update') {
              updateEventMutation.mutate(saveInput.input);
            }
          }}
        />
      ) : null}
      {relationDraft !== null ? (
        <RelationDraftDialog
          characters={characters}
          draft={relationDraft}
          isPending={createRelationMutation.isPending || updateRelationMutation.isPending}
          onCancel={() => setRelationDraft(null)}
          onChange={(patch) =>
            setRelationDraft((current) => (current ? { ...current, ...patch } : current))
          }
          onSubmit={(event) => {
            event.preventDefault();
            const saveInput = buildStoryCodexRelationSaveInput(projectId, relationDraft);

            if (saveInput?.action === 'create') {
              createRelationMutation.mutate(saveInput.input);
              return;
            }

            if (saveInput?.action === 'update') {
              updateRelationMutation.mutate(saveInput.input);
            }
          }}
        />
      ) : null}
    </aside>
  );
}

function CharacterList({
  agentsByEntityId,
  characters,
  isLoading,
  onArchive,
  onEdit,
  onEnableAgent,
}: {
  readonly agentsByEntityId: ReadonlyMap<string, StoryCodexCharacterAgent>;
  readonly characters: readonly StoryCodexCharacterEntity[];
  readonly isLoading: boolean;
  readonly onArchive: (entity: StoryCodexCharacterEntity) => void;
  readonly onEdit: (entity: StoryCodexCharacterEntity) => void;
  readonly onEnableAgent: (entity: StoryCodexCharacterEntity) => void;
}): JSX.Element {
  if (isLoading) {
    return <EmptyState className={styles.empty} title="Загрузка персонажей" />;
  }

  if (characters.length === 0) {
    return <EmptyState className={styles.empty} title="Персонажей пока нет" />;
  }

  return (
    <ol className={styles.list}>
      {characters.map((entity) => {
        const agent = agentsByEntityId.get(entity.id);

        return (
          <li className={styles.row} key={entity.id}>
            <div className={styles.rowBody}>
              <div className={styles.rowTitleLine}>
                <h3>{entity.label}</h3>
                <AgentStatus agent={agent} />
              </div>
              <p>{entity.summary || 'Описание не задано'}</p>
              <span className={styles.meta}>{describeStoryCodexVisibility(entity.visibility)}</span>
            </div>
            <div className={styles.rowActions}>
              {agent === undefined || agent.id === null ? (
                <IconButton
                  label={`Включить агента ${entity.label}`}
                  onClick={() => onEnableAgent(entity)}
                >
                  <Bot aria-hidden="true" size={16} />
                </IconButton>
              ) : null}
              <IconButton label={`Редактировать ${entity.label}`} onClick={() => onEdit(entity)}>
                <Pencil aria-hidden="true" size={16} />
              </IconButton>
              <IconButton
                label={`Архивировать ${entity.label}`}
                onClick={() => onArchive(entity)}
                tone="danger"
              >
                <Archive aria-hidden="true" size={16} />
              </IconButton>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function AgentStatus({
  agent,
}: {
  readonly agent: StoryCodexCharacterAgent | undefined;
}): JSX.Element {
  if (agent?.enabled === true) {
    return (
      <StatusChip dotLabel="Агент включен" tone="success">
        Агент включен
      </StatusChip>
    );
  }

  if (agent !== undefined && agent.id !== null) {
    return (
      <StatusChip dotLabel="Агент отключен" tone="warning">
        Агент отключен
      </StatusChip>
    );
  }

  return <Badge tone="info">Без агента</Badge>;
}

function EventList({
  events,
  isLoading,
  onArchive,
  onEdit,
}: {
  readonly events: readonly StoryCodexEvent[];
  readonly isLoading: boolean;
  readonly onArchive: (event: StoryCodexEvent) => void;
  readonly onEdit: (event: StoryCodexEvent) => void;
}): JSX.Element {
  if (isLoading) {
    return <EmptyState className={styles.empty} title="Загрузка событий" />;
  }

  if (events.length === 0) {
    return <EmptyState className={styles.empty} title="Событий пока нет" />;
  }

  return (
    <ol className={styles.list}>
      {events.map((event) => (
        <li className={styles.row} key={event.id}>
          <div className={styles.rowBody}>
            <div className={styles.rowTitleLine}>
              <h3>{event.summary}</h3>
              <Badge tone={event.status === 'canon' ? 'success' : 'info'}>{event.status}</Badge>
            </div>
            <span className={styles.meta}>
              {[event.storyTime, event.sceneKey].filter(Boolean).join(' · ') || 'Без времени'}
            </span>
          </div>
          <div className={styles.rowActions}>
            <IconButton
              label={`Редактировать событие ${event.summary}`}
              onClick={() => onEdit(event)}
            >
              <Pencil aria-hidden="true" size={16} />
            </IconButton>
            <IconButton
              label={`Архивировать событие ${event.summary}`}
              onClick={() => onArchive(event)}
              tone="danger"
            >
              <Archive aria-hidden="true" size={16} />
            </IconButton>
          </div>
        </li>
      ))}
    </ol>
  );
}

function RelationList({
  characters,
  isLoading,
  onArchive,
  onEdit,
  relations,
}: {
  readonly characters: readonly StoryCodexCharacterEntity[];
  readonly isLoading: boolean;
  readonly onArchive: (relation: StoryCodexRelation) => void;
  readonly onEdit: (relation: StoryCodexRelation) => void;
  readonly relations: readonly StoryCodexRelation[];
}): JSX.Element {
  const characterNames = useMemo(
    () => new Map(characters.map((character) => [character.id, formatStoryEntityRef(character)])),
    [characters],
  );

  if (isLoading) {
    return <EmptyState className={styles.empty} title="Загрузка связей" />;
  }

  if (relations.length === 0) {
    return <EmptyState className={styles.empty} title="Связей пока нет" />;
  }

  return (
    <ol className={styles.list}>
      {relations.map((relation) => (
        <li className={styles.row} key={relation.id}>
          <div className={styles.rowBody}>
            <div className={styles.rowTitleLine}>
              <h3>{relation.relationType}</h3>
              <Badge tone="info">{relation.strength}</Badge>
            </div>
            <span className={styles.meta}>
              {characterNames.get(relation.sourceEntityId) ?? 'Неизвестная сущность'}
              {' -> '}
              {characterNames.get(relation.targetEntityId) ?? 'Неизвестная сущность'}
            </span>
          </div>
          <div className={styles.rowActions}>
            <IconButton
              label={`Редактировать связь ${relation.relationType}`}
              onClick={() => onEdit(relation)}
            >
              <Pencil aria-hidden="true" size={16} />
            </IconButton>
            <IconButton
              label={`Архивировать связь ${relation.relationType}`}
              onClick={() => onArchive(relation)}
              tone="danger"
            >
              <Archive aria-hidden="true" size={16} />
            </IconButton>
          </div>
        </li>
      ))}
    </ol>
  );
}

function EntityDraftDialog({
  draft,
  isPending,
  onCancel,
  onChange,
  onSubmit,
}: {
  readonly draft: StoryCodexEntityDraft;
  readonly isPending: boolean;
  readonly onCancel: () => void;
  readonly onChange: (patch: Partial<StoryCodexEntityDraft>) => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}): JSX.Element {
  const formId = 'story-codex-entity-form';

  return (
    <CodexModal
      footer={
        <SaveFooter disabled={isPending || draft.label.trim().length === 0} formId={formId} />
      }
      labelledBy="story-codex-entity-title"
      onClose={onCancel}
      title={draft.id === null ? 'Новый персонаж' : 'Редактирование персонажа'}
    >
      <form className={styles.form} id={formId} onSubmit={onSubmit}>
        <label className={styles.field}>
          <span>Название</span>
          <TextInput
            aria-label="Название"
            disabled={isPending}
            onChange={(event) => onChange({ label: event.currentTarget.value })}
            value={draft.label}
          />
        </label>
        <label className={styles.field}>
          <span>Краткое описание</span>
          <textarea
            aria-label="Краткое описание"
            disabled={isPending}
            onChange={(event) => onChange({ summary: event.currentTarget.value })}
            value={draft.summary}
          />
        </label>
        <VisibilityField
          disabled={isPending}
          onChange={(visibility) => onChange({ visibility })}
          value={draft.visibility}
        />
      </form>
    </CodexModal>
  );
}

function EventDraftDialog({
  characters,
  draft,
  isPending,
  onCancel,
  onChange,
  onSubmit,
}: {
  readonly characters: readonly StoryCodexCharacterEntity[];
  readonly draft: StoryCodexEventDraft;
  readonly isPending: boolean;
  readonly onCancel: () => void;
  readonly onChange: (patch: Partial<StoryCodexEventDraft>) => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}): JSX.Element {
  const formId = 'story-codex-event-form';

  return (
    <CodexModal
      footer={
        <SaveFooter disabled={isPending || draft.summary.trim().length === 0} formId={formId} />
      }
      labelledBy="story-codex-event-title"
      onClose={onCancel}
      title={draft.id === null ? 'Новое событие' : 'Редактирование события'}
    >
      <form className={styles.form} id={formId} onSubmit={onSubmit}>
        <label className={styles.field}>
          <span>Краткое описание</span>
          <textarea
            aria-label="Краткое описание"
            disabled={isPending}
            onChange={(event) => onChange({ summary: event.currentTarget.value })}
            value={draft.summary}
          />
        </label>
        <div className={styles.fieldPair}>
          <label className={styles.field}>
            <span>Время</span>
            <TextInput
              aria-label="Время"
              disabled={isPending}
              onChange={(event) => onChange({ storyTime: event.currentTarget.value })}
              value={draft.storyTime}
            />
          </label>
          <label className={styles.field}>
            <span>Сцена</span>
            <TextInput
              aria-label="Сцена"
              disabled={isPending}
              onChange={(event) => onChange({ sceneKey: event.currentTarget.value })}
              value={draft.sceneKey}
            />
          </label>
        </div>
        <label className={styles.field}>
          <span>Статус</span>
          <select
            aria-label="Статус"
            disabled={isPending}
            onChange={(event) =>
              onChange({ status: event.currentTarget.value as StoryEventStatus })
            }
            value={draft.status}
          >
            <option value="draft">draft</option>
            <option value="canon">canon</option>
            <option value="alternate">alternate</option>
            <option value="archived">archived</option>
          </select>
        </label>
        <EventLinksField
          characters={characters}
          disabled={isPending}
          links={draft.entityLinks}
          onChange={(entityLinks) => onChange({ entityLinks })}
        />
      </form>
    </CodexModal>
  );
}

function EventLinksField({
  characters,
  disabled,
  links,
  onChange,
}: {
  readonly characters: readonly StoryCodexCharacterEntity[];
  readonly disabled: boolean;
  readonly links: readonly StoryCodexEventLinkDraft[];
  readonly onChange: (links: readonly StoryCodexEventLinkDraft[]) => void;
}): JSX.Element | null {
  const linksByEntityId = new Map(links.map((link) => [link.entityId, link]));

  if (characters.length === 0) {
    return null;
  }

  function setLinked(entityId: string, linked: boolean): void {
    if (linked) {
      onChange([...links, { entityId, role: 'participant' }]);
      return;
    }

    onChange(links.filter((link) => link.entityId !== entityId));
  }

  function setRole(entityId: string, role: string): void {
    onChange(links.map((link) => (link.entityId === entityId ? { ...link, role } : link)));
  }

  return (
    <section aria-label="Участники события" className={styles.linkPanel}>
      {characters.map((entity) => {
        const link = linksByEntityId.get(entity.id);
        const isLinked = link !== undefined;

        return (
          <div className={styles.linkRow} key={entity.id}>
            <label className={styles.checkField}>
              <input
                aria-label={`Связать ${formatStoryEntityRef(entity)}`}
                checked={isLinked}
                disabled={disabled}
                onChange={(event) => setLinked(entity.id, event.currentTarget.checked)}
                type="checkbox"
              />
              <span>{formatStoryEntityRef(entity)}</span>
            </label>
            <TextInput
              aria-label={`Роль ${formatStoryEntityRef(entity)}`}
              disabled={disabled || !isLinked}
              onChange={(event) => setRole(entity.id, event.currentTarget.value)}
              value={link?.role ?? ''}
            />
          </div>
        );
      })}
    </section>
  );
}

function RelationDraftDialog({
  characters,
  draft,
  isPending,
  onCancel,
  onChange,
  onSubmit,
}: {
  readonly characters: readonly StoryCodexCharacterEntity[];
  readonly draft: StoryCodexRelationDraft;
  readonly isPending: boolean;
  readonly onCancel: () => void;
  readonly onChange: (patch: Partial<StoryCodexRelationDraft>) => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}): JSX.Element {
  const formId = 'story-codex-relation-form';
  const disabled = isPending || characters.length < 2;

  return (
    <CodexModal
      footer={
        <SaveFooter disabled={disabled || draft.relationType.trim().length === 0} formId={formId} />
      }
      labelledBy="story-codex-relation-title"
      onClose={onCancel}
      title={draft.id === null ? 'Новая связь' : 'Редактирование связи'}
    >
      <form className={styles.form} id={formId} onSubmit={onSubmit}>
        {draft.id === null ? (
          <div className={styles.fieldPair}>
            <EntitySelect
              disabled={disabled}
              label="Источник"
              onChange={(sourceEntityId) => onChange({ sourceEntityId })}
              options={characters}
              value={draft.sourceEntityId}
            />
            <EntitySelect
              disabled={disabled}
              label="Цель"
              onChange={(targetEntityId) => onChange({ targetEntityId })}
              options={characters}
              value={draft.targetEntityId}
            />
          </div>
        ) : null}
        <label className={styles.field}>
          <span>Тип связи</span>
          <TextInput
            aria-label="Тип связи"
            disabled={disabled}
            onChange={(event) => onChange({ relationType: event.currentTarget.value })}
            value={draft.relationType}
          />
        </label>
        <label className={styles.field}>
          <span>Сила</span>
          <input
            aria-label="Сила"
            disabled={disabled}
            max={100}
            min={-100}
            onChange={(event) => onChange({ strength: event.currentTarget.value })}
            type="number"
            value={draft.strength}
          />
        </label>
        <VisibilityField
          disabled={disabled}
          onChange={(visibility) => onChange({ visibility })}
          value={draft.visibility}
        />
      </form>
    </CodexModal>
  );
}

function EntitySelect({
  disabled,
  label,
  onChange,
  options,
  value,
}: {
  readonly disabled: boolean;
  readonly label: string;
  readonly onChange: (value: string) => void;
  readonly options: readonly StoryCodexCharacterEntity[];
  readonly value: string;
}): JSX.Element {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <select
        aria-label={label}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.value)}
        value={value}
      >
        {options.map((entity) => (
          <option key={entity.id} value={entity.id}>
            {formatStoryEntityRef(entity)}
          </option>
        ))}
      </select>
    </label>
  );
}

function VisibilityField({
  disabled,
  onChange,
  value,
}: {
  readonly disabled: boolean;
  readonly onChange: (visibility: StoryEntityVisibility) => void;
  readonly value: StoryEntityVisibility;
}): JSX.Element {
  return (
    <label className={styles.field}>
      <span>Видимость</span>
      <select
        aria-label="Видимость"
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.value as StoryEntityVisibility)}
        value={value}
      >
        <option value="assistant-visible">assistant-visible</option>
        <option value="user-visible">user-visible</option>
        <option value="private">private</option>
      </select>
    </label>
  );
}

function SaveFooter({
  disabled,
  formId,
}: {
  readonly disabled: boolean;
  readonly formId: string;
}): JSX.Element {
  return (
    <Button disabled={disabled} form={formId} type="submit" variant="primary">
      <Save aria-hidden="true" size={16} />
      Сохранить
    </Button>
  );
}

function CodexModal({
  children,
  footer,
  labelledBy,
  onClose,
  title,
}: {
  readonly children: ReactNode;
  readonly footer: ReactNode;
  readonly labelledBy: string;
  readonly onClose: () => void;
  readonly title: string;
}): JSX.Element {
  return (
    <ModalBackdrop className={styles.modalBackdrop}>
      <ModalDialog className={styles.modalDialog} labelledBy={labelledBy}>
        <ModalHeader closeLabel="Закрыть" onClose={onClose} title={title} titleId={labelledBy} />
        <ModalBody>{children}</ModalBody>
        <ModalFooter>{footer}</ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}
