// @vitest-environment node

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createJsonlJournalSink } from '@main/observability/jsonl-journal-sink';

describe('jsonl journal sink', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'infinity-journal-jsonl-'));
  });

  afterEach(async () => {
    await rm(root, { force: true, recursive: true });
    vi.useRealTimers();
  });

  it('appends newline-delimited JSON and creates the journal directory', async () => {
    vi.setSystemTime(new Date('2026-05-20T10:00:00.000Z'));
    const sink = createJsonlJournalSink({ logsDir: root });

    await sink.write({ id: 'entry-1', message: 'first' });
    await sink.write({ id: 'entry-2', message: 'second' });
    await sink.flush();

    const content = await readFile(join(root, 'infinity-chat-2026-05-20.jsonl'), 'utf8');
    expect(content).toBe(
      '{"id":"entry-1","message":"first"}\n{"id":"entry-2","message":"second"}\n',
    );
  });

  it('rotates output files by current date', async () => {
    const sink = createJsonlJournalSink({ logsDir: root });

    vi.setSystemTime(new Date('2026-05-20T23:59:00.000Z'));
    await sink.write({ id: 'entry-1' });
    vi.setSystemTime(new Date('2026-05-21T00:01:00.000Z'));
    await sink.write({ id: 'entry-2' });
    await sink.dispose();

    await expect(readFile(join(root, 'infinity-chat-2026-05-20.jsonl'), 'utf8')).resolves.toBe(
      '{"id":"entry-1"}\n',
    );
    await expect(readFile(join(root, 'infinity-chat-2026-05-21.jsonl'), 'utf8')).resolves.toBe(
      '{"id":"entry-2"}\n',
    );
  });

  it('keeps later writes working after one entry cannot be serialized', async () => {
    vi.setSystemTime(new Date('2026-05-20T10:00:00.000Z'));
    const sink = createJsonlJournalSink({ logsDir: root });

    await expect(sink.write({ id: 'bad-entry', value: 1n })).rejects.toThrow();
    await expect(sink.write({ id: 'entry-after-failure' })).resolves.toBeUndefined();
    await sink.dispose();

    await expect(readFile(join(root, 'infinity-chat-2026-05-20.jsonl'), 'utf8')).resolves.toBe(
      '{"id":"entry-after-failure"}\n',
    );
  });
});
