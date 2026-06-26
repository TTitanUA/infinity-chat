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

export type StoryEntityReviewItem = {
  readonly channel: StoryDurableReviewChannel;
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  readonly decision: 'approved' | 'rejected';
  readonly applied: boolean;
  readonly skipped: boolean;
};

export type StoryEntityReviewGroup = {
  readonly entityId: string;
  readonly label: string;
  readonly items: readonly StoryEntityReviewItem[];
  readonly approvedCount: number;
  readonly totalCount: number;
};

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
  };
}

function relationItem(change: StoryCompletionRelationChange): StoryEntityReviewItem {
  return {
    channel: 'relation',
    id: change.id,
    title: `Связь → ${change.result.targetLabel}`,
    detail: change.result.relationType,
    decision: change.decision,
    applied: change.appliedRelationId !== undefined,
    skipped: change.action === 'skip',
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
  };
}

function phantomItem(change: StoryCompletionPhantomChange): StoryEntityReviewItem {
  const attribute =
    change.result.attributeLabel.trim().length > 0
      ? change.result.attributeLabel.trim()
      : change.result.attributeKey;
  const verdict = describePhantomVerdict(change);

  return {
    channel: 'phantom',
    id: change.id,
    title: `Узнал: ${change.result.targetLabel} · ${attribute}`,
    detail: `${change.result.summary}${verdict}`,
    decision: change.decision,
    applied: change.appliedStateId !== undefined,
    skipped: change.action === 'skip',
  };
}

// Вердикт фантома против снимка правды (truthValue), не загружая сущности: фантом может быть ложным
// (решение 2b) — автор сразу видит «(неверно)» и решает, оставить интригу или поправить.
function describePhantomVerdict(change: StoryCompletionPhantomChange): string {
  const truth = change.result.truthValue.trim();

  if (truth.length === 0) {
    return '';
  }

  const verdict = classifyBeliefVsTruth(
    {
      aboutAttribute: change.result.attributeKey,
      summary: change.result.summary,
      confidence: change.result.confidence,
    },
    { attributes: { [change.result.attributeKey]: truth } },
  );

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
