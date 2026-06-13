import { createId, nowIso } from '@main/db/ids';
import type { JsonValue } from '@main/db/schema';
import {
  resolveJournalLevelThreshold,
  shouldRecordJournalLevel,
  type JournalEnvironment,
  type JournalLevel,
  type JournalLevelThreshold,
  type JournalSource,
} from '@main/observability/journal-types';
import { redactJournalValue } from '@main/observability/redact';

export type JournalEntry = {
  readonly id: string;
  readonly createdAt: string;
  readonly level: JournalLevel;
  readonly source: JournalSource;
  readonly area: string;
  readonly event: string;
  readonly message: string;
  readonly projectId?: string | null;
  readonly sessionId?: string | null;
  readonly fileId?: string | null;
  readonly jobId?: string | null;
  readonly providerId?: string | null;
  readonly runId?: string | null;
  readonly correlationId?: string | null;
  readonly durationMs?: number | null;
  readonly details: JsonValue;
  readonly payload?: JsonValue | null;
  readonly error?: JsonValue | null;
};

type RawJournalEntry = Omit<JournalEntry, 'details' | 'payload' | 'error'> & {
  readonly details: unknown;
  readonly payload?: unknown | null;
  readonly error?: unknown | null;
};

export type RecordJournalEntryInput = Omit<
  JournalEntry,
  'id' | 'createdAt' | 'details' | 'payload' | 'error'
> & {
  readonly id?: string;
  readonly createdAt?: string;
  readonly details?: unknown;
  readonly payload?: unknown | null;
  readonly error?: unknown | null;
};

export type ListJournalEntriesInput = {
  readonly levels?: readonly JournalLevel[];
  readonly areas?: readonly string[];
  readonly sources?: readonly JournalSource[];
  readonly runId?: string;
  readonly projectId?: string;
  readonly sessionId?: string;
  readonly query?: string;
  readonly since?: string;
  readonly until?: string;
  readonly limit?: number;
};

export type ClearJournalEntriesInput = {
  readonly levels?: readonly JournalLevel[];
  readonly olderThan?: string;
};

export type JournalRepository = {
  readonly insert: (input: JournalEntry) => Promise<JournalEntry>;
  readonly list: (input: ListJournalEntriesInput) => Promise<readonly JournalEntry[]>;
  readonly clear: (input: ClearJournalEntriesInput) => Promise<number>;
};

export type JournalSink = {
  readonly write: (entry: JournalEntry) => Promise<void>;
  readonly flush?: () => Promise<void>;
  readonly dispose?: () => Promise<void>;
};

export type JournalService = {
  readonly level: JournalLevelThreshold;
  readonly record: (input: RecordJournalEntryInput) => Promise<JournalEntry | null>;
  readonly list: (input: ListJournalEntriesInput) => Promise<readonly JournalEntry[]>;
  readonly clear: (input: ClearJournalEntriesInput) => Promise<number>;
  readonly flush: () => Promise<void>;
  readonly dispose: () => Promise<void>;
};

export type JournalServiceOptions = {
  readonly repository: JournalRepository;
  readonly sinks?: readonly JournalSink[];
  readonly environment?: JournalEnvironment;
  readonly level?: JournalLevelThreshold;
  readonly env?: Pick<NodeJS.ProcessEnv, 'INFINITY_JOURNAL_LEVEL' | 'NODE_ENV'>;
};

export function createJournalService(options: JournalServiceOptions): JournalService {
  const threshold =
    options.level ??
    resolveJournalLevelThreshold({
      ...(options.environment === undefined ? {} : { environment: options.environment }),
      ...(options.env === undefined ? {} : { env: options.env }),
    });
  const sinks = options.sinks ?? [];
  const warnInDev = options.environment !== 'production';
  const warnedSinkFailures = new WeakSet<JournalSink>();

  async function writeSinks(entry: JournalEntry): Promise<void> {
    await Promise.all(
      sinks.map(async (sink) => {
        try {
          await sink.write(entry);
        } catch (error) {
          if (warnInDev && !warnedSinkFailures.has(sink)) {
            warnedSinkFailures.add(sink);
            console.warn('Journal sink write failed.', error);
          }
        }
      }),
    );
  }

  return {
    level: threshold,
    async record(input) {
      if (!shouldRecordJournalLevel(input.level, threshold)) {
        return null;
      }

      const entry = sanitizeEntry({
        ...copyNullableFields(input),
        id: input.id ?? createId(),
        createdAt: input.createdAt ?? nowIso(),
        level: input.level,
        source: input.source,
        area: input.area,
        event: input.event,
        message: input.message,
        details: input.details ?? {},
      });
      const sinkWrite = writeSinks(entry);
      let inserted: JournalEntry;

      try {
        inserted = await options.repository.insert(entry);
      } catch (error) {
        await sinkWrite;
        throw error;
      }

      await sinkWrite;
      return inserted;
    },
    list(input) {
      return options.repository.list(input);
    },
    clear(input) {
      return options.repository.clear(input);
    },
    async flush() {
      await Promise.all(sinks.map((sink) => sink.flush?.() ?? Promise.resolve()));
    },
    async dispose() {
      await Promise.all(
        sinks.map((sink) => sink.dispose?.() ?? sink.flush?.() ?? Promise.resolve()),
      );
    },
  };
}

function sanitizeEntry(entry: RawJournalEntry): JournalEntry {
  return {
    id: entry.id,
    createdAt: entry.createdAt,
    level: entry.level,
    source: entry.source,
    area: entry.area,
    event: entry.event,
    message: redactJournalValue(entry.message),
    ...(entry.projectId === undefined ? {} : { projectId: entry.projectId }),
    ...(entry.sessionId === undefined ? {} : { sessionId: entry.sessionId }),
    ...(entry.fileId === undefined ? {} : { fileId: entry.fileId }),
    ...(entry.jobId === undefined ? {} : { jobId: entry.jobId }),
    ...(entry.providerId === undefined ? {} : { providerId: entry.providerId }),
    ...(entry.runId === undefined ? {} : { runId: entry.runId }),
    ...(entry.correlationId === undefined ? {} : { correlationId: entry.correlationId }),
    ...(entry.durationMs === undefined ? {} : { durationMs: entry.durationMs }),
    details: toJsonValue(redactJournalValue(entry.details)),
    ...(entry.payload === undefined
      ? {}
      : { payload: toJsonValue(redactJournalValue(entry.payload)) }),
    ...(entry.error === undefined ? {} : { error: toJsonValue(redactJournalValue(entry.error)) }),
  };
}

function toJsonValue(value: unknown): JsonValue {
  if (value === undefined) {
    return null;
  }

  return JSON.parse(JSON.stringify(value)) as JsonValue;
}

function copyNullableFields(input: RecordJournalEntryInput): Partial<RawJournalEntry> {
  return {
    ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
    ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
    ...(input.fileId === undefined ? {} : { fileId: input.fileId }),
    ...(input.jobId === undefined ? {} : { jobId: input.jobId }),
    ...(input.providerId === undefined ? {} : { providerId: input.providerId }),
    ...(input.runId === undefined ? {} : { runId: input.runId }),
    ...(input.correlationId === undefined ? {} : { correlationId: input.correlationId }),
    ...(input.durationMs === undefined ? {} : { durationMs: input.durationMs }),
    ...(input.payload === undefined ? {} : { payload: input.payload }),
    ...(input.error === undefined ? {} : { error: input.error }),
  };
}
