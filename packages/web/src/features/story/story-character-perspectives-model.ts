import type { IpcResponse } from '@shared/ipc';
import {
  classifyBeliefVsTruth,
  type StoryBeliefTruthVerdict,
} from '@shared/story-belief-truth';

/**
 * Renderer model for the entity "perspectives" view (living-world Ф2.5): two read-only panels
 * built from durable L2 — "how others see me" (states targeting this entity) and "how I see
 * others" (states this entity holds). Belief/phantom entries pinned to an attribute are badged
 * correct/wrong/partial against the truth via the shared pure classifier.
 */

export type PerspectiveState = IpcResponse<'storyCodex:listEntityPerspectives'>[number];
export type PerspectiveEntity = {
  readonly id: string;
  readonly label: string;
  readonly attributes?: unknown;
};

export type StoryPerspectiveEntry = {
  readonly stateId: string;
  readonly otherEntityId: string;
  readonly otherLabel: string;
  readonly kind: PerspectiveState['kind'];
  readonly summary: string;
  readonly confidence: number;
  readonly aboutAttribute: string | null;
  readonly verdict: StoryBeliefTruthVerdict;
  // Только для kind==='sentiment' (band-контрол инлайн-редактора карточки на вики) — опционален
  // (не undefined в реальных данных buildStoryCharacterPerspectives, но необязателен здесь, чтобы
  // существующие фикстуры/тесты, собранные до Ф-perspectives-crud, не ломались на недостающем поле).
  readonly band?: number | null;
};

export type StoryPerspectiveGroup = {
  readonly entityId: string;
  readonly label: string;
  readonly entries: readonly StoryPerspectiveEntry[];
};

export type StoryCharacterPerspectives = {
  /** How others see this entity: states where target = this entity (grouped by holder). */
  readonly asTarget: readonly StoryPerspectiveGroup[];
  /** How this entity sees others: states where holder = this entity (grouped by target). */
  readonly asHolder: readonly StoryPerspectiveGroup[];
};

export function buildStoryCharacterPerspectives(input: {
  readonly entityId: string;
  readonly states: readonly PerspectiveState[];
  readonly entities: readonly PerspectiveEntity[];
}): StoryCharacterPerspectives {
  const entityById = new Map(input.entities.map((entity) => [entity.id, entity]));
  const labelOf = (id: string): string => entityById.get(id)?.label ?? id;
  const attributesOf = (id: string): Readonly<Record<string, unknown>> | null =>
    asRecord(entityById.get(id)?.attributes);

  const asTarget = new Map<string, StoryPerspectiveEntry[]>();
  const asHolder = new Map<string, StoryPerspectiveEntry[]>();

  for (const state of input.states) {
    const isAboutSelf = state.targetEntityId === input.entityId;
    const isHeldBySelf = state.holderEntityId === input.entityId;

    if (isAboutSelf && state.holderEntityId !== input.entityId) {
      // Висячая ссылка на удалённую сущность (id нет в кодексе) — не показываем сырой UUID, дропаем.
      if (!entityById.has(state.holderEntityId)) {
        continue;
      }

      // How others see me — classify the holder's belief against MY attributes.
      pushEntry(asTarget, state.holderEntityId, {
        stateId: state.id,
        otherEntityId: state.holderEntityId,
        otherLabel: labelOf(state.holderEntityId),
        kind: state.kind,
        summary: state.value.summary,
        confidence: state.value.confidence,
        aboutAttribute: state.value.aboutAttribute,
        verdict: verdictFor(state, attributesOf(input.entityId)),
        band: state.value.band,
      });
      continue;
    }

    if (
      isHeldBySelf &&
      state.targetEntityId !== null &&
      state.targetEntityId !== input.entityId &&
      // Дроп висячих ссылок на удалённые сущности — иначе в панель лезет сырой UUID.
      entityById.has(state.targetEntityId)
    ) {
      // How I see others — classify my belief against the TARGET's attributes.
      pushEntry(asHolder, state.targetEntityId, {
        stateId: state.id,
        otherEntityId: state.targetEntityId,
        otherLabel: labelOf(state.targetEntityId),
        kind: state.kind,
        summary: state.value.summary,
        confidence: state.value.confidence,
        aboutAttribute: state.value.aboutAttribute,
        verdict: verdictFor(state, attributesOf(state.targetEntityId)),
        band: state.value.band,
      });
    }
  }

  return {
    asTarget: toGroups(asTarget, labelOf),
    asHolder: toGroups(asHolder, labelOf),
  };
}

