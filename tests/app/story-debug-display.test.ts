import { describe, expect, it } from 'vitest';
import type { StoryCharacterAgentPsycheSignal } from '@shared/story-character-intent';
import {
  formatDebugNumber,
  formatDebugValue,
  readCharacterAgentDebugPsycheSignals,
} from '@features/story/session/story-debug-display';
import type { StoryCharacterAgentsDebug } from '@features/story/story-session-model';

function signal(
  overrides: Partial<StoryCharacterAgentPsycheSignal> = {},
): StoryCharacterAgentPsycheSignal {
  return {
    kind: 'sentiment',
    stateKey: 'trust',
    summary: 'Анна доверяет Максу чуть больше.',
    evidence: [],
    confidence: 0.72,
    polarity: 0,
    targetEntityId: null,
    rationale: '',
    band: 1,
    ...overrides,
  };
}

describe('story debug display helpers', () => {
  it('redacts story entity ids when a ref slug is present while preserving unrelated ids', () => {
    const formatted = formatDebugValue({
      physics: {
        entityId: 'physics-body-17',
        label: 'falling cup',
      },
      storyReference: {
        entityId: 'character-anna',
        kindId: 'character',
        label: 'Анна',
        refSlug: 'CH_ANNA_1',
      },
      nested: [
        {
          targetEntityId: 'character-max',
          targetRefSlug: 'CH_MAX_1',
        },
      ],
    });

    expect(formatted).toContain('physics-body-17');
    expect(formatted).toContain('CH_ANNA_1');
    expect(formatted).toContain('CH_MAX_1');
    expect(formatted).not.toContain('character-anna');
    expect(formatted).not.toContain('character-max');
  });

  it('redacts character agent image intent target ids in raw debug display', () => {
    const formatted = formatDebugValue({
      imageIntent: {
        audience: 'viewer',
        targetEntityId: 'character-anna',
        about: 'Анна мягко закрывает напряжение чашкой чая.',
        aboutEntityId: 'character-anna',
        desiredShift: 'warm but guarded',
        method: 'hands near cup, eyes lowered',
      },
    });

    expect(formatted).toContain('viewer');
    expect(formatted).toContain('Анна мягко закрывает напряжение чашкой чая.');
    expect(formatted).toContain('[internal story entity id]');
    expect(formatted).not.toContain('character-anna');
  });

  it('preserves null character agent image intent ids in raw debug display', () => {
    const formatted = formatDebugValue({
      imageIntent: {
        audience: 'self',
        targetEntityId: null,
        about: 'self',
        aboutEntityId: null,
        desiredShift: 'steady',
        method: 'quiet posture',
      },
    });

    expect(formatted).toContain('"targetEntityId": null');
    expect(formatted).toContain('"aboutEntityId": null');
    expect(formatted).not.toContain('[internal story entity id]');
  });

  it('prefers sanitized psyche signals over raw run signals', () => {
    const run: StoryCharacterAgentsDebug['runs'][number] = {
      runId: 'agent-run-1',
      refSlug: 'CH_ANNA_1',
      sanitizedIntent: {
        entityId: 'character-anna',
        displayName: 'Анна',
        status: 'ok',
        intent: 'Понять, почему Макс молчит.',
        line: null,
        feeling: null,
        noticed: null,
        imageIntent: null,
        publicIntent: 'Понять, почему Макс молчит.',
        speech: null,
        action: null,
        visibleEmotion: null,
        publicConstraints: [],
        psycheSignals: [signal({ summary: 'sanitized signal' })],
        error: null,
      },
      psycheSignals: [signal({ summary: 'raw signal' })],
    };

    expect(readCharacterAgentDebugPsycheSignals(run)).toEqual([
      expect.objectContaining({ summary: 'sanitized signal' }),
    ]);
  });

  it('formats debug numbers without noisy trailing zeroes', () => {
    expect(formatDebugNumber(1)).toBe('1');
    expect(formatDebugNumber(0.7)).toBe('0.7');
    expect(formatDebugNumber(0.75)).toBe('0.75');
  });
});
