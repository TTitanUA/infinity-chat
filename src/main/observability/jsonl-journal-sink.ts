import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

export type JsonlJournalSink = {
  readonly write: (entry: unknown) => Promise<void>;
  readonly flush: () => Promise<void>;
  readonly dispose: () => Promise<void>;
};

export type JsonlJournalSinkOptions = {
  readonly logsDir: string;
  readonly filePrefix?: string;
};

export function createJsonlJournalSink(options: JsonlJournalSinkOptions): JsonlJournalSink {
  const filePrefix = options.filePrefix ?? 'infinity-chat';
  let tail = Promise.resolve();

  function getPath(): string {
    const day = new Date().toISOString().slice(0, 10);
    return join(options.logsDir, `${filePrefix}-${day}.jsonl`);
  }

  async function append(entry: unknown): Promise<void> {
    await mkdir(options.logsDir, { recursive: true });
    await appendFile(getPath(), `${JSON.stringify(entry)}\n`, 'utf8');
  }

  return {
    write(entry) {
      const write = tail.catch(() => undefined).then(() => append(entry));
      tail = write.catch(() => undefined);
      return write;
    },
    flush() {
      return tail;
    },
    dispose() {
      return tail;
    },
  };
}
