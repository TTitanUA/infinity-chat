import type {
  StoryCompletionAttributeChange,
  StoryCompletionBeliefChange,
  StoryCompletionPhantomChange,
  StoryCompletionRelationChange,
  StoryCompletionReviewPacket,
} from '@shared/story-completion';
import { classifyBeliefVsTruth } from '@shared/story-belief-truth';

/**
 * Per-entity regrouping of the durable scene-completion candidates (Ф5.3). A pure view layer over
 * the existing typed candidate arrays: one group per subject entity, gathering its attribute,
 * relation, L2 (belief/sentiment) and phantom (Ф5: что узнал об атрибуте) changes so the durable
 * channels can be reviewed as "what changed about this character" rather than per-channel. The
 * backend candidate format is unchanged; this only reshapes for the UI.
 */

export type StoryDurableReviewChannel = 'attribute' | 'relation' | 'belief' | 'phantom';

// Truth verdict for a phantom impression against the target's L1 snapshot (phantom-only). Used to
// badge верно/частично/неверно in the durable channel view.
export type StoryDurableVerdict = 'correct' | 'partial' | 'wrong';

export type StoryEntityReviewItem = {
  readonly channel: StoryDurableReviewChannel;
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  readonly decision: 'approved' | 'rejected';
  readonly applied: boolean;
  readonly skipped: boolean;
  // Subject entity (attribute owner / relation source / belief-phantom holder) — kept per item so
  // items can be regrouped by channel without losing who they belong to.
  readonly entityId: string;
  readonly entityLabel: string;
  // Present only for phantom items that carry a truth snapshot.
  readonly verdict?: StoryDurableVerdict;
};

export type StoryEntityReviewGroup = {
  readonly entityId: string;
  readonly label: string;
  readonly items: readonly StoryEntityReviewItem[];
  readonly approvedCount: number;
  readonly totalCount: number;
};

export type StoryDurableChannelGroup = {
  readonly channel: StoryDurableReviewChannel;
  readonly label: string;
  readonly items: readonly StoryEntityReviewItem[];
  readonly approvedCount: number;
  readonly totalCount: number;
};

const channelLabels: Record<StoryDurableReviewChannel, string> = {
  attribute: 'Атрибуты',
  relation: 'Связи',
  belief: 'Мнения',
  phantom: 'Фантомы',
};

export function durableChannelLabel(channel: StoryDurableReviewChannel): string {
  return channelLabels[channel];
}

export type StoryEntityReviewInput = {
  readonly attributeChanges?: StoryCompletionReviewPacket['attributeChanges'];
  readonly relationChanges?: StoryCompletionReviewPacket['relationChanges'];
  readonly beliefChanges?: StoryCompletionReviewPacket['beliefChanges'];
  readonly phantomChanges?: StoryCompletionReviewPacket['phantomChanges'];
};

const channelOrder: Record<StoryDurableReviewChannel, number> = {
  attribute: 0,
  relation: 1,
  belief: 2,
  phantom: 3,
};

type MutableGroup = {
  entityId: string;
  label: string;
  items: StoryEntityReviewItem[];
};

export function buildStoryEntityReviewGroups(
  review: StoryEntityReviewInput,
): StoryEntityReviewGroup[] {
  const groups = new Map<string, MutableGroup>();

  for (const change of review.attributeChanges ?? []) {
    pushItem(groups, change.result.entityId, change.result.entityLabel, attributeItem(change));
  }
  for (const change of review.relationChanges ?? []) {
    pushItem(groups, change.result.sourceEntityId, change.result.sourceLabel, relationItem(change));
  }
  for (const change of review.beliefChanges ?? []) {
    pushItem(groups, change.result.holderEntityId, change.result.holderLabel, beliefItem(change));
  }
  for (const change of review.phantomChanges ?? []) {
    pushItem(groups, change.result.holderEntityId, change.result.holderLabel, phantomItem(change));
  }

  return [...groups.values()]
    .map((group) => ({
      entityId: group.entityId,
      label: group.label,
      items: [...group.items].sort(compareItems),
      approvedCount: group.items.filter((item) => item.decision === 'approved' && !item.skipped)
        .length,
      totalCount: group.items.length,
    }))
    .sort((left, right) => left.label.localeCompare(right.label, 'ru'));
}

