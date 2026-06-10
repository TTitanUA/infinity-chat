import type { StoryCharacterAgentsDebug } from '@features/story/story-session-model';

export type StoryCharacterAgentDebugRow = {
  readonly id: string;
  readonly identity: string;
  readonly status: 'ok' | 'error' | 'skipped';
  readonly intent: string | null;
  readonly speech: string | null;
  readonly action: string | null;
  readonly feeling: string | null;
  readonly noticed: string | null;
  readonly imageIntent: string | null;
  readonly psycheSignalCount: number;
  readonly error: string | null;
};

type StoryCharacterAgentDebugRun = StoryCharacterAgentsDebug['runs'][number];
type StoryCharacterAgentDebugIntent = NonNullable<StoryCharacterAgentDebugRun['sanitizedIntent']>;

export function buildStoryCharacterAgentDebugRows(
  characterAgents: StoryCharacterAgentsDebug | null | undefined,
): readonly StoryCharacterAgentDebugRow[] {
  if (!Array.isArray(characterAgents?.runs)) {
    return [];
  }

  return characterAgents.runs.map((run, index) => {
    const sanitizedIntent = run.sanitizedIntent;

    return {
      id: buildId(run, index),
      identity: buildIdentity(run, index),
      status: readStatus(sanitizedIntent?.status) ?? readStatus(run.status) ?? 'skipped',
      intent: readFirstText(
        sanitizedIntent?.intent,
        sanitizedIntent?.publicIntent,
        run.intent,
        run.publicIntent,
      ),
      speech: readFirstText(sanitizedIntent?.line, sanitizedIntent?.speech, run.line, run.speech),
      action: readFirstText(sanitizedIntent?.action, run.action),
      feeling: readFirstText(
        sanitizedIntent?.feeling,
        sanitizedIntent?.visibleEmotion,
        run.feeling,
        run.visibleEmotion,
      ),
      noticed: readFirstText(sanitizedIntent?.noticed, run.noticed),
      imageIntent: formatImageIntent(sanitizedIntent?.imageIntent ?? run.imageIntent ?? null),
      psycheSignalCount: countPsycheSignals(sanitizedIntent, run),
      error: readFirstText(sanitizedIntent?.error, run.error),
    };
  });
}

function buildId(run: StoryCharacterAgentDebugRun, index: number): string {
  const displayName = readFirstText(run.sanitizedIntent?.displayName, run.displayName);
  const runId = readText(run.runId);
  const refSlug = readText(run.refSlug);

  return runId ?? refSlug ?? displayName ?? `agent-${index}`;
}

function buildIdentity(run: StoryCharacterAgentDebugRun, index: number): string {
  const displayName = readFirstText(run.sanitizedIntent?.displayName, run.displayName);
  const refSlug = readText(run.refSlug);
  const runId = readText(run.runId);

  if (displayName && refSlug) {
    return `${displayName} (${refSlug})`;
  }

  return displayName ?? refSlug ?? runId ?? `Agent ${index + 1}`;
}

function formatImageIntent(
  imageIntent: StoryCharacterAgentDebugIntent['imageIntent'] | undefined | null,
): string | null {
  if (!imageIntent) {
    return null;
  }

  const parts = [
    formatImageIntentPart('audience', imageIntent.audience),
    formatImageIntentPart('about', imageIntent.about),
    formatImageIntentPart('shift', imageIntent.desiredShift),
    formatImageIntentPart('method', imageIntent.method),
  ].filter((part): part is string => part !== null);

  return parts.length > 0 ? parts.join('; ') : null;
}

function formatImageIntentPart(label: string, value: unknown): string | null {
  const text = readText(value);

  return text ? `${label} ${text}` : null;
}

function countPsycheSignals(
  sanitizedIntent: StoryCharacterAgentDebugIntent | undefined,
  run: StoryCharacterAgentDebugRun,
): number {
  if (Array.isArray(sanitizedIntent?.psycheSignals)) {
    return sanitizedIntent.psycheSignals.length;
  }

  return Array.isArray(run.psycheSignals) ? run.psycheSignals.length : 0;
}

function readFirstText(...values: readonly unknown[]): string | null {
  for (const value of values) {
    const text = readText(value);

    if (text) {
      return text;
    }
  }

  return null;
}

function readText(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();

  return trimmed.length > 0 ? trimmed : null;
}

function readStatus(value: unknown): StoryCharacterAgentDebugRow['status'] | null {
  return value === 'ok' || value === 'error' || value === 'skipped' ? value : null;
}
