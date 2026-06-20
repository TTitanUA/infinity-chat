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
