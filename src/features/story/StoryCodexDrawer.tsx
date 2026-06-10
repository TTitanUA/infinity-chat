import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import type { JSX } from 'react';
import { useMemo, useState } from 'react';
import type { IpcRequest } from '@shared/ipc';
import { Button, IconButton, SegmentedControl, StatusChip } from '@shared/ui';
import { CharacterList, EventList, RelationList } from './story-codex-drawer-lists';
import {
  EntityDraftDialog,
  EventDraftDialog,
  RelationDraftDialog,
} from './story-codex-drawer-dialogs';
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
  emptyStoryCodexEntityDraft,
  emptyStoryCodexEventDraft,
  firstPresentStoryCodexError,
  type StoryCodexActiveTab,
  type StoryCodexCharacterEntity,
  type StoryCodexEntityDraft,
  type StoryCodexEvent,
  type StoryCodexEventDraft,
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
  const relationEntitiesQuery = useQuery({
    enabled: activeTab === 'relations',
    queryKey: storyCodexQueryKeys.entities(projectId),
    queryFn: () => window.infinity.storyCodex.listEntities({ projectId }),
  });

  const characters = charactersQuery.data ?? [];
  const agentsByEntityId = useMemo(
    () => new Map((agentsQuery.data ?? []).map((agent) => [agent.entityId, agent])),
    [agentsQuery.data],
  );

  async function invalidateCharacters(): Promise<void> {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: storyCodexQueryKeys.characters(projectId) }),
      queryClient.invalidateQueries({ queryKey: storyCodexQueryKeys.entities(projectId) }),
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
    relationEntitiesQuery.isError ? 'Не удалось загрузить сущности для связей.' : null,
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
          sessionId={sessionId}
        />
      ) : null}
      {activeTab === 'relations' ? (
        <RelationList
          entities={relationEntitiesQuery.data ?? characters}
          isLoading={relationsQuery.isLoading || relationEntitiesQuery.isLoading}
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