function verdictFor(
  state: PerspectiveState,
  targetAttributes: Readonly<Record<string, unknown>> | null,
): StoryBeliefTruthVerdict {
  if (state.kind !== 'belief' && state.kind !== 'phantom') {
    return 'unlinked';
  }

  return classifyBeliefVsTruth(
    {
      aboutAttribute: state.value.aboutAttribute,
      summary: state.value.summary,
      confidence: state.value.confidence,
    },
    { attributes: targetAttributes },
  );
}

function pushEntry(
  groups: Map<string, StoryPerspectiveEntry[]>,
  key: string,
  entry: StoryPerspectiveEntry,
): void {
  const existing = groups.get(key);

  if (existing === undefined) {
    groups.set(key, [entry]);
    return;
  }

  existing.push(entry);
}

function toGroups(
  groups: Map<string, StoryPerspectiveEntry[]>,
  labelOf: (id: string) => string,
): StoryPerspectiveGroup[] {
  return [...groups.entries()]
    .map(([entityId, entries]) => ({ entityId, label: labelOf(entityId), entries }))
    .sort((left, right) => left.label.localeCompare(right.label));
}

function asRecord(value: unknown): Readonly<Record<string, unknown>> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : null;
}

export function describeStoryPerspectiveVerdict(verdict: StoryBeliefTruthVerdict): string {
  if (verdict === 'correct') {
    return 'верно';
  }

  if (verdict === 'wrong') {
    return 'неверно';
  }

  if (verdict === 'partial') {
    return 'частично';
  }

  return 'без привязки';
}

/* ------------------------------------------------------------------ */
/* «+ Перспектива» — диалог создания (через существующие author* каналы)  */
/* ------------------------------------------------------------------ */

/**
 * Вид новой перспективы — фантом руками не создаётся (продукт игры), поэтому диалог знает только
 * два вида, по одному на существующий author* канал (ТЗ раздел 5): 'sentiment' зовёт
 * authorRelationPerspective (band/warmth), 'belief' зовёт authorCharacterBelief (confidence +
 * опциональный aboutAttribute).
 */
export type PerspectiveCreateKind = 'sentiment' | 'belief';

/**
 * Направление относительно ТЕКУЩЕЙ сущности страницы вики: 'holder' — «текущая сущность видит
 * другую» (currentEntity = holder, otherEntity = target); 'target' — «другая сторона видит
 * текущую» (otherEntity = holder, currentEntity = target).
 */
export type PerspectiveDirection = 'holder' | 'target';

export type PerspectiveCreateDraft = {
  readonly kind: PerspectiveCreateKind;
  readonly direction: PerspectiveDirection;
  readonly otherEntityId: string;
  readonly summary: string;
  readonly band: number | null;
  readonly confidence: number;
  readonly aboutAttribute: string | null;
};

export const DEFAULT_PERSPECTIVE_BELIEF_CONFIDENCE = 0.6;

/**
 * Дефолтный черновик диалога «+ Перспектива»: kind=sentiment, direction=holder (текущая сущность
 * видит другую — самый частый кейс, симметричен «+ Связь» — source тоже текущая сущность),
 * otherEntityId — первая ДРУГАЯ сущность из переданного списка (та же логика первого валидного
 * выбора, что и createStoryCodexRelationDraft).
 */