export function countStoryEntityReviewApproved(review: StoryEntityReviewInput): number {
  return buildStoryEntityReviewGroups(review).reduce((sum, group) => sum + group.approvedCount, 0);
}

/**
 * Channel-first view of the same durable candidates (P6): one group per channel that actually has
 * items (Атрибуты | Связи | Мнения | Фантомы), ordered by channelOrder, items sorted by subject
 * label then title. Pure regrouping of the existing per-entity items — no data change, so the
 * screen can render channel sub-tabs while keeping each item's decision controls intact.
 */
export function buildStoryDurableChannelGroups(
  review: StoryEntityReviewInput,
): StoryDurableChannelGroup[] {
  const items: StoryEntityReviewItem[] = [
    ...(review.attributeChanges ?? []).map(attributeItem),
    ...(review.relationChanges ?? []).map(relationItem),
    ...(review.beliefChanges ?? []).map(beliefItem),
    ...(review.phantomChanges ?? []).map(phantomItem),
  ];

  const byChannel = new Map<StoryDurableReviewChannel, StoryEntityReviewItem[]>();

  for (const item of items) {
    const bucket = byChannel.get(item.channel);

    if (bucket === undefined) {
      byChannel.set(item.channel, [item]);
    } else {
      bucket.push(item);
    }
  }

  return [...byChannel.entries()]
    .map(([channel, channelItems]) => ({
      channel,
      label: channelLabels[channel],
      items: [...channelItems].sort(compareByEntityThenTitle),
      approvedCount: channelItems.filter((item) => item.decision === 'approved' && !item.skipped)
        .length,
      totalCount: channelItems.length,
    }))
    .sort((left, right) => channelOrder[left.channel] - channelOrder[right.channel]);
}

function attributeItem(change: StoryCompletionAttributeChange): StoryEntityReviewItem {
  const prior = change.existingAttributeValue;
  const visibility = change.result.visibility === 'private' ? ' · скрытый' : '';

  return {
    channel: 'attribute',
    id: change.id,
    title: `Атрибут: ${change.result.attributeKey}`,
    detail: `${prior === null || prior.length === 0 ? '' : `${prior} → `}${change.result.value}${visibility}`,
    decision: change.decision,
    applied: change.appliedEntityId !== undefined,
    skipped: change.action === 'skip',
    entityId: change.result.entityId,
    entityLabel: change.result.entityLabel,
  };
}

function relationItem(change: StoryCompletionRelationChange): StoryEntityReviewItem {
  // Fix 11 (00plans/story-fixes-plan.md): раньше карточка показывала только тип-слово («союзник») —
  // суть связи (note: «Лика ищет встречи обсудить ритм маяка») терялась. Дописываем note в detail.
  const note = change.result.note.trim();

  return {
    channel: 'relation',
    id: change.id,
    title: `Связь → ${change.result.targetLabel}`,
    detail: note.length > 0 ? `${change.result.relationType} — ${note}` : change.result.relationType,
    decision: change.decision,
    applied: change.appliedRelationId !== undefined,
    skipped: change.action === 'skip',
    entityId: change.result.sourceEntityId,
    entityLabel: change.result.sourceLabel,
  };
}

function beliefItem(change: StoryCompletionBeliefChange): StoryEntityReviewItem {
  const kindLabel = change.result.kind === 'sentiment' ? 'Чувство' : 'Мнение';

  return {
    channel: 'belief',
    id: change.id,
    title: `${kindLabel} о ${change.result.targetLabel}`,
    detail: change.result.summary,
    decision: change.decision,
    applied: change.appliedStateId !== undefined,
    skipped: change.action === 'skip',
    entityId: change.result.holderEntityId,
    entityLabel: change.result.holderLabel,
  };
}

