// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  buildStoryNpcFocusByHolder,
  buildStorySubjectiveContextByHolder,
  formatStorySubjectiveContextBlock,
} from '@main/story/story-subjective-context';
import type { StorySubjectiveStateRow } from '@main/db/schema';
import type { StoryRuntimeEntityRef } from '@main/story/story-runtime-context';
import type { StorySubjectiveKind, StorySubjectiveValue } from '@shared/story-subjective';

const storyEntityRefs: StoryRuntimeEntityRef[] = [
  { id: 'actor-a', kindId: 'character', label: 'Ari', refSlug: 'CH_ARI_1' },
  { id: 'actor-b', kindId: 'character', label: 'Bea', refSlug: 'CH_BEA_1' },
  { id: 'actor-c', kindId: 'character', label: 'Cal', refSlug: 'CH_CAL_1' },
  { id: 'absent-d', kindId: 'character', label: 'Dina', refSlug: 'CH_DINA_1' },
];

describe('story subjective context formatting', () => {
  it('formats only the requested holder rows into subjective sections for present targets', () => {
    const blocks = buildStorySubjectiveContextByHolder({
      holderEntityIds: ['actor-a', 'actor-b'],
      presentEntityIds: ['actor-a', 'actor-b', 'actor-c'],
      rows: [
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: null,
          kind: 'currentThought',
          stateKey: 'active-thought',
          summary: 'needs to keep the conversation gentle',
        }),
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: 'actor-b',
          kind: 'desiredImage',
          stateKey: 'calm-mask',
          summary: 'wants Bea to read her as calm, not relieved',
        }),
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: null,
          kind: 'drive',
          stateKey: 'default',
          summary: 'wants to keep control of the negotiation',
        }),
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: 'actor-b',
          kind: 'sentiment',
          stateKey: 'toward-bea',
          summary: 'trusts Bea with the map',
        }),
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: 'actor-c',
          kind: 'belief',
          stateKey: 'cal-knows',
          summary: 'believes Cal knows where the spare key is hidden',
        }),
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: 'actor-b',
          kind: 'phantom',
          stateKey: 'bea-shadow',
          summary: 'imagines Bea is measuring every hesitation',
        }),
        stateRow({
          holderEntityId: 'actor-b',
          targetEntityId: 'actor-a',
          kind: 'phantom',
          stateKey: 'ari-shadow',
          summary: 'imagines Ari is judging every pause',
        }),
      ],
      storyEntityRefs,
    });

    expect(blocks.get('actor-a')).toBe(
      [
        'Субъективный контекст персонажа:',
        'Текущая скрытая мысль:',
        '- [active-thought, confidence 0.82, polarity +0.4, band +1]: needs to keep the conversation gentle',
        '  evidence: from prior turn',
        'Драйв / мотивация:',
        '- [default, confidence 0.82, polarity +0.4, band +1]: wants to keep control of the negotiation',
        '  evidence: from prior turn',
        'Желаемый образ / управление образом:',
        '- к Bea (CH_BEA_1) [calm-mask, confidence 0.82, polarity +0.4, band +1]: wants Bea to read her as calm, not relieved',
        '  evidence: from prior turn',
        'Фантомы / воспринимаемые образы:',
        '- к Bea (CH_BEA_1) [bea-shadow, confidence 0.82, polarity +0.4, band +1]: imagines Bea is measuring every hesitation',
        '  evidence: from prior turn',
        'Убеждения:',
        '- к Cal (CH_CAL_1) [cal-knows, confidence 0.82, polarity +0.4, band +1]: believes Cal knows where the spare key is hidden',
        '  evidence: from prior turn',
        'Чувства:',
        '- к Bea (CH_BEA_1) [toward-bea, confidence 0.82, polarity +0.4, band +1]: trusts Bea with the map',
        '  evidence: from prior turn',
      ].join('\n'),
    );
    expect(blocks.get('actor-a')).not.toContain('imagines Ari is judging');
    expect(blocks.get('actor-b')).toContain('Фантомы / воспринимаемые образы:');
    expect(blocks.get('actor-b')).toContain('к Ari (CH_ARI_1)');
  });

  it('renders only self default drive for the holder and rejects directed drive rows', () => {
    const block = formatStorySubjectiveContextBlock({
      holderEntityId: 'actor-a',
      presentEntityIds: ['actor-a', 'actor-b'],
      rows: [
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: null,
          kind: 'drive',
          stateKey: 'default',
          summary: 'wants to keep the truce intact',
        }),
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: 'actor-a',
          kind: 'drive',
          stateKey: 'self-directed-drive',
          summary: 'this directed self drive should not appear',
        }),
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: 'actor-b',
          kind: 'drive',
          stateKey: 'directed-drive',
          summary: 'this directed drive should not leak',
        }),
        stateRow({
          holderEntityId: 'actor-b',
          targetEntityId: null,
          kind: 'drive',
          stateKey: 'default',
          summary: 'Bea wants to steer the scene away from Ari',
        }),
      ],
      storyEntityRefs,
    });

    expect(block).toBe(
      [
        'Субъективный контекст персонажа:',
        'Драйв / мотивация:',
        '- [default, confidence 0.82, polarity +0.4, band +1]: wants to keep the truce intact',
        '  evidence: from prior turn',
      ].join('\n'),
    );
    expect(block).not.toContain('directed self drive');
    expect(block).not.toContain('directed drive should not leak');
    expect(block).not.toContain('Bea wants to steer');
  });

  it('uses narrative character names when formatting directed subjective targets', () => {
    const block = formatStorySubjectiveContextBlock({
      holderEntityId: 'actor-a',
      presentEntityIds: ['actor-a', 'actor-b'],
      rows: [
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: 'actor-b',
          kind: 'sentiment',
          stateKey: 'toward-sister',
          summary: 'злится, но хочет оставаться рядом',
        }),
      ],
      storyEntityRefs: [
        {
          id: 'actor-a',
          kindId: 'character',
          label: 'Протагонист',
          name: 'Артем',
          refSlug: 'CH_PROTAGONIST_1',
        },
        {
          id: 'actor-b',
          kindId: 'character',
          label: 'Сестра',
          name: 'Алина',
          refSlug: 'CH_SESTRA_1',
        },
      ],
    });

    expect(block).toContain('к Алина (роль: Сестра, ref: CH_SESTRA_1)');
    expect(block).not.toContain('к Сестра (CH_SESTRA_1)');
  });

  it('omits absent desired images while allowing the selected active current thought', () => {
    const block = formatStorySubjectiveContextBlock({
      holderEntityId: 'actor-a',
      presentEntityIds: ['actor-a', 'actor-b'],
      rows: [
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: 'absent-d',
          kind: 'desiredImage',
          stateKey: 'dina-mask',
          summary: 'wants Dina to think the delay was accidental',
        }),
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: null,
          kind: 'currentThought',
          stateKey: 'quiet-plan',
          updatedAt: '2026-06-05T10:02:00.000Z',
          summary: 'needs to keep the conversation gentle',
        }),
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: 'actor-a',
          kind: 'currentThought',
          stateKey: 'self-reminder',
          updatedAt: '2026-06-05T10:03:00.000Z',
          summary: 'must not answer too quickly',
        }),
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: 'actor-b',
          kind: 'currentThought',
          stateKey: 'invalid-directed-thought',
          summary: 'this directed thought should not masquerade as private self-context',
        }),
      ],
      storyEntityRefs,
    });

    expect(block).toContain('Текущая скрытая мысль:');
    expect(block).toContain('must not answer too quickly');
    expect(block).not.toContain('needs to keep the conversation gentle');
    expect(block).not.toContain('this directed thought should not masquerade');
    expect(block).not.toContain('Желаемый образ / управление образом:');
    expect(block).not.toContain('wants Dina to think');
  });

  it('renders only the selected active current thought per holder', () => {
    const block = formatStorySubjectiveContextBlock({
      holderEntityId: 'actor-a',
      presentEntityIds: ['actor-a', 'actor-b'],
      rows: [
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: null,
          kind: 'currentThought',
          stateKey: 'surface',
          updatedAt: '2026-06-05T10:04:00.000Z',
          summary: 'newer non-canonical thought should lose to default',
        }),
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: 'actor-a',
          kind: 'currentThought',
          stateKey: 'active-thought',
          updatedAt: '2026-06-05T10:03:00.000Z',
          summary: 'old self thought should not render',
        }),
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: null,
          kind: 'currentThought',
          stateKey: 'default',
          updatedAt: '2026-06-05T10:02:00.000Z',
          summary: 'canonical current thought should render',
        }),
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: 'actor-b',
          kind: 'currentThought',
          stateKey: 'default',
          updatedAt: '2026-06-05T10:05:00.000Z',
          summary: 'directed-to-other thought should not render',
        }),
      ],
      storyEntityRefs,
    });

    expect(block).toBe(
      [
        'Субъективный контекст персонажа:',
        'Текущая скрытая мысль:',
        '- [default, confidence 0.82, polarity +0.4, band +1]: canonical current thought should render',
        '  evidence: from prior turn',
      ].join('\n'),
    );
  });

  it.each(['cleared', 'expired', 'suppressed'] as const)(
    'suppresses active current thought when canonical current thought is a %s marker',
    (currentThoughtLifecycle) => {
      const block = formatStorySubjectiveContextBlock({
        holderEntityId: 'actor-a',
        presentEntityIds: ['actor-a', 'actor-b'],
        rows: [
          stateRow({
            holderEntityId: 'actor-a',
            targetEntityId: null,
            kind: 'currentThought',
            stateKey: 'legacy-active-thought',
            updatedAt: '2026-06-05T10:04:00.000Z',
            summary: 'older legacy thought should stay suppressed',
          }),
          stateRow({
            holderEntityId: 'actor-a',
            targetEntityId: 'actor-a',
            kind: 'currentThought',
            stateKey: 'self-reminder',
            updatedAt: '2026-06-05T10:03:00.000Z',
            summary: 'older self thought should stay suppressed',
          }),
          stateRow({
            holderEntityId: 'actor-a',
            targetEntityId: null,
            kind: 'currentThought',
            stateKey: 'default',
            updatedAt: '2026-06-05T10:02:00.000Z',
            summary: `No active private thought: ${currentThoughtLifecycle}.`,
            details: { currentThoughtLifecycle },
          }),
        ],
        storyEntityRefs,
      });

      expect(block).toBe('Субъективный контекст персонажа:\nnone');
      expect(block).not.toContain('older legacy thought');
      expect(block).not.toContain('older self thought');
      expect(block).not.toContain('No active private thought.');
    },
  );

  it('renders refocused current thought as an active private thought', () => {
    const block = formatStorySubjectiveContextBlock({
      holderEntityId: 'actor-a',
      presentEntityIds: ['actor-a', 'actor-b'],
      rows: [
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: null,
          kind: 'currentThought',
          stateKey: 'default',
          updatedAt: '2026-06-05T10:02:00.000Z',
          summary: 'refocuses on keeping Bea calm.',
          details: { currentThoughtLifecycle: 'refocused' },
        }),
      ],
      storyEntityRefs,
    });

    expect(block).toBe(
      [
        'Субъективный контекст персонажа:',
        'Текущая скрытая мысль:',
        '- [default, confidence 0.82, polarity +0.4, band +1]: refocuses on keeping Bea calm.',
        '  evidence: from prior turn',
      ].join('\n'),
    );
  });

  it('formats empty holder context as none', () => {
    expect(
      formatStorySubjectiveContextBlock({
        holderEntityId: 'actor-a',
        presentEntityIds: ['actor-a'],
        rows: [],
        storyEntityRefs,
      }),
    ).toBe('Субъективный контекст персонажа:\nnone');
  });

  it('extracts the active current thought and default self drive summaries per holder (B3 focus)', () => {
    const focus = buildStoryNpcFocusByHolder({
      holderEntityIds: ['actor-a', 'actor-b'],
      rows: [
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: null,
          kind: 'currentThought',
          stateKey: 'default',
          summary: 'не выдать страх',
        }),
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: null,
          kind: 'drive',
          stateKey: 'default',
          summary: 'защитить брата',
        }),
        // Directed-to-other thought and directed drive must NOT leak into the focus.
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: 'actor-b',
          kind: 'currentThought',
          stateKey: 'default',
          summary: 'directed thought should not leak',
        }),
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: 'actor-b',
          kind: 'drive',
          stateKey: 'directed',
          summary: 'directed drive should not leak',
        }),
      ],
    });

    expect(focus.get('actor-a')).toEqual({
      currentThought: 'не выдать страх',
      drive: 'защитить брата',
    });
    // Holder with no rows yields a null focus.
    expect(focus.get('actor-b')).toEqual({ currentThought: null, drive: null });
  });

  it('drops an inactive (cleared) current thought from the focus but keeps the drive', () => {
    const focus = buildStoryNpcFocusByHolder({
      holderEntityIds: ['actor-a'],
      rows: [
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: null,
          kind: 'currentThought',
          stateKey: 'default',
          summary: 'No active private thought: cleared.',
          details: { currentThoughtLifecycle: 'cleared' },
        }),
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: null,
          kind: 'drive',
          stateKey: 'default',
          summary: 'keep the truce intact',
        }),
      ],
    });

    expect(focus.get('actor-a')).toEqual({
      currentThought: null,
      drive: 'keep the truce intact',
    });
  });

  it('strips extra value_json keys and omits rows with forbidden raw details', () => {
    const block = formatStorySubjectiveContextBlock({
      holderEntityId: 'actor-a',
      presentEntityIds: ['actor-a', 'actor-b'],
      rows: [
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: 'actor-b',
          kind: 'sentiment',
          stateKey: 'toward-bea',
          summary: 'wants Bea to feel included',
          extraValueJson: {
            hiddenDiagnosticKey: 'never print this raw field',
            rawTopLevelPayload: 'never print this raw top-level payload',
          },
        }),
        stateRow({
          holderEntityId: 'actor-a',
          targetEntityId: 'actor-b',
          kind: 'belief',
          stateKey: 'invalid-raw-details',
          summary: 'this invalid row should be omitted',
          details: { rawProviderPrompt: 'never print this raw nested detail' },
        }),
      ],
      storyEntityRefs,
    });

    expect(block).toContain('wants Bea to feel included');
    expect(block).not.toContain('hiddenDiagnosticKey');
    expect(block).not.toContain('never print this raw field');
    expect(block).not.toContain('rawTopLevelPayload');
    expect(block).not.toContain('never print this raw top-level payload');
    expect(block).not.toContain('this invalid row should be omitted');
    expect(block).not.toContain('rawProviderPrompt');
    expect(block).not.toContain('never print this raw nested detail');
  });
});

