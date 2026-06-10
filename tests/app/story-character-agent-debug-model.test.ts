import { describe, expect, it } from 'vitest';
import { buildStoryCharacterAgentDebugRows } from '@features/story/session/story-character-agent-debug-model';
import type { StoryCharacterAgentsDebug } from '@features/story/story-session-model';

describe('story character agent debug model', () => {
  it('returns no rows when debug data or runs are missing', () => {
    expect(buildStoryCharacterAgentDebugRows(null)).toEqual([]);
    expect(buildStoryCharacterAgentDebugRows(undefined)).toEqual([]);
    expect(
      buildStoryCharacterAgentDebugRows({ runs: null } as unknown as StoryCharacterAgentsDebug),
    ).toEqual([]);
  });

  it('prefers sanitized intent fields over raw and public fallbacks', () => {
    const rows = buildStoryCharacterAgentDebugRows(
      characterAgentsDebug({
        runs: [
          run({
            runId: 'run-anna',
            refSlug: 'CH_ANNA_1',
            displayName: 'Raw Anna',
            status: 'error',
            intent: 'raw intent',
            publicIntent: 'public intent',
            line: 'raw line',
            speech: 'raw speech',
            action: 'raw action',
            feeling: 'raw feeling',
            visibleEmotion: 'raw emotion',
            noticed: 'raw noticed',
            psycheSignals: [psycheSignal()],
            error: 'raw error',
            sanitizedIntent: intent({
              displayName: 'Анна',
              status: 'ok',
              intent: 'sanitized intent',
              line: 'sanitized line',
              speech: 'sanitized speech',
              action: 'sanitized action',
              feeling: 'sanitized feeling',
              visibleEmotion: 'sanitized emotion',
              noticed: 'sanitized noticed',
              psycheSignals: [psycheSignal(), psycheSignal({ summary: 'second signal' })],
              error: 'sanitized error',
            }),
          }),
        ],
      }),
    );

    expect(rows).toEqual([
      {
        id: 'run-anna',
        identity: 'Анна (CH_ANNA_1)',
        status: 'ok',
        intent: 'sanitized intent',
        speech: 'sanitized line',
        action: 'sanitized action',
        feeling: 'sanitized feeling',
        noticed: 'sanitized noticed',
        imageIntent: null,
        psycheSignalCount: 2,
        error: 'sanitized error',
      },
    ]);
  });

  it('uses raw and public fallback fields and normalizes blank strings', () => {
    const rows = buildStoryCharacterAgentDebugRows(
      characterAgentsDebug({
        runs: [
          run({
            runId: '   ',
            refSlug: '  ',
            displayName: '  ',
            status: 'unknown',
            intent: 'raw intent fallback',
            publicIntent: 'public fallback',
            line: ' ',
            speech: 'raw speech',
            action: ' ',
            feeling: ' ',
            visibleEmotion: 'visible concern',
            noticed: '  ',
            error: ' ',
          }),
          run({
            runId: 'run-public',
            intent: ' ',
            publicIntent: 'public fallback',
          }),
        ],
      }),
    );

    expect(rows).toEqual([
      {
        id: 'agent-0',
        identity: 'Agent 1',
        status: 'skipped',
        intent: 'raw intent fallback',
        speech: 'raw speech',
        action: null,
        feeling: 'visible concern',
        noticed: null,
        imageIntent: null,
        psycheSignalCount: 0,
        error: null,
      },
      {
        id: 'run-public',
        identity: 'Анна (CH_ANNA_1)',
        status: 'ok',
        intent: 'public fallback',
        speech: null,
        action: null,
        feeling: null,
        noticed: null,
        imageIntent: null,
        psycheSignalCount: 0,
        error: null,
      },
    ]);
  });

  it('formats identities from sanitized names, ref slugs, run ids, and stable fallbacks', () => {
    const rows = buildStoryCharacterAgentDebugRows(
      characterAgentsDebug({
        runs: [
          run({
            runId: 'run-1',
            refSlug: 'CH_MAX_1',
            sanitizedIntent: intent({ displayName: 'Макс' }),
          }),
          run({
            runId: 'run-2',
            refSlug: 'CH_NORA_1',
            displayName: 'Нора',
          }),
          run({
            runId: 'run-3',
            refSlug: 'CH_ONLY_1',
            displayName: '',
          }),
          run({
            runId: 'run-only',
            refSlug: '',
            displayName: '',
          }),
          run({
            runId: '',
            refSlug: '',
            displayName: 'Display Only',
          }),
          run({
            runId: '',
            refSlug: '',
            displayName: '',
          }),
        ],
      }),
    );

    expect(rows.map((row) => row.id)).toEqual([
      'run-1',
      'run-2',
      'run-3',
      'run-only',
      'Display Only',
      'agent-5',
    ]);
    expect(rows.map((row) => row.identity)).toEqual([
      'Макс (CH_MAX_1)',
      'Нора (CH_NORA_1)',
      'CH_ONLY_1',
      'run-only',
      'Display Only',
      'Agent 6',
    ]);
  });

  it('keeps skipped and error diagnostics readable', () => {
    const rows = buildStoryCharacterAgentDebugRows(
      characterAgentsDebug({
        runs: [
          run({
            runId: 'run-skipped',
            status: 'skipped',
            error: 'No selected agent',
          }),
          run({
            runId: 'run-error',
            status: 'error',
            error: 'Raw fallback parse error',
            sanitizedIntent: intent({
              status: 'error',
              error: ' ',
            }),
          }),
          run({
            runId: 'run-sanitized-error',
            status: 'error',
            error: 'Raw parse error',
            sanitizedIntent: intent({
              status: 'error',
              error: 'Could not parse intent',
            }),
          }),
        ],
      }),
    );

    expect(rows.map(({ status, error }) => ({ status, error }))).toEqual([
      { status: 'skipped', error: 'No selected agent' },
      { status: 'error', error: 'Raw fallback parse error' },
      { status: 'error', error: 'Could not parse intent' },
    ]);
  });

  it('summarizes image intent without exposing entity ids', () => {
    const rows = buildStoryCharacterAgentDebugRows(
      characterAgentsDebug({
        runs: [
          run({
            runId: 'run-image',
            imageIntent: {
              audience: 'the player',
              targetEntityId: 'entity-target-secret',
              about: 'the locked door',
              aboutEntityId: 'entity-about-secret',
              desiredShift: 'seem harmless',
              method: 'smile and lower her voice',
            },
          }),
        ],
      }),
    );

    expect(rows[0]?.imageIntent).toBe(
      'audience the player; about the locked door; shift seem harmless; method smile and lower her voice',
    );
    expect(rows[0]?.imageIntent).not.toContain('entity-target-secret');
    expect(rows[0]?.imageIntent).not.toContain('entity-about-secret');
  });

  it('exports only public row keys and drops private or raw debug metadata', () => {
    const rows = buildStoryCharacterAgentDebugRows(
      characterAgentsDebug({
        runs: [
          run({
            runId: 'run-private',
            refSlug: 'CH_SAFE_1',
            publicIntent: 'Stay readable.',
            privateNotes: 'SECRET_AGENT_NOTE',
            privatePrompt: 'SECRET_PRIVATE_PROMPT',
            rawProviderPrompt: 'SECRET_RAW_PROMPT',
            messages: [{ role: 'system', content: 'SECRET_MESSAGE' }],
            trace: { raw: 'SECRET_TRACE' },
            raw: { metadata: 'SECRET_RAW_METADATA' },
          }),
        ],
      }),
    );

    expect(Object.keys(rows[0] ?? {}).sort()).toEqual(
      [
        'action',
        'error',
        'feeling',
        'id',
        'identity',
        'imageIntent',
        'intent',
        'noticed',
        'psycheSignalCount',
        'speech',
        'status',
      ].sort(),
    );
    expect(JSON.stringify(rows)).not.toContain('privateNotes');
    expect(JSON.stringify(rows)).not.toContain('privatePrompt');
    expect(JSON.stringify(rows)).not.toContain('rawProviderPrompt');
    expect(JSON.stringify(rows)).not.toContain('messages');
    expect(JSON.stringify(rows)).not.toContain('trace');
    expect(JSON.stringify(rows)).not.toContain('SECRET_');
  });
});

