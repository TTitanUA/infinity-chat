import { describe, expect, it } from 'vitest';
import {
  storySubjectiveProposalSchema,
  storySubjectiveStateSchema,
  storySubjectiveValueSchema,
  type StorySubjectiveValue,
} from '@shared/story-subjective';

describe('story subjective schemas', () => {
  it('rejects empty summaries', () => {
    const result = storySubjectiveValueSchema.safeParse({
      ...subjectiveValue(),
      summary: '   ',
    });

    expect(result.success).toBe(false);
  });

  it('rejects unknown kinds', () => {
    const result = storySubjectiveStateSchema.safeParse({
      ...subjectiveState(),
      kind: 'mood',
    });

    expect(result.success).toBe(false);
  });

  it('accepts drive as a persisted subjective kind', () => {
    expect(
      storySubjectiveStateSchema.parse({
        ...subjectiveState(),
        kind: 'drive',
        targetEntityId: null,
        stateKey: 'default',
      }).kind,
    ).toBe('drive');
    expect(
      storySubjectiveProposalSchema.parse({
        id: 'proposal-drive-1',
        projectId: 'project-1',
        sessionId: 'session-1',
        holderEntityId: 'holder-1',
        targetEntityId: null,
        kind: 'drive',
        stateKey: 'default',
        proposedValue: subjectiveValue({
          summary: 'Wants to keep control of the negotiation.',
        }),
        sourceMessageId: null,
        rationale: 'Direct private motivation.',
        createdAt: '2026-06-05T10:00:00.000Z',
        resolvedAt: null,
      }).kind,
    ).toBe('drive');
  });

  it('bounds confidence through validation without transforming it', () => {
    expect(
      storySubjectiveValueSchema.safeParse({
        ...subjectiveValue(),
        confidence: -0.01,
      }).success,
    ).toBe(false);
    expect(
      storySubjectiveValueSchema.safeParse({
        ...subjectiveValue(),
        confidence: 1.01,
      }).success,
    ).toBe(false);

    const parsed = storySubjectiveValueSchema.parse({
      ...subjectiveValue(),
      confidence: 0.42,
    });

    expect(parsed.confidence).toBe(0.42);
  });

  it('rejects private or raw provider fields inside value details', () => {
    expect(
      storySubjectiveValueSchema.safeParse({
        ...subjectiveValue(),
        details: {
          nested: {
            privateNotes: 'SECRET_SUBJECTIVE_NOTE',
          },
        },
      }).success,
    ).toBe(false);
    expect(
      storySubjectiveValueSchema.safeParse({
        ...subjectiveValue(),
        details: {
          rawResponse: 'SECRET_SUBJECTIVE_PROVIDER_RESPONSE',
        },
      }).success,
    ).toBe(false);
    expect(
      storySubjectiveValueSchema.safeParse({
        ...subjectiveValue(),
        details: {
          providerRaw: 'SECRET_SUBJECTIVE_PROVIDER_RAW',
        },
      }).success,
    ).toBe(false);
  });

  it('accepts sentiment bands from -3 through 3', () => {
    for (const band of [-3, -2, -1, 0, 1, 2, 3]) {
      expect(
        storySubjectiveStateSchema.safeParse({
          ...subjectiveState(),
          kind: 'sentiment',
          value: {
            ...subjectiveValue(),
            band,
          },
        }).success,
      ).toBe(true);
    }

    expect(
      storySubjectiveStateSchema.safeParse({
        ...subjectiveState(),
        kind: 'sentiment',
        value: {
          ...subjectiveValue(),
          band: 4,
        },
      }).success,
    ).toBe(false);
  });

  it('defaults proposals to pending', () => {
    const parsed = storySubjectiveProposalSchema.parse({
      id: 'proposal-1',
      projectId: 'project-1',
      sessionId: 'session-1',
      holderEntityId: 'holder-1',
      targetEntityId: null,
      kind: 'belief',
      stateKey: 'core',
      proposedValue: subjectiveValue(),
      sourceMessageId: null,
      rationale: 'The holder keeps repeating this.',
      createdAt: '2026-06-05T10:00:00.000Z',
      resolvedAt: null,
    });

    expect(parsed.status).toBe('pending');
  });
});

function subjectiveState() {
  return {
    id: 'state-1',
    projectId: 'project-1',
    sessionId: 'session-1',
    holderEntityId: 'holder-1',
    targetEntityId: null,
    kind: 'belief',
    stateKey: 'core',
    value: subjectiveValue(),
    sourceMessageId: null,
    createdAt: '2026-06-05T10:00:00.000Z',
    updatedAt: '2026-06-05T10:00:00.000Z',
  };
}

function subjectiveValue(overrides: Partial<StorySubjectiveValue> = {}): StorySubjectiveValue {
  return {
    summary: 'Trust is forming.',
    evidence: ['The holder volunteered a private detail.'],
    confidence: 0.6,
    polarity: 0.4,
    band: null,
    details: {
      cue: 'softened tone',
    },
    ...overrides,
  };
}
