import type { StoryCharacterAgentPsycheSignal } from '@shared/story-character-intent';
import type { StoryCharacterAgentsDebug } from '../story-session-model';

export function readCharacterAgentDebugPsycheSignals(
  run: StoryCharacterAgentsDebug['runs'][number],
): readonly StoryCharacterAgentPsycheSignal[] {
  if (run.sanitizedIntent?.psycheSignals && run.sanitizedIntent.psycheSignals.length > 0) {
    return run.sanitizedIntent.psycheSignals;
  }

  return run.psycheSignals ?? [];
}

export function formatDebugValue(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }

  return JSON.stringify(sanitizeDebugValueForDisplay(value), null, 2) ?? '';
}

export function formatDebugNumber(value: number): string {
  return Number.isInteger(value) ? value.toFixed(0) : value.toFixed(2).replace(/0+$/u, '');
}

export function sanitizeDebugValueForDisplay(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeDebugValueForDisplay(item));
  }

  if (!isRecord(value)) {
    return value;
  }

  const sanitized: Record<string, unknown> = {};

  Object.entries(value).forEach(([key, item]) => {
    if (
      item !== null &&
      storyEntityIdDebugFields.has(key) &&
      shouldRedactDebugStoryEntityId(value, key)
    ) {
      sanitized[key] = readDebugStoryEntityRefSlug(value, key) ?? '[internal story entity id]';
      return;
    }

    sanitized[key] = sanitizeDebugValueForDisplay(item);
  });

  return sanitized;
}

const storyEntityIdDebugFields = new Set([
  'entityId',
  'holderEntityId',
  'sourceEntityId',
  'targetEntityId',
  'aboutEntityId',
  'playerRoleEntityId',
]);

const storyEntityRefSlugDebugFields: Readonly<Record<string, readonly string[]>> = {
  entityId: ['refSlug'],
  holderEntityId: ['holderRefSlug', 'refSlug'],
  sourceEntityId: ['sourceRefSlug', 'refSlug'],
  targetEntityId: ['targetRefSlug', 'refSlug'],
  aboutEntityId: ['aboutRefSlug', 'refSlug'],
  playerRoleEntityId: ['playerRoleRefSlug', 'refSlug'],
};

function shouldRedactDebugStoryEntityId(record: Record<string, unknown>, field: string): boolean {
  return (
    hasDebugStoryEntityRefSlugSibling(record, field) ||
    isDebugStoryEntityReferenceShape(record) ||
    isCharacterAgentIntentDebugShape(record) ||
    isCharacterAgentImageIntentDebugShape(record)
  );
}

function hasDebugStoryEntityRefSlugSibling(
  record: Record<string, unknown>,
  field: string,
): boolean {
  const refSlugFields = storyEntityRefSlugDebugFields[field] ?? [];

  return refSlugFields.some((refSlugField) => refSlugField in record);
}

function isDebugStoryEntityReferenceShape(record: Record<string, unknown>): boolean {
  return (
    'entityId' in record &&
    'kindId' in record &&
    ('label' in record || 'name' in record || 'summary' in record)
  );
}

function isCharacterAgentIntentDebugShape(record: Record<string, unknown>): boolean {
  return (
    'entityId' in record &&
    'displayName' in record &&
    ('intent' in record || 'publicIntent' in record || 'psycheSignals' in record)
  );
}

function isCharacterAgentImageIntentDebugShape(record: Record<string, unknown>): boolean {
  return (
    ('targetEntityId' in record || 'aboutEntityId' in record) &&
    ('audience' in record || 'about' in record || 'desiredShift' in record || 'method' in record)
  );
}

function readDebugStoryEntityRefSlug(
  record: Record<string, unknown>,
  field: string,
): string | null {
  const refSlugFields = storyEntityRefSlugDebugFields[field] ?? [];

  for (const refSlugField of refSlugFields) {
    const refSlug = record[refSlugField];

    if (typeof refSlug === 'string' && refSlug.trim().length > 0) {
      return refSlug;
    }
  }

  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
