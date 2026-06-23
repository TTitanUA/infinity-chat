import {
  deriveStorySceneGoalId,
  type StorySceneConditionDelta,
  type StorySceneGoalDelta,
  type StoryScenePersistedPerceptionLogEntry,
  type StoryScenePosition,
} from '@shared/story-state';

/**
 * Pure builders for the GM panel (Ф4.4): each editor action maps to a minimal scene-edit payload
 * (positions / conditionDeltas / goalDeltas) consumed by the storyScenes:applyGmStateEdit IPC, plus
 * the truthful default for a manual reveal. The component supplies projectId/sessionId around these.
 *
 * Goal ids go through the SHARED deriveStorySceneGoalId so a GM-added goal matches what 9a derives
 * (and what the scene-prep seed used) — close-by-id then lines up across all three writers.
 */

export type GmSceneEdit = {
  // Ручная замена состава «в кадре» целиком (пульт сцены: тумблер присутствия).
  readonly present?: readonly string[];
  readonly positions?: readonly StoryScenePosition[];
  readonly conditionDeltas?: readonly StorySceneConditionDelta[];
  readonly goalDeltas?: readonly StorySceneGoalDelta[];
  // Ручная замена окна восприятия по владельцу (пульт сцены: edit/delete/pin записей).
  readonly perceptionReplace?: Readonly<
    Record<string, readonly StoryScenePersistedPerceptionLogEntry[]>
  >;
};

export function gmSetPositionEdit(entityId: string, where: string, pose: string): GmSceneEdit {
  const trimmedWhere = where.trim();
  const trimmedPose = pose.trim();

  return {
    positions: [
      {
        entityId,
        where: trimmedWhere,
        ...(trimmedPose.length > 0 ? { pose: trimmedPose } : {}),
      },
    ],
  };
}

export function gmAddConditionEdit(entityId: string, tag: string, severity: string): GmSceneEdit {
  const trimmedSeverity = severity.trim();

  return {
    conditionDeltas: [
      {
        entityId,
        op: 'add',
        tag: tag.trim(),
        since: 0,
        ...(trimmedSeverity.length > 0 ? { severity: trimmedSeverity } : {}),
      },
    ],
  };
}

export function gmClearConditionEdit(entityId: string, tag: string): GmSceneEdit {
  return { conditionDeltas: [{ entityId, op: 'clear', tag: tag.trim() }] };
}

export function gmAddGoalEdit(entityId: string, text: string): GmSceneEdit {
  const trimmed = text.trim();

  return {
    goalDeltas: [{ entityId, op: 'add', id: deriveStorySceneGoalId(trimmed), text: trimmed, since: 0 }],
  };
}

export function gmCloseGoalEdit(entityId: string, goalId: string): GmSceneEdit {
  return { goalDeltas: [{ entityId, op: 'close', id: goalId }] };
}

/**
 * Truthful default for a reveal: the target's current L1 attribute value as a string (the GM can
 * then edit the text to plant a lie). Unknown/empty attributes yield ''.
 */
export function gmRevealDefaultValue(
  attributes: Readonly<Record<string, unknown>> | undefined,
  attributeKey: string,
): string {
  const value = attributes?.[attributeKey];

  if (value === undefined || value === null) {
    return '';
  }

  if (Array.isArray(value)) {
    return value.map((entry) => formatGmScalar(entry)).filter((entry) => entry.length > 0).join(', ');
  }

  return formatGmScalar(value);
}

function formatGmScalar(value: unknown): string {
  if (typeof value === 'string') {
    return value.trim();
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  return '';
}
