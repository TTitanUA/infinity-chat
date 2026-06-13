import type { Repositories } from '@main/db/repositories';
import type { JsonValue, MessageRow, SummaryRow } from '@main/db/schema';
import type { PostgresJobQueue } from '@main/jobs/postgres-job-queue';

export type SummaryRefreshSummarizerInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly messages: readonly MessageRow[];
};

export type SummaryRefreshSummarizerResult = {
  readonly content: string;
  readonly metadata?: unknown;
};

export type SummaryRefreshSummarizer = {
  readonly summarize: (
    input: SummaryRefreshSummarizerInput,
  ) => Promise<SummaryRefreshSummarizerResult>;
};

export type SummaryRefreshWorkerResult =
  | {
      readonly status: 'refreshed';
      readonly summaryId: string;
      readonly messageCount: number;
      readonly rangeStartMessageId: string;
      readonly rangeEndMessageId: string;
    }
  | {
      readonly status: 'skipped';
      readonly summaryId: null;
      readonly messageCount: 0;
      readonly rangeStartMessageId: null;
      readonly rangeEndMessageId: null;
    };

type SummaryRefreshMessagesRepository = Repositories['messages'] & {
  readonly listCompletedMessagesBeforeRecentWindow: (input: {
    readonly sessionId: string;
    readonly recentWindow: number;
    readonly limit: number;
  }) => Promise<MessageRow[]>;
};

type SummaryRefreshSummariesRepository = Repositories['summaries'] & {
  readonly replaceActiveSessionSummary: (input: {
    readonly projectId: string;
    readonly sessionId: string;
    readonly content: string;
    readonly rangeStartMessageId?: string | null;
    readonly rangeEndMessageId?: string | null;
    readonly metadata?: unknown;
  }) => Promise<SummaryRow>;
};

type SummaryRefreshRepositories = Repositories & {
  readonly messages: SummaryRefreshMessagesRepository;
  readonly summaries: SummaryRefreshSummariesRepository;
};

export type SummaryRefreshWorkerDependencies = {
  readonly repositories: SummaryRefreshRepositories;
  readonly jobQueue: PostgresJobQueue;
  readonly summarizer?: SummaryRefreshSummarizer;
};

const defaultRecentWindow = 50;
const defaultSummaryMessageLimit = 200;
const maxRecentWindow = 100;
const maxSummaryMessageLimit = 500;
const maxMessageContentLength = 800;
const maxSummaryContentLength = 6000;

function isJsonObject(value: JsonValue): value is Readonly<Record<string, JsonValue>> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseBoundedInteger(value: unknown, fallback: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }

  return Math.min(Math.max(Math.floor(value), 1), max);
}

function parseSummaryRefreshDetails(details: JsonValue): {
  readonly recentWindow: number;
  readonly limit: number;
} {
  if (!isJsonObject(details)) {
    return {
      recentWindow: defaultRecentWindow,
      limit: defaultSummaryMessageLimit,
    };
  }

  return {
    recentWindow: parseBoundedInteger(details.recentWindow, defaultRecentWindow, maxRecentWindow),
    limit: parseBoundedInteger(details.limit, defaultSummaryMessageLimit, maxSummaryMessageLimit),
  };
}

function compactMessageContent(content: string): string {
  const compacted = content.trim().replace(/\s+/gu, ' ');

  if (compacted.length <= maxMessageContentLength) {
    return compacted;
  }

  return `${compacted.slice(0, maxMessageContentLength - 1)}...`;
}

function truncateSummaryContent(content: string): string {
  if (content.length <= maxSummaryContentLength) {
    return content;
  }

  return `${content.slice(0, maxSummaryContentLength - 1)}...`;
}

