import type { IpcResponse, JsonValue } from '@shared/ipc';
import type { StoryEntityVisibility } from '@shared/story-codex';
import {
  formatStoryEntityRef as formatSharedStoryEntityRef,
  readStoryEntityNameAttribute,
} from '@shared/story-entity-refs';

/**
 * Экран связи редактирует **объективный/нейтральный слой** `story_relations` (живая модель мира,
 * решение 4): тип связи, `strength` (объективная авторская база — другая ось, чем живое sentiment),
 * объективные атрибуты (summary/dynamics/tension/evidence/notes), видимость. Перспектива сторон
 * (как один воспринимает другого) здесь НЕ хранится — это субъектив L2 (holder→target, через
 * sentiment/belief), он копится по ходу игры и виден на экране персонажа (панель «перспективы»).
 * Рантайм-форматтер объективного слоя для ретрива — `@main/story/story-relation-candidates`.
 */

export type StoryEntity = IpcResponse<'storyCodex:listEntities'>[number];
export type StoryRelation = IpcResponse<'storyCodex:listRelations'>[number];

export type RelationForm = {
  readonly attributes: {
    readonly dynamics: string;
    readonly evidence: string;
    readonly notes: string;
    readonly summary: string;
    readonly tension: string;
  };
  readonly relationType: string;
  readonly sourceEntityId: string;
  readonly strength: string;
  readonly targetEntityId: string;
  readonly visibility: StoryEntityVisibility;
};

export function formatStoryEntityRef(entity: StoryEntity): string {
  const name = readStoryEntityNameAttribute(entity.attributes);

  return formatSharedStoryEntityRef({
    id: entity.id,
    kindId: entity.kindId,
    label: entity.label,
    ...(name === undefined ? {} : { name }),
    refSlug: entity.refSlug,
  });
}

export function createRelationForm(relation: StoryRelation): RelationForm {
  const attributes = toRecord(relation.attributes);

  return {
    attributes: {
      dynamics: getRecordString(attributes, 'dynamics'),
      evidence: getRecordString(attributes, 'evidence'),
      notes: getRecordString(attributes, 'notes'),
      summary: getRecordString(attributes, 'summary'),
      tension: getRecordString(attributes, 'tension'),
    },
    relationType: relation.relationType,
    sourceEntityId: relation.sourceEntityId,
    strength: String(relation.strength),
    targetEntityId: relation.targetEntityId,
    visibility: relation.visibility,
  };
}

export function createRelationAttributes(
  existingAttributes: JsonValue | undefined,
  form: RelationForm,
): Record<string, JsonValue> {
  const attributes = { ...toRecord(existingAttributes) };

  setStringAttribute(attributes, 'summary', form.attributes.summary);
  setStringAttribute(attributes, 'dynamics', form.attributes.dynamics);
  setStringAttribute(attributes, 'tension', form.attributes.tension);
  setStringAttribute(attributes, 'evidence', form.attributes.evidence);
  setStringAttribute(attributes, 'notes', form.attributes.notes);

  return attributes;
}

export function clampRelationStrength(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.max(-100, Math.min(100, value));
}

export function getRelationSaveErrorMessage(error: unknown): string {
  return getErrorMessage(error, 'Не удалось сохранить связь.');
}

export function getRelationDeleteErrorMessage(error: unknown): string {
  return getErrorMessage(error, 'Не удалось удалить связь.');
}

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function setStringAttribute(
  attributes: Record<string, JsonValue>,
  key: string,
  value: string,
): void {
  const trimmed = value.trim();

  if (trimmed.length === 0) {
    delete attributes[key];
    return;
  }

  attributes[key] = trimmed;
}

function getRecordString(record: Record<string, JsonValue>, key: string): string {
  const value = record[key];

  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (Array.isArray(value)) {
    return value
      .map((item) =>
        typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean'
          ? String(item)
          : '',
      )
      .filter(Boolean)
      .join('; ');
  }

  return '';
}

function toRecord(value: JsonValue | undefined): Record<string, JsonValue> {
  if (!isJsonRecord(value)) {
    return {};
  }

  return { ...value };
}

function isJsonRecord(value: JsonValue | undefined): value is Record<string, JsonValue> {
  return (
    value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value)
  );
}
