import type { Repositories } from '@main/db/repositories';
import type { ProjectRow } from '@main/db/schema';
import type { ZodType } from 'zod';
import type {
  CopilotEntityCreatePayload,
  CopilotEntityPatchPayload,
  CopilotProposalKind,
  CopilotSceneProposePayload,
} from '@shared/story-copilot';
import type { StoryEntityKindId } from '@shared/story-codex';
import type { CopilotProjectSnapshot } from '../copilot-project-snapshot';
import type { CopilotRecall } from '../copilot-recall';
import { extractStoryJsonObject, toStoryStageTrace, type StoryStageTrace } from '../story-llm-json';
import type { StoryStageCall } from '../story-stage-model-selection';

/**
 * Общий контракт операций соавтора (Ф5): каждая операция (entity.patch, entity.create,
 * audit.fill, scene.propose) получает один и тот же контекст и возвращает один и тот же результат
 * — payload конкретного kind + человекочитаемое summaryText для ответа автору в чат.
 */

export type CopilotOperationContext = {
  readonly call: StoryStageCall;
  readonly repositories: Repositories;
  readonly project: ProjectRow;
  readonly snapshot: CopilotProjectSnapshot;
  readonly recall: CopilotRecall;
  readonly instruction: string;
  readonly targetEntityId?: string;
  readonly kindId?: StoryEntityKindId;
  readonly captureTrace?: (trace: StoryStageTrace) => void;
  readonly emitProgress?: (label: string) => void;
  readonly signal?: AbortSignal;
};

export type CopilotOperationResult = {
  readonly kind: CopilotProposalKind;
  readonly payload: CopilotEntityPatchPayload | CopilotEntityCreatePayload | CopilotSceneProposePayload;
  readonly summaryText: string;
};

export class CopilotOperationError extends Error {
  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, options);
    this.name = 'CopilotOperationError';
  }
}

const COPILOT_OPERATION_MAX_ATTEMPTS = 3;

// Общий retry-хелпер для одной LLM-стадии операции: тот же цикл, что у диспетчера/планировщика
// (retry×3, retry-hint отдельной system-репликой, fail-loud после провала), но параметризован
// произвольной Zod-схемой + опциональным best-effort санитайзером формы (перед safeParse).
export async function completeCopilotStageJson<T>(input: {
  readonly call: StoryStageCall;
  readonly messages: readonly { readonly role: 'system' | 'user'; readonly content: string }[];
  readonly schema: ZodType<T>;
  readonly sanitize?: (raw: unknown) => unknown;
  readonly captureTrace?: (trace: StoryStageTrace) => void;
  readonly signal?: AbortSignal;
  readonly retryHint: string;
  readonly maxAttempts?: number;
}): Promise<T> {
  const maxAttempts = input.maxAttempts ?? COPILOT_OPERATION_MAX_ATTEMPTS;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const messages =
      attempt === 1
        ? input.messages
        : [...input.messages, { role: 'system' as const, content: input.retryHint }];
    const completion = await input.call.adapter.completeChat({
      providerId: input.call.providerId,
      model: input.call.model,
      messages,
      settings: input.call.settings,
      signal: input.signal ?? new AbortController().signal,
    });

    input.captureTrace?.(
      toStoryStageTrace(messages, completion.content, {
        providerId: input.call.providerId,
        model: input.call.model,
      }),
    );

    const extracted = extractStoryJsonObject(completion.content);
    const sanitized = input.sanitize === undefined ? extracted : input.sanitize(extracted);
    const parsed = input.schema.safeParse(sanitized);

    if (parsed.success) {
      return parsed.data;
    }

    lastError = parsed.error;
  }

  throw new CopilotOperationError(
    `Стадия операции соавтора не вернула валидный JSON после ${maxAttempts} попыток.`,
    { cause: lastError },
  );
}
