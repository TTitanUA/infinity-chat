import type { IpcResponse, JsonValue } from '@shared/ipc';
import { STORY_AUTHORED_SENTIMENT_STATE_KEY } from '@shared/story-subjective';
import {
  formatStoryEntityRef as formatSharedStoryEntityRef,
  readStoryEntityNameAttribute,
} from '@shared/story-entity-refs';

/**
 * Экран связи редактирует **объективный/нейтральный слой** `story_relations` (живая модель мира,
 * решение 4): тип связи, `reach` (кто знает связь: общеизвестно/канон vs приватный секрет),
 * и summary (единственный текст, что доходит до модели — в пул ретрива каждого NPC). Прежние
 * dynamics/tension/evidence/notes модель не читала — убраны из редактора (старые значения в json
 * сохраняются). Перспектива сторон (как один воспринимает другого) здесь НЕ хранится — это субъектив
 * L2 (holder→target), он копится по ходу игры и виден на экране персонажа (панель «перспективы»).
 * Рантайм-форматтер объективного слоя для ретрива — `@main/story/story-relation-candidates`.
 */

export type StoryEntity = IpcResponse<'storyCodex:listEntities'>[number];
export type StoryRelation = IpcResponse<'storyCodex:listRelations'>[number];
export type StoryRelationHistoryEntry = IpcResponse<'storyCodex:listRelationHistory'>[number];

/**
 * Хронологический показ истории связи (Ф2b): новейшее сверху. Каждый пункт — снимок состояния связи в
 * сцене, что её изменила, со штампом ординала хребта времени (`#N`). Текущее значение — в форме выше;
 * это его прошлые версии вместо клееного блоба.
 */
export function orderRelationHistoryForDisplay(
  entries: readonly StoryRelationHistoryEntry[],
): readonly StoryRelationHistoryEntry[] {
  return [...entries].sort((left, right) => {
    if (left.storyTimeOrdinal !== right.storyTimeOrdinal) {
      return right.storyTimeOrdinal - left.storyTimeOrdinal;
    }

    return right.createdAt.localeCompare(left.createdAt);
  });
}

export function formatRelationHistoryOp(op: StoryRelationHistoryEntry['op']): string {
  return op === 'create' ? 'Создана' : 'Изменена';
}

export function formatRelationHistoryReach(reach: StoryRelationHistoryEntry['reachJson']): string {
  return reach.all ? 'Общеизвестно' : 'Секрет';
}

export type RelationForm = {
  readonly attributes: {
    readonly summary: string;
  };
  readonly relationType: string;
  readonly secret: boolean;
  readonly sourceEntityId: string;
  readonly targetEntityId: string;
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
      summary: getRecordString(attributes, 'summary'),
    },
    relationType: relation.relationType,
    secret: relation.reachJson.all === false,
    sourceEntityId: relation.sourceEntityId,
    targetEntityId: relation.targetEntityId,
  };
}

/**
 * Per-side starting attitude one party holds toward the other (durable L2 sentiment, Ф3). The
 * objective relation row stays shared; this is `holder→target` perspective seeded by the author and
 * persisted via `storyCodex:authorRelationPerspective`. An empty summary clears the baseline.
 */
export type StoryRelationPerspectiveState = IpcResponse<'storyCodex:listEntityPerspectives'>[number];

export type RelationPerspectiveDraft = {
  readonly summary: string;
  readonly band: number | null;
};

export const emptyRelationPerspectiveDraft: RelationPerspectiveDraft = {
  summary: '',
  band: null,
};

export type RelationPerspectiveBandOption = {
  readonly value: number;
  readonly label: string;
};

export const relationPerspectiveBandOptions: readonly RelationPerspectiveBandOption[] = [
  { value: -3, label: 'Враждебно (−3)' },
  { value: -2, label: 'Холодно (−2)' },
  { value: -1, label: 'Настороженно (−1)' },
  { value: 0, label: 'Нейтрально (0)' },
  { value: 1, label: 'Тепло (+1)' },
  { value: 2, label: 'Дружелюбно (+2)' },
  { value: 3, label: 'Очень близко (+3)' },
];

export function createRelationPerspectiveDraft(
  states: readonly StoryRelationPerspectiveState[],
  holderEntityId: string,
  targetEntityId: string,
): RelationPerspectiveDraft {
  const match = states.find(
    (state) =>
      state.kind === 'sentiment' &&
      state.stateKey === STORY_AUTHORED_SENTIMENT_STATE_KEY &&
      state.holderEntityId === holderEntityId &&
      state.targetEntityId === targetEntityId,
  );

  if (match === undefined) {
    return emptyRelationPerspectiveDraft;
  }

  return { summary: match.value.summary, band: match.value.band };
}

export function parseRelationPerspectiveBand(raw: string): number | null {
  if (raw.trim().length === 0) {
    return null;
  }

  const parsed = Number.parseInt(raw, 10);

  return Number.isFinite(parsed) ? Math.max(-3, Math.min(3, parsed)) : null;
}

export function relationPerspectiveDraftsEqual(
  left: RelationPerspectiveDraft,
  right: RelationPerspectiveDraft,
): boolean {
  return left.summary.trim() === right.summary.trim() && left.band === right.band;
}

/**
 * A `holder → target` perspective only makes sense when the HOLDER can hold an attitude. Only
 * characters qualify: they are the NPC agents whose L2 sentiment the runtime reads and whose
 * «Перспективы» panel surfaces it. A place / item / rule / group «feeling» something is nonsense
 * and would be inert + invisible, so its direction is hidden. The target may be any kind — a
 * character can have a starting attitude toward a place, object or rule.
 */
export function canHoldStoryRelationPerspective(kindId: string | undefined): boolean {
  return kindId === 'character';
}

export function createRelationAttributes(
  existingAttributes: JsonValue | undefined,
  form: RelationForm,
): Record<string, JsonValue> {
  const attributes = { ...toRecord(existingAttributes) };

  // Only summary is author-editable now; any legacy dynamics/tension/evidence/notes in the row are
  // preserved untouched (the runtime never read them anyway).
  setStringAttribute(attributes, 'summary', form.attributes.summary);

  return attributes;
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