export function createLocalSummaryRefreshSummarizer(): SummaryRefreshSummarizer {
  return {
    async summarize(input) {
      const content = [
        'Сжатый контекст старой части диалога.',
        '',
        ...input.messages.map(
          (message) =>
            `- ${message.role === 'user' ? 'Пользователь' : 'Ассистент'}: ${compactMessageContent(
              message.content,
            )}`,
        ),
      ].join('\n');

      return {
        content: truncateSummaryContent(content),
        metadata: {
          summarizer: 'local-extractive-v1',
          messageCount: input.messages.length,
        },
      };
    },
  };
}

function createSafeResult(
  summary: SummaryRow,
  messages: readonly MessageRow[],
): SummaryRefreshWorkerResult {
  const firstMessage = messages[0];
  const lastMessage = messages.at(-1);

  if (!firstMessage || !lastMessage) {
    return {
      status: 'skipped',
      summaryId: null,
      messageCount: 0,
      rangeStartMessageId: null,
      rangeEndMessageId: null,
    };
  }

  return {
    status: 'refreshed',
    summaryId: summary.id,
    messageCount: messages.length,
    rangeStartMessageId: firstMessage.id,
    rangeEndMessageId: lastMessage.id,
  };
}

function createSkippedResult(): SummaryRefreshWorkerResult {
  return {
    status: 'skipped',
    summaryId: null,
    messageCount: 0,
    rangeStartMessageId: null,
    rangeEndMessageId: null,
  };
}

function asMetadataObject(value: unknown): Record<string, unknown> {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return { ...value };
  }

  return {};
}

export async function claimAndRunSummaryRefreshJob(
  dependencies: SummaryRefreshWorkerDependencies,
): Promise<SummaryRefreshWorkerResult | null> {
  const job = await dependencies.jobQueue.claimNext(['summary.refresh']);

  if (job === null) {
    return null;
  }

  try {
    if (job.project_id === null || job.session_id === null) {
      throw new Error('Summary refresh job requires project and session scope.');
    }

    const { recentWindow, limit } = parseSummaryRefreshDetails(job.details_json);

    await dependencies.jobQueue.updateProgress(job.id, {
      progress: 0.2,
      userStatus: 'Читаем старые сообщения',
    });

    const messages =
      await dependencies.repositories.messages.listCompletedMessagesBeforeRecentWindow({
        sessionId: job.session_id,
        recentWindow,
        limit,
      });

    if (messages.length === 0) {
      const result = createSkippedResult();

      await dependencies.repositories.memory.addMemoryEvent({
        eventType: 'summary.refresh.skipped',
        memoryItemId: null,
        projectId: job.project_id,
        sessionId: job.session_id,
        payload: result,
      });
      await dependencies.jobQueue.complete(job.id, result);

      return result;
    }

    await dependencies.jobQueue.updateProgress(job.id, {
      progress: 0.55,
      userStatus: 'Обновляем summary сессии',
    });

    const summarizer = dependencies.summarizer ?? createLocalSummaryRefreshSummarizer();
    const summaryResult = await summarizer.summarize({
      projectId: job.project_id,
      sessionId: job.session_id,
      messages,
    });
    const firstMessage = messages[0];
    const lastMessage = messages.at(-1);

    if (!firstMessage || !lastMessage) {
      throw new Error('Summary refresh messages disappeared before persistence.');
    }

    const summary = await dependencies.repositories.summaries.replaceActiveSessionSummary({
      projectId: job.project_id,
      sessionId: job.session_id,
      content: summaryResult.content,
      rangeStartMessageId: firstMessage.id,
      rangeEndMessageId: lastMessage.id,
      metadata: {
        ...asMetadataObject(summaryResult.metadata),
        messageCount: messages.length,
        recentWindow,
        limit,
      },
    });
    const result = createSafeResult(summary, messages);

    await dependencies.repositories.memory.addMemoryEvent({
      eventType: 'summary.refreshed',
      memoryItemId: null,
      projectId: job.project_id,
      sessionId: job.session_id,
      payload: result,
    });
    await dependencies.jobQueue.complete(job.id, result);

    return result;
  } catch (error) {
    await dependencies.jobQueue.fail(job.id, error);

    return null;
  }
}
