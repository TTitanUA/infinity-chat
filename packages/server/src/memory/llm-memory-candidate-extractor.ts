import type { CreateMemoryCandidateInput } from '@main/db/repositories';
import type { MessageRow, ProviderModelRow, ProviderRow } from '@main/db/schema';
import type { ProviderAdapterRegistry } from '@main/providers/adapter-registry';
import type { ProviderChatMessage } from '@main/providers/types';
import { z } from 'zod';
import type { MemoryExtractionKnownItem } from './memory-candidate-extractor';

export type LlmMemoryCandidateExtractorInput = {
  readonly messages: readonly MessageRow[];
  readonly scope: {
    readonly projectId: string;
    readonly sessionId: string;
  };
  readonly knownMemory?: readonly MemoryExtractionKnownItem[];
  readonly provider: ProviderRow;
  readonly chatModel: ProviderModelRow;
};

export type LlmMemoryCandidateExtractor = {
  readonly extract: (
    input: LlmMemoryCandidateExtractorInput,
  ) => Promise<readonly CreateMemoryCandidateInput[]>;
};

export type LlmMemoryCandidateExtractorOptions = {
  readonly adapterRegistry: ProviderAdapterRegistry;
  readonly timeoutMs?: number;
};

const extractorName = 'llm-memory-v1';
const candidateTypeSchema = z.enum([
  'fact',
  'preference',
  'rule',
  'note',
  'project-state',
  'session-state',
]);
const llmCandidateSchema = z
  .object({
    sourceMessageId: z.string().trim().min(1),
    type: candidateTypeSchema.default('fact'),
    content: z.string().trim().min(1),
    confidence: z.number().min(0).max(1).default(0.72),
  })
  .strict();
const llmExtractionResponseSchema = z
  .object({
    candidates: z.array(llmCandidateSchema).max(12).default([]),
  })
  .strict();

export function createLlmMemoryCandidateExtractor(
  options: LlmMemoryCandidateExtractorOptions,
): LlmMemoryCandidateExtractor {
  const timeoutMs = options.timeoutMs ?? 45000;

  return {
    async extract(input) {
      const sourceMessages = input.messages.filter(isExtractableMessage);

      if (sourceMessages.length === 0) {
        return [];
      }

      const adapter = options.adapterRegistry.get(input.provider.kind);
      const response = await adapter.completeChat({
        providerId: input.provider.id,
        settings: input.provider.settings_json,
        model: input.chatModel.provider_model_id,
        messages: buildExtractionMessages(sourceMessages, input.knownMemory ?? []),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const parsed = parseExtractionResponse(response.content);
      const messagesById = new Map(sourceMessages.map((message) => [message.id, message]));

      return parsed.candidates.flatMap((candidate) => {
        const sourceMessage = messagesById.get(candidate.sourceMessageId);

        if (sourceMessage === undefined) {
          return [];
        }

        return [
          {
            scopeType: 'project',
            projectId: input.scope.projectId,
            sessionId: input.scope.sessionId,
            type: candidate.type,
            content: candidate.content,
            confidence: candidate.confidence,
            sourceType: 'message',
            sourceMessageId: sourceMessage.id,
            metadata: {
              extractor: extractorName,
              sourceRole: sourceMessage.role,
              providerId: input.provider.id,
              modelId: input.chatModel.id,
              providerModelId: input.chatModel.provider_model_id,
            },
          } satisfies CreateMemoryCandidateInput,
        ];
      });
    },
  };
}

function isExtractableMessage(message: MessageRow): boolean {
  return (
    message.status === 'complete' &&
    (message.role === 'user' || message.role === 'assistant') &&
    message.content.trim().length > 0
  );
}

function buildExtractionMessages(
  messages: readonly MessageRow[],
  knownMemory: readonly MemoryExtractionKnownItem[],
): readonly ProviderChatMessage[] {
  return [
    {
      role: 'system',
      content: [
        'Ты извлекаешь кандидаты в долгосрочную память из диалога.',
        'Верни только валидный JSON без markdown и комментариев.',
        'Схема ответа: {"candidates":[{"sourceMessageId":"...","type":"fact|preference|rule|note|project-state|session-state","content":"...","confidence":0.0}]}',
        'Извлекай только устойчивые факты, предпочтения, правила, заметки или состояние проекта/сессии.',
        'НЕ извлекай сиюминутное: позы, перемещения, мгновенные эмоции и реакции на конкретную реплику, события одного хода («замер от страха», «нахмурился», «сделал шаг»). Сохраняй только то, что остаётся верным надолго (черты характера, факты о мире, отношения, решения).',
        'НЕ извлекай ход/тактику разговора (проявляет нетерпение, требует, инициирует, настаивает, обсуждает) и намерения без принятого решения; извлекай только исходы: решения, раскрытия, обязательства.',
        'НЕ извлекай служебную/настроечную информацию сцены (длительность, состав участников, конфигурацию агентов) — это не память.',
        'Не возвращай кандидаты, которые уже есть в knownMemory или повторяют их по смыслу (даже другими словами).',
        'Не сохраняй одноразовые small talk фразы и не выдумывай данные, которых нет в сообщениях.',
        'content должен быть краткой самостоятельной записью на языке исходного сообщения.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: JSON.stringify({
        task: 'Extract pending memory candidates from these messages.',
        knownMemory: knownMemory.slice(0, 80).map((item) => ({
          source: item.source,
          type: item.type,
          content: item.content,
        })),
        messages: messages.map((message) => ({
          id: message.id,
          role: message.role,
          content: message.content,
        })),
      }),
    },
  ];
}

function parseExtractionResponse(content: string): z.output<typeof llmExtractionResponseSchema> {
  const jsonText = extractJsonObject(content);

  if (jsonText === null) {
    return { candidates: [] };
  }

  const parsed = llmExtractionResponseSchema.safeParse(JSON.parse(jsonText));

  return parsed.success ? parsed.data : { candidates: [] };
}

function extractJsonObject(content: string): string | null {
  const trimmed = content
    .trim()
    .replace(/^```(?:json)?\s*/iu, '')
    .replace(/\s*```$/u, '')
    .trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');

  if (start < 0 || end < start) {
    return null;
  }

  return trimmed.slice(start, end + 1);
}