export function createPerspectiveDraft(
  otherEntities: readonly { readonly id: string }[],
): PerspectiveCreateDraft {
  return {
    kind: 'sentiment',
    direction: 'holder',
    otherEntityId: otherEntities[0]?.id ?? '',
    summary: '',
    band: null,
    confidence: DEFAULT_PERSPECTIVE_BELIEF_CONFIDENCE,
    aboutAttribute: null,
  };
}

export type PerspectiveCreateSaveInput =
  | {
      readonly channel: 'authorRelationPerspective';
      readonly input: {
        readonly projectId: string;
        readonly holderEntityId: string;
        readonly targetEntityId: string;
        readonly summary: string;
        readonly band: number | null;
      };
    }
  | {
      readonly channel: 'authorCharacterBelief';
      readonly input: {
        readonly projectId: string;
        readonly holderEntityId: string;
        readonly targetEntityId: string;
        readonly summary: string;
        readonly confidence: number;
        readonly aboutAttribute: string | null;
      };
    };

/**
 * Строит payload вызова одного из двух существующих author* каналов из черновика диалога.
 * Возвращает null при невалидном черновике (summary пуст, другая сторона не выбрана/совпадает с
 * текущей) — тот же паттерн, что buildStoryCodexRelationSaveInput.
 */
export function buildPerspectiveCreateSaveInput(
  projectId: string,
  currentEntityId: string,
  draft: PerspectiveCreateDraft,
): PerspectiveCreateSaveInput | null {
  const summary = draft.summary.trim();

  if (summary.length === 0 || draft.otherEntityId.length === 0) {
    return null;
  }

  if (draft.otherEntityId === currentEntityId) {
    return null;
  }

  const holderEntityId = draft.direction === 'holder' ? currentEntityId : draft.otherEntityId;
  const targetEntityId = draft.direction === 'holder' ? draft.otherEntityId : currentEntityId;

  if (draft.kind === 'sentiment') {
    return {
      channel: 'authorRelationPerspective',
      input: { projectId, holderEntityId, targetEntityId, summary, band: draft.band },
    };
  }

  return {
    channel: 'authorCharacterBelief',
    input: {
      projectId,
      holderEntityId,
      targetEntityId,
      summary,
      confidence: draft.confidence,
      aboutAttribute: draft.aboutAttribute,
    },
  };
}

export function describeStoryPerspectiveCreateKind(kind: PerspectiveCreateKind): string {
  return kind === 'sentiment' ? 'Отношение (симпатия/warmth)' : 'Убеждение (что один думает о другом)';
}

/* ------------------------------------------------------------------ */
/* Инлайн-редактор карточки перспективы (правка/удаление по id)          */
/* ------------------------------------------------------------------ */

/** kind===sentiment правит band (тепло); belief/phantom/desiredImage правят confidence. */
export function isStorySentimentPerspectiveKind(kind: PerspectiveState['kind']): boolean {
  return kind === 'sentiment';
}

export type PerspectiveEditSaveInput = {
  readonly projectId: string;
  readonly stateId: string;
  readonly summary: string;
  readonly confidence?: number;
  readonly band?: number | null;
};

/**
 * Payload для storyCodex:updateEntityPerspective из состояния инлайн-редактора карточки: sentiment
 * несёт band, прочие durable kind несут confidence — никогда оба сразу (симметрично серверному
 * buildUpdatedStoryPerspectiveValue, который игнорирует чужую для kind ось).
 */
export function buildPerspectiveEditSaveInput(input: {
  readonly projectId: string;
  readonly stateId: string;
  readonly kind: PerspectiveState['kind'];
  readonly summary: string;
  readonly confidence: number;
  readonly band: number | null;
}): PerspectiveEditSaveInput {
  const { band, confidence, kind, projectId, stateId, summary } = input;

  return isStorySentimentPerspectiveKind(kind)
    ? { projectId, stateId, summary: summary.trim(), band }
    : { projectId, stateId, summary: summary.trim(), confidence };
}
