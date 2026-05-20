// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { formatCompactEntry, parseArgs, parseDuration } from '../../../scripts/journal.mjs';

describe('journal cli helpers', () => {
  it('formats compact entries without payload by default', () => {
    expect(
      formatCompactEntry({
        created_at: '2026-05-20T10:00:00.000Z',
        level: 'error',
        area: 'chat',
        event: 'provider.chat.failed',
        message: 'Provider failed.',
        run_id: 'run-1',
        payload_json: { messages: [{ role: 'user', content: 'hello' }] },
      }),
    ).toBe('2026-05-20T10:00:00.000Z error chat provider.chat.failed run=run-1 Provider failed.');
  });

  it('formats compact entries with payload when requested', () => {
    expect(
      formatCompactEntry(
        {
          created_at: '2026-05-20T10:00:00.000Z',
          level: 'debug',
          area: 'chat',
          event: 'provider.chat.request',
          message: 'Sending request.',
          run_id: null,
          payload_json: { messages: [{ role: 'user', content: 'hello' }] },
        },
        { includePayload: true },
      ),
    ).toBe(
      '2026-05-20T10:00:00.000Z debug chat provider.chat.request Sending request.\n{"messages":[{"role":"user","content":"hello"}]}',
    );
  });

  it('parses relative durations', () => {
    expect(parseDuration('15m')).toBe(15 * 60 * 1000);
    expect(parseDuration('1h')).toBe(60 * 60 * 1000);
    expect(parseDuration('7d')).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it('parses command line filters', () => {
    expect(
      parseArgs([
        'query',
        '--limit',
        '25',
        '--level',
        'error',
        '--area',
        'chat',
        '--run',
        'run-1',
        '--since',
        '1h',
        '--older-than',
        '7d',
        '--include-payload',
        '--format',
        'jsonl',
      ]),
    ).toEqual({
      command: 'query',
      limit: 25,
      level: 'error',
      area: 'chat',
      runId: 'run-1',
      since: '1h',
      olderThan: '7d',
      includePayload: true,
      format: 'jsonl',
    });
  });
});