function characterAgentsDebug(
  overrides: Partial<StoryCharacterAgentsDebug>,
): StoryCharacterAgentsDebug {
  return {
    runs: [],
    ...overrides,
  } as StoryCharacterAgentsDebug;
}

function run(overrides: Record<string, unknown> = {}): StoryCharacterAgentsDebug['runs'][number] {
  return {
    runId: 'run-1',
    refSlug: 'CH_ANNA_1',
    displayName: 'Анна',
    entityId: 'entity-anna',
    status: 'ok',
    intent: '',
    line: null,
    feeling: null,
    noticed: null,
    imageIntent: null,
    publicIntent: '',
    speech: null,
    action: null,
    visibleEmotion: null,
    publicConstraints: [],
    psycheSignals: [],
    error: null,
    ...overrides,
  } as StoryCharacterAgentsDebug['runs'][number];
}

function intent(
  overrides: Record<string, unknown> = {},
): NonNullable<StoryCharacterAgentsDebug['runs'][number]['sanitizedIntent']> {
  return {
    entityId: 'entity-anna',
    displayName: 'Анна',
    status: 'ok',
    intent: '',
    line: null,
    feeling: null,
    noticed: null,
    imageIntent: null,
    publicIntent: '',
    speech: null,
    action: null,
    visibleEmotion: null,
    publicConstraints: [],
    psycheSignals: [],
    error: null,
    ...overrides,
  };
}

function psycheSignal(overrides: Record<string, unknown> = {}) {
  return {
    targetEntityId: null,
    kind: 'sentiment',
    stateKey: 'default',
    summary: 'uneasy',
    evidence: [],
    confidence: 0.7,
    polarity: -0.2,
    band: null,
    rationale: '',
    ...overrides,
  };
}
