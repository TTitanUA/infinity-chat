import type { Repositories } from '@main/db/repositories';
import type { ProjectRow } from '@main/db/schema';
import type { ZodType } from 'zod';
import type {
  CopilotAttributeTemplatePayload,
  CopilotBeliefAuthorPayload,
  CopilotDraftPatchPayload,
  CopilotEntityCreatePayload,
  CopilotEntityPatchPayload,
  CopilotParametersPatchPayload,
  CopilotProfileFieldCreatePayload,
  CopilotProposalKind,
  CopilotRelationCreatePayload,
  CopilotScenePatchPayload,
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
  // Исходное сообщение автора (не перефраз диспетчера). draft.extract распознаёт по нему запрошенные
  // виды: диспетчер в instruction развернул бы «извлеки канон» в «локации/фракции/правила/магсистемы»
  // (реальный инцидент 2026-07-05), и парсинг instruction подтянул бы лишние виды.
  readonly userMessage?: string;
  readonly targetEntityId?: string;
  readonly kindId?: StoryEntityKindId;
  readonly captureTrace?: (trace: StoryStageTrace) => void;
  readonly emitProgress?: (label: string) => void;
  readonly signal?: AbortSignal;
};

// Полный union payload'ов, которые может вернуть операция-исполнитель (главный proposal ИЛИ
// элемент extraProposals — оба поля используют один и тот же союз).
export type CopilotOperationPayload =
  | CopilotEntityPatchPayload
  | CopilotEntityCreatePayload
  | CopilotRelationCreatePayload
  | CopilotSceneProposePayload
  | CopilotDraftPatchPayload
  | CopilotBeliefAuthorPayload
  | CopilotParametersPatchPayload
  | CopilotScenePatchPayload
  | CopilotProfileFieldCreatePayload
  | CopilotAttributeTemplatePayload;

// Операция, порождающая предложение(я) (обычный путь): главный proposal + опц. дополнительные.
export type CopilotOperationProposalResult = {
  readonly kind: CopilotProposalKind;
  readonly payload: CopilotOperationPayload;
  readonly summaryText: string;
  // Ф7a: мульти-proposal операции (draft.extract, beliefs.extract) возвращают ОДИН главный
  // proposal (payload выше) + произвольное число дополнительных — каждый создаётся тем же путём,
  // что и главный (repositories.copilotProposals.create с тем же provenance), но не несёт
  // отдельного summaryText — вся сводка для чата уже в summaryText главного результата.
  readonly extraProposals?: readonly {
    readonly kind: CopilotProposalKind;
    readonly payload: CopilotOperationPayload;
  }[];
};

// Операция-ОТВЕТ без предложений (A, draft.preview): исполнитель прогоняет LLM-стадию (напр. список
// извлекаемого из черновика), но НЕ создаёт proposal — только текст автору. Раннер пишет reply в
// сообщение ассистента и не трогает copilotProposals.
export type CopilotOperationReplyResult = {
  readonly reply: string;
};

export type CopilotOperationResult = CopilotOperationProposalResult | CopilotOperationReplyResult;

// Узкий guard для раннера: reply-результат не несёт proposal-полей.
export function isCopilotOperationReplyResult(
  result: CopilotOperationResult,
): result is CopilotOperationReplyResult {
  return 'reply' in result;
}

export class CopilotOperationError extends Error {
  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, options);
    this.name = 'CopilotOperationError';
  }
}

const COPILOT_OPERATION_MAX_ATTEMPTS = 3;

// Типовой сбой локальной модели в JSON-стадиях (пойман live-гейтом Ф7a): стиль compact tag-list
// («значение; значение») просачивается в СИНТАКСИС — пары объекта разделяются точкой с запятой
// («"age":"старик";"occupation":…»), и весь ответ перестаёт парситься. Чиним ТОЛЬКО этот паттерн:
// «";» перед следующим ключом («"ключ":») → «",» — внутри строковых значений такая последовательность
// невозможна без закрывающей кавычки, поэтому замена безопасна.
export function fixCopilotJsonSemicolons(rawText: string): string {
  return rawText.replace(/";(?=\s*"[^"\n]*"\s*:)/gu, '",');
}

// Общий retry-хелпер для одной LLM-стадии операции: тот же цикл, что у диспетчера/планировщика
// (retry×3, retry-hint отдельной system-репликой, fail-loud после провала), но параметризован
// произвольной Zod-схемой + опциональным best-effort санитайзером формы (перед safeParse) и
// опциональным препроцессором СЫРОГО текста (до extractStoryJsonObject) — для починки типовых
// синтаксических сбоев вроде fixCopilotJsonSemicolons.
export async function completeCopilotStageJson<T>(input: {
  readonly call: StoryStageCall;
  readonly messages: readonly { readonly role: 'system' | 'user'; readonly content: string }[];
  readonly schema: ZodType<T>;
  readonly sanitize?: (raw: unknown) => unknown;
  readonly preprocessRaw?: (rawText: string) => string;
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

    const rawText =
      input.preprocessRaw === undefined ? completion.content : input.preprocessRaw(completion.content);
    const extracted = extractStoryJsonObject(rawText);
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