function phantomItem(change: StoryCompletionPhantomChange): StoryEntityReviewItem {
  if (change.result.subjectKind === 'proposition') {
    return propositionPhantomItem(change);
  }

  const attribute =
    change.result.attributeLabel.trim().length > 0
      ? change.result.attributeLabel.trim()
      : change.result.attributeKey;
  const verdict = describePhantomVerdict(change);
  const verdictValue = classifyPhantomVerdict(change);

  return {
    channel: 'phantom',
    id: change.id,
    title: `Узнал: ${change.result.targetLabel} · ${attribute}`,
    detail: `${change.result.summary}${verdict}`,
    decision: change.decision,
    applied: change.appliedStateId !== undefined,
    skipped: change.action === 'skip',
    entityId: change.result.holderEntityId,
    entityLabel: change.result.holderLabel,
    ...(verdictValue === undefined ? {} : { verdict: verdictValue }),
  };
}

// Фантом-убеждение о событии/причине (нет target/attributeKey/truthValue — не строим вердикт
// верно/неверно, у убеждения о событии нет L1-снимка правды для сравнения). Заголовок несёт
// пометку «убеждение о событии», чтобы визуально не путать с фантомом-атрибутом.
function propositionPhantomItem(change: StoryCompletionPhantomChange): StoryEntityReviewItem {
  const note = change.result.note.trim();

  return {
    channel: 'phantom',
    id: change.id,
    title: 'Убеждение о событии',
    detail: `${change.result.holderLabel} убеждён: ${change.result.summary}${note.length === 0 ? '' : ` (${note})`}`,
    decision: change.decision,
    applied: change.appliedStateId !== undefined,
    skipped: change.action === 'skip',
    entityId: change.result.holderEntityId,
    entityLabel: change.result.holderLabel,
  };
}

// Вердикт фантома против снимка правды (truthValue), не загружая сущности: фантом может быть ложным
// (решение 2b) — автор сразу видит «(неверно)» и решает, оставить интригу или поправить.
// Возвращает структурный вердикт для бейджа, либо undefined когда правды нет / связь не установлена.
function classifyPhantomVerdict(change: StoryCompletionPhantomChange): StoryDurableVerdict | undefined {
  const truth = change.result.truthValue.trim();

  if (truth.length === 0) {
    return undefined;
  }

  const verdict = classifyBeliefVsTruth(
    {
      aboutAttribute: change.result.attributeKey,
      summary: change.result.summary,
      confidence: change.result.confidence,
    },
    { attributes: { [change.result.attributeKey]: truth } },
  );

  if (verdict === 'correct' || verdict === 'wrong' || verdict === 'partial') {
    return verdict;
  }

  return undefined;
}

function describePhantomVerdict(change: StoryCompletionPhantomChange): string {
  const truth = change.result.truthValue.trim();
  const verdict = classifyPhantomVerdict(change);

  if (verdict === 'correct') {
    return ' · верно';
  }

  if (verdict === 'wrong') {
    return ` · неверно (правда: ${truth})`;
  }

  if (verdict === 'partial') {
    return ` · частично (правда: ${truth})`;
  }

  return '';
}

function pushItem(
  groups: Map<string, MutableGroup>,
  entityId: string,
  label: string,
  item: StoryEntityReviewItem,
): void {
  const existing = groups.get(entityId);

  if (existing === undefined) {
    groups.set(entityId, { entityId, label: label.trim() || entityId, items: [item] });
    return;
  }

  if (existing.label.length === 0 && label.trim().length > 0) {
    existing.label = label.trim();
  }

  existing.items.push(item);
}

function compareItems(left: StoryEntityReviewItem, right: StoryEntityReviewItem): number {
  if (left.channel !== right.channel) {
    return channelOrder[left.channel] - channelOrder[right.channel];
  }

  return left.title.localeCompare(right.title, 'ru');
}

// Within a single channel: subject entity first, then title.
function compareByEntityThenTitle(
  left: StoryEntityReviewItem,
  right: StoryEntityReviewItem,
): number {
  const byEntity = left.entityLabel.localeCompare(right.entityLabel, 'ru');

  return byEntity !== 0 ? byEntity : left.title.localeCompare(right.title, 'ru');
}
