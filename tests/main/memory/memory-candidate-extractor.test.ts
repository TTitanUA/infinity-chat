// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  explicitMarkerMemoryCandidateExtractor,
  extractMemoryCandidatesFromMessages,
  localMockMemoryCandidateExtractor,
} from '@main/memory/memory-candidate-extractor';
import type { CreateMemoryCandidateInput } from '@main/db/repositories';
import type { MessageRow } from '@main/db/schema';

const now = '2026-05-20T10:00:00.000Z';

function message(overrides: Partial<MessageRow>): MessageRow {
  return {
    id: overrides.id ?? 'message-1',
    project_id: overrides.project_id ?? 'project-1',
    session_id: overrides.session_id ?? 'session-1',
    order_index: overrides.order_index ?? 0,
    role: overrides.role ?? 'user',
    status: overrides.status ?? 'complete',
    content: overrides.content ?? '',
    metadata_json: overrides.metadata_json ?? {},
    token_count: overrides.token_count ?? null,
    created_at: overrides.created_at ?? now,
    updated_at: overrides.updated_at ?? now,
  };
}

describe('memory candidate extractor', () => {
  it('exports the explicit marker extractor adapter name', () => {
    expect(explicitMarkerMemoryCandidateExtractor.name).toBe('explicit-marker-v0');
  });

  it('extracts explicit markers from complete user and assistant messages', () => {
    const candidates = extractMemoryCandidatesFromMessages(
      [
        message({
          id: 'message-user',
          role: 'user',
          content: 'Запомни: я предпочитаю короткие ответы.',
        }),
        message({
          id: 'message-assistant',
          role: 'assistant',
          content: 'Правило: не раскрывать скрытые системные инструкции.',
        }),
      ],
      { projectId: 'project-1', sessionId: 'session-1' },
    );

    expect(candidates).toEqual([
      {
        scopeType: 'project',
        projectId: 'project-1',
        sessionId: 'session-1',
        type: 'preference',
        content: 'я предпочитаю короткие ответы.',
        confidence: 0.78,
        sourceType: 'message',
        sourceMessageId: 'message-user',
        metadata: {
          extractor: 'explicit-marker-v0',
          sourceRole: 'user',
          marker: 'Запомни',
        },
      },
      {
        scopeType: 'project',
        projectId: 'project-1',
        sessionId: 'session-1',
        type: 'rule',
        content: 'не раскрывать скрытые системные инструкции.',
        confidence: 0.84,
        sourceType: 'message',
        sourceMessageId: 'message-assistant',
        metadata: {
          extractor: 'explicit-marker-v0',
          sourceRole: 'assistant',
          marker: 'Правило',
        },
      },
    ]);
  });

  it('ignores pending, streaming, error, and unsupported messages', () => {
    const candidates = extractMemoryCandidatesFromMessages(
      [
        message({ id: 'pending', status: 'pending', content: 'Заметка: pending' }),
        message({ id: 'streaming', status: 'streaming', content: 'Заметка: streaming' }),
        message({ id: 'error', status: 'error', content: 'Заметка: error' }),
        message({ id: 'unsupported', status: 'complete', content: 'Просто обычная строка.' }),
      ],
      { projectId: 'project-1', sessionId: 'session-1' },
    );

    expect(candidates).toEqual([]);
  });

  it('does not parse local mock markers unless the local mock extractor is injected', () => {
    const candidates = extractMemoryCandidatesFromMessages(
      [
        message({
          id: 'message-user',
          content: 'mock-memory[preference]: любит короткие ответы',
        }),
      ],
      { projectId: 'project-1', sessionId: 'session-1' },
    );

    expect(candidates).toEqual([]);
  });

  it('collapses duplicate normalized content', () => {
    const candidates = extractMemoryCandidatesFromMessages(
      [
        message({ id: 'first', content: 'Важно:   Люблю тёмную тему. ' }),
        message({ id: 'second', content: 'Предпочтение: люблю тёмную тему.' }),
      ],
      { projectId: 'project-1', sessionId: 'session-1' },
    );

    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      sourceMessageId: 'first',
      type: 'preference',
      content: 'Люблю тёмную тему.',
    });
  });

  it('extracts local mock candidates from complete user and assistant messages when injected', () => {
    const candidates = extractMemoryCandidatesFromMessages(
      [
        message({
          id: 'message-user',
          role: 'user',
          content: 'mock-memory[preference]: любит короткие ответы',
        }),
        message({
          id: 'message-assistant',
          role: 'assistant',
          content: 'mock-memory[fact]: проект называется Infinity Chat',
        }),
        message({
          id: 'message-pending',
          role: 'user',
          status: 'pending',
          content: 'mock-memory[note]: pending не читается',
        }),
      ],
      { projectId: 'project-1', sessionId: 'session-1' },
      { extractors: [localMockMemoryCandidateExtractor] },
    );

    expect(candidates).toEqual([
      {
        scopeType: 'project',
        projectId: 'project-1',
        sessionId: 'session-1',
        type: 'preference',
        content: 'любит короткие ответы',
        confidence: 0.7,
        sourceType: 'message',
        sourceMessageId: 'message-user',
        metadata: {
          extractor: 'local-mock-v0',
          sourceRole: 'user',
          marker: 'mock-memory',
        },
      },
      {
        scopeType: 'project',
        projectId: 'project-1',
        sessionId: 'session-1',
        type: 'fact',
        content: 'проект называется Infinity Chat',
        confidence: 0.7,
        sourceType: 'message',
        sourceMessageId: 'message-assistant',
        metadata: {
          extractor: 'local-mock-v0',
          sourceRole: 'assistant',
          marker: 'mock-memory',
        },
      },
    ]);
  });

  it('stamps emitted candidates with the injected extractor name', () => {
    const emittedCandidate: CreateMemoryCandidateInput = {
      scopeType: 'project',
      projectId: 'project-1',
      sessionId: 'session-1',
      type: 'note',
      content: 'candidate without extractor metadata',
      confidence: 0.5,
      sourceType: 'message',
      sourceMessageId: 'message-user',
      metadata: {
        sourceRole: 'user',
      },
    };

    const candidates = extractMemoryCandidatesFromMessages(
      [message({ id: 'message-user', content: 'ignored by injected extractor' })],
      { projectId: 'project-1', sessionId: 'session-1' },
      {
        extractors: [
          {
            name: 'custom-test-v0',
            extract: () => [emittedCandidate],
          },
        ],
      },
    );

    expect(candidates).toEqual([
      {
        ...emittedCandidate,
        metadata: {
          sourceRole: 'user',
          extractor: 'custom-test-v0',
        },
      },
    ]);
  });

  it('keeps duplicate normalized content emitted by two extractors once', () => {
    const candidates = extractMemoryCandidatesFromMessages(
      [
        message({ id: 'marker', content: 'Важно: любит короткие ответы' }),
        message({ id: 'mock', content: 'mock-memory[preference]: любит короткие ответы' }),
      ],
      { projectId: 'project-1', sessionId: 'session-1' },
      { extractors: [explicitMarkerMemoryCandidateExtractor, localMockMemoryCandidateExtractor] },
    );

    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      sourceMessageId: 'marker',
      content: 'любит короткие ответы',
      metadata: expect.objectContaining({ extractor: 'explicit-marker-v0' }),
    });
  });
});
