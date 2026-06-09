import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import { getStorySubjectiveProposalsDebug } from '@features/story/story-session-model';

type Message = IpcResponse<'messages:listRecent'>[number];

const timestamp = '2026-05-25T10:00:00.000Z';

function message(overrides: Partial<Message> = {}): Message {
  return {
    id: 'message-1',
    projectId: 'project-1',
    sessionId: 'scene-1',
    orderIndex: 0,
    role: 'assistant',
    status: 'complete',
    content: 'Тихий ответ нарратора.',
    metadata: {},
    tokenCount: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

describe('story session subjective proposal model', () => {
  it('reads sanitized subjective proposal debug metadata', () => {
    expect(
      getStorySubjectiveProposalsDebug(
        message({
          metadata: {
            story: {
              subjectiveProposals: {
                status: 'ok',
                quality: {
                  input: 2,
                  kept: 2,
                  suppressed: { confidence: 0, weak: 0, cap: 0 },
                  bySource: { manual: 0, agent: 1, extractor: 1, system: 0 },
                  byKind: { sentiment: 1, currentThought: 1 },
                },
                items: [
                  {
                    id: 'proposal-1',
                    holderEntityId: 'character-anna',
                    targetEntityId: 'character-max',
                    kind: 'sentiment',
                    stateKey: 'trust',
                    summary: 'Анна доверяет Максу чуть больше.',
                    confidence: 0.72,
                    rationale: 'Она приняла чашку без спора.',
                    source: 'agent',
                    status: 'pending',
                  },
                  {
                    id: 'proposal-2',
                    holderEntityId: 'character-anna',
                    targetEntityId: null,
                    kind: 'currentThought',
                    stateKey: 'default',
                    summary: 'Анна снова думает о письме.',
                    confidence: 0.66,
                    source: 'extractor',
                    status: 'pending',
                    currentThoughtLifecycle: 'refocused',
                  },
                ],
              },
            },
          },
        }),
      ),
    ).toEqual({
      status: 'ok',
      quality: {
        input: 2,
        kept: 2,
        suppressed: { confidence: 0, weak: 0, cap: 0 },
        bySource: { manual: 0, agent: 1, extractor: 1, system: 0 },
        byKind: { sentiment: 1, currentThought: 1 },
      },
      items: [
        {
          id: 'proposal-1',
          holderEntityId: 'character-anna',
          targetEntityId: 'character-max',
          kind: 'sentiment',
          stateKey: 'trust',
          summary: 'Анна доверяет Максу чуть больше.',
          confidence: 0.72,
          rationale: 'Она приняла чашку без спора.',
          source: 'agent',
          status: 'pending',
        },
        {
          id: 'proposal-2',
          holderEntityId: 'character-anna',
          targetEntityId: null,
          kind: 'currentThought',
          stateKey: 'default',
          summary: 'Анна снова думает о письме.',
          confidence: 0.66,
          source: 'extractor',
          status: 'pending',
          currentThoughtLifecycle: 'refocused',
        },
      ],
    });
  });

  it('rejects unsafe currentThought lifecycle debug metadata', () => {
    const baseItem = {
      id: 'proposal-current-thought',
      holderEntityId: 'character-anna',
      targetEntityId: null,
      kind: 'currentThought',
      stateKey: 'default',
      summary: 'Анна думает о письме.',
      confidence: 0.6,
      status: 'pending',
    };

    expect(
      getStorySubjectiveProposalsDebug(
        message({
          metadata: {
            story: {
              subjectiveProposals: {
                status: 'ok',
                items: [
                  {
                    ...baseItem,
                    currentThoughtLifecycle: 'stale',
                  },
                ],
              },
            },
          },
        }),
      ),
    ).toBeNull();
    expect(
      getStorySubjectiveProposalsDebug(
        message({
          metadata: {
            story: {
              subjectiveProposals: {
                status: 'ok',
                items: [
                  {
                    ...baseItem,
                    currentThoughtLifecycle: 'expired',
                    details: { currentThoughtLifecycle: 'expired' },
                  },
                ],
              },
            },
          },
        }),
      ),
    ).toBeNull();
  });

  it('rejects subjective proposal quality debug metadata with payload or private fields', () => {
    expect(
      getStorySubjectiveProposalsDebug(
        message({
          metadata: {
            story: {
              subjectiveProposals: {
                status: 'ok',
                items: [],
                quality: {
                  input: 1,
                  kept: 0,
                  suppressed: { confidence: 1, weak: 0, cap: 0 },
                  bySource: { manual: 0, agent: 0, extractor: 1, system: 0 },
                  byKind: { sentiment: 1 },
                  rejectedDrafts: [
                    {
                      summary: 'SECRET_SUPPRESSED_SUMMARY',
                    },
                  ],
                },
              },
            },
          },
        }),
      ),
    ).toBeNull();
    expect(
      getStorySubjectiveProposalsDebug(
        message({
          metadata: {
            story: {
              subjectiveProposals: {
                status: 'ok',
                items: [],
                quality: {
                  input: 1,
                  kept: 0,
                  suppressed: { confidence: 1, weak: 0, cap: 0 },
                  bySource: { manual: 0, agent: 0, extractor: 1, system: 0 },
                  byKind: { sentiment: 1 },
                  rawRejectedDraft: 'SECRET_RAW_SUBJECTIVE_PAYLOAD',
                },
              },
            },
          },
        }),
      ),
    ).toBeNull();
  });

  it.each([
    ['privateNotes', { privateNotes: 'SECRET_SUBJECTIVE_NOTE' }],
    ['rawPrompt', { rawPrompt: 'SECRET_SUBJECTIVE_PROMPT' }],
    ['rawResponse', { rawResponse: 'SECRET_SUBJECTIVE_RESPONSE' }],
    ['providerRaw', { providerRaw: 'SECRET_SUBJECTIVE_PROVIDER_RAW' }],
    ['messages', { messages: [{ role: 'system', content: 'SECRET_SUBJECTIVE_CONTEXT' }] }],
    ['trace', { trace: { raw: 'SECRET_SUBJECTIVE_TRACE' } }],
  ])('rejects subjective proposal debug metadata containing %s fields', (_label, extra) => {
    expect(
      getStorySubjectiveProposalsDebug(
        message({
          metadata: {
            story: {
              subjectiveProposals: {
                status: 'ok',
                items: [
                  {
                    id: 'proposal-private-field',
                    holderEntityId: 'character-anna',
                    targetEntityId: null,
                    kind: 'currentThought',
                    stateKey: 'surface-thought',
                    summary: 'Анна думает о письме.',
                    confidence: 0.6,
                    status: 'pending',
                    ...extra,
                  },
                ],
              },
            },
          },
        }),
      ),
    ).toBeNull();
  });

  it('rejects malformed subjective proposal debug while preserving legacy messages', () => {
    expect(
      getStorySubjectiveProposalsDebug(
        message({
          metadata: {
            story: {
              subjectiveProposals: {
                status: 'ok',
                items: [
                  {
                    holderEntityId: 'character-anna',
                    targetEntityId: null,
                    kind: 'belief',
                    stateKey: 'door',
                    summary: 'Анна считает дверь закрытой.',
                    confidence: 'high',
                  },
                ],
              },
            },
          },
        }),
      ),
    ).toBeNull();
    expect(getStorySubjectiveProposalsDebug(message())).toBeNull();
  });
});
