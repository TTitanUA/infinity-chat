import { Archive, Pencil } from 'lucide-react';
import type { JSX } from 'react';
import { useMemo } from 'react';
import { formatStoryEntityRef } from '@shared/story-entity-refs';
import { Badge, EmptyState, IconButton } from '@shared/ui';
import styles from './StoryCodexDrawer.module.css';
import {
  describeStoryCodexEventContext,
  describeStoryCodexRelationContext,
  type StoryCodexCharacterEntity,
  type StoryCodexContextDescriptor,
  type StoryCodexContextTone,
  type StoryCodexEntity,
  type StoryCodexEvent,
  type StoryCodexRelation,
} from './story-codex-drawer-model';

export function CharacterList({
  characters,
  isLoading,
  onArchive,
  onEdit,
}: {
  readonly characters: readonly StoryCodexCharacterEntity[];
  readonly isLoading: boolean;
  readonly onArchive: (entity: StoryCodexCharacterEntity) => void;
  readonly onEdit: (entity: StoryCodexCharacterEntity) => void;
}): JSX.Element {
  if (isLoading) {
    return <EmptyState className={styles.empty} title="Загрузка персонажей" />;
  }

  if (characters.length === 0) {
    return <EmptyState className={styles.empty} title="Персонажей пока нет" />;
  }

  return (
    <ol className={styles.list}>
      {characters.map((entity) => (
        <li className={styles.row} key={entity.id}>
          <div className={styles.rowBody}>
            <div className={styles.rowTitleLine}>
              <h3>{entity.label}</h3>
            </div>
            <p>{entity.summary || 'Описание не задано'}</p>
          </div>
          <div className={styles.rowActions}>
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
      ))}
    </ol>
  );
}

export function EventList({
  events,
  isLoading,
  onArchive,
  onEdit,
  sessionId,
}: {
  readonly events: readonly StoryCodexEvent[];
  readonly isLoading: boolean;
  readonly onArchive: (event: StoryCodexEvent) => void;
  readonly onEdit: (event: StoryCodexEvent) => void;
  readonly sessionId: string | null;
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
              <ContextStatus descriptor={describeStoryCodexEventContext(event, sessionId)} />
            </div>
            <span className={styles.meta}>
              {[
                event.storyTimeOrdinal != null ? `#${event.storyTimeOrdinal}` : null,
                event.storyTime,
                event.sceneKey,
                // Охват знания (0049): мирознаемое событие метки не несёт — это дефолт; суженное
                // подписываем, иначе непонятно, почему его «не помнят» персонажи вне сцены.
                event.reachJson?.all === false
                  ? `знают: ${event.reachJson.holders?.length ?? 0}`
                  : null,
              ]
                .filter(Boolean)
                .join(' · ') || 'Без времени'}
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

export function RelationList({
  entities,
  isLoading,
  onArchive,
  onEdit,
  relations,
}: {
  readonly entities: readonly StoryCodexEntity[];
  readonly isLoading: boolean;
  readonly onArchive: (relation: StoryCodexRelation) => void;
  readonly onEdit: (relation: StoryCodexRelation) => void;
  readonly relations: readonly StoryCodexRelation[];
}): JSX.Element {
  const entitiesById = useMemo(
    () => new Map(entities.map((entity) => [entity.id, entity])),
    [entities],
  );
  const entityNames = useMemo(
    () => new Map(entities.map((entity) => [entity.id, formatStoryEntityRef(entity)])),
    [entities],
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
              <ContextStatus
                descriptor={describeStoryCodexRelationContext(relation, entitiesById)}
              />
            </div>
            <span className={styles.meta}>
              {entityNames.get(relation.sourceEntityId) ?? 'Неизвестная сущность'}
              {' -> '}
              {entityNames.get(relation.targetEntityId) ?? 'Неизвестная сущность'}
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

function ContextStatus({
  descriptor,
}: {
  readonly descriptor: StoryCodexContextDescriptor;
}): JSX.Element {
  const className = [
    styles.contextBadge,
    descriptor.tone === 'muted' ? styles.contextBadgeMuted : null,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <Badge className={className} title={descriptor.description} tone={toBadgeTone(descriptor.tone)}>
      {descriptor.label}
    </Badge>
  );
}

function toBadgeTone(tone: StoryCodexContextTone): 'success' | 'warning' | 'info' {
  if (tone === 'muted') {
    return 'info';
  }

  return tone;
}
