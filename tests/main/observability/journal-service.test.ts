// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import {
  createJournalService,
  type JournalRepository,
  type JournalSink,
} from '@main/observability/journal-service';

function createRepository(): JournalRepository {
  const rows: Awaited<ReturnType<JournalRepository['insert']>>[] = [];

  return {
    async insert(input) {
      const row = {
        id: `entry-${rows.length + 1}`,
        createdAt: input.createdAt ?? '2026-05-20T10:00:00.000Z',
        ...input,
      };
      rows.push(row);
      return row;
    },
    async list() {
      return rows;
    },
    async clear() {
      const deletedCount = rows.length;
      rows.length = 0;
      return deletedCount;
    },
  };
}

describe('journal service', () => {
  it('defaults level by environment and honors explicit level overrides', async () => {
    const devRepository = createRepository();
    const prodRepository = createRepository();

    const dev = createJournalService({ repository: devRepository, environment: 'development' });
    const prod = createJournalService({ repository: prodRepository, environment: 'production' });

    await dev.record({
      level: 'debug',
      source: 'main',
      area: 'startup',
      event: 'debug.visible',
      message: 'debug visible',
    });
    await prod.record({
      level: 'debug',
      source: 'main',
      area: 'startup',
      event: 'debug.hidden',
      message: 'debug hidden',
    });

    expect(await dev.list({})).toHaveLength(1);
    expect(await prod.list({})).toHaveLength(0);

    const overridden = createJournalService({
      repository: createRepository(),
      environment: 'production',
      level: 'trace',
    });
    await overridden.record({
      level: 'trace',
      source: 'main',
      area: 'startup',
      event: 'trace.visible',
      message: 'trace visible',
    });
    expect(await overridden.list({})).toHaveLength(1);
  });

  it('sanitizes entries before repository and sink writes', async () => {
    const repository = createRepository();
    const sinkWrite = vi.fn<JournalSink['write']>().mockResolvedValue(undefined);
    const service = createJournalService({
      repository,
      sinks: [{ write: sinkWrite }],
      environment: 'development',
    });

    await service.record({
      level: 'info',
      source: 'provider',
      area: 'chat',
      event: 'provider.request',
      message: 'Sending request with sk-test-123456789',
      details: { Authorization: 'Bearer abc123' },
      payload: { messages: [{ role: 'user', content: 'keep this' }] },
      error: new Error('request failed with sk-test-123456789 at C:\\Users\\tester\\secret.txt'),
    });

    expect(await service.list({})).toEqual([
      expect.objectContaining({
        message: 'Sending request with [redacted]',
        details: { Authorization: '[redacted]' },
        payload: { messages: [{ role: 'user', content: 'keep this' }] },
        error: expect.objectContaining({
          name: 'Error',
          message: 'request failed with [redacted] at [local-path]',
        }),
      }),
    ]);
    expect(sinkWrite).toHaveBeenCalledWith(
      expect.objectContaining({
        details: { Authorization: '[redacted]' },
        payload: { messages: [{ role: 'user', content: 'keep this' }] },
      }),
    );
  });

  it('keeps facade best-effort when sinks fail and still supports clear', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const repository = createRepository();
    const service = createJournalService({
      repository,
      sinks: [{ write: vi.fn<JournalSink['write']>().mockRejectedValue(new Error('disk full')) }],
      environment: 'development',
    });

    await expect(
      service.record({
        level: 'error',
        source: 'main',
        area: 'startup',
        event: 'sink.failure',
        message: 'Sink fails',
      }),
    ).resolves.toEqual(expect.objectContaining({ event: 'sink.failure' }));

    expect(await service.clear({})).toBe(1);
    expect(await service.list({})).toEqual([]);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('mirrors sanitized entries to sinks even when repository insert fails', async () => {
    const sinkWrite = vi.fn<JournalSink['write']>().mockResolvedValue(undefined);
    const service = createJournalService({
      repository: {
        insert: vi.fn<JournalRepository['insert']>().mockRejectedValue(new Error('db down')),
        list: vi.fn<JournalRepository['list']>().mockResolvedValue([]),
        clear: vi.fn<JournalRepository['clear']>().mockResolvedValue(0),
      },
      sinks: [{ write: sinkWrite }],
      environment: 'development',
    });

    await expect(
      service.record({
        level: 'error',
        source: 'db',
        area: 'journal',
        event: 'journal.db.failed',
        message: 'DB write failed with sk-test-123456789',
        error: new Error('postgres sk-test-123456789 leaked'),
      }),
    ).rejects.toThrow('db down');

    expect(sinkWrite).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'journal.db.failed',
        message: 'DB write failed with [redacted]',
        error: expect.objectContaining({
          name: 'Error',
          message: 'postgres [redacted] leaked',
        }),
      }),
    );
  });
});