function stateRow(input: {
  readonly holderEntityId: string;
  readonly targetEntityId: string | null;
  readonly kind: StorySubjectiveKind;
  readonly stateKey: string;
  readonly summary: string;
  readonly details?: Record<string, unknown>;
  readonly extraValueJson?: Record<string, unknown>;
  readonly updatedAt?: string;
}): StorySubjectiveStateRow {
  const value: StorySubjectiveValue = {
    summary: input.summary,
    evidence: ['from prior turn'],
    confidence: 0.82,
    polarity: 0.4,
    band: 1,
    details: input.details ?? { visible: true },
  };

  return {
    id: `${input.holderEntityId}-${input.kind}-${input.stateKey}`,
    project_id: 'project-1',
    session_id: 'session-1',
    holder_entity_id: input.holderEntityId,
    target_entity_id: input.targetEntityId,
    target_entity_identity: input.targetEntityId ?? '',
    kind: input.kind,
    state_key: input.stateKey,
    value_json: { ...value, ...(input.extraValueJson ?? {}) },
    confidence: value.confidence,
    evidence_json: value.evidence,
    source_message_id: 'message-1',
    source: 'manual',
    created_at: '2026-06-05T10:00:00.000Z',
    updated_at: input.updatedAt ?? '2026-06-05T10:01:00.000Z',
  };
}
