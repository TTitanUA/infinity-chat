import type { StorySubjectiveStateRow } from '@main/db/schema';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type { JsonValue } from '@shared/ipc';
import { storySubjectiveKindValues, storySubjectiveValueSchema } from '@shared/story-subjective';
import type { StoryRuntimeEntityRef } from './story-runtime-context';
import {
  parseStorySubjectiveProposalExtractionWithStats,
  type StorySubjectiveProposalDraft,
  type StorySubjectiveProposalParseStats,
} from './story-subjective-proposal-extractor';

/**
 * Экстракт приватного канала игрока `(Я:)` хода v2 (task #22 / B5 — `00plans/story-turn-loop-v2-plan.md`).
 *
 * `(Я:)` — это прямые слова игрока от первого лица о внутреннем состоянии СВОЕГО персонажа (firewall
 * не пускает их ни в прозу, ни к НПС). Здесь они структурируются в durable-психику игрока-холдера:
 * самочувствие → currentThought/drive, отношение к НПС → sentiment/belief/phantom/desiredImage.
 * Источник истины — слова игрока, поэтому пропозалы помечаются source 'manual' (доверенные, всегда
 * проходят quality-policy), но всё равно идут через очередь ревью. Парс/коэрсия — общий с прозо-экстрактом.
 */

export type StoryV2PlayerSelfReportTrace = {
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly rawResponse: string;
  readonly parseStats: StorySubjectiveProposalParseStats;
  // Ф1 model roles: фактические provider/model этого прохода (story-extraction роль или её fallback).
  readonly model: { readonly providerId: string; readonly model: string };
};

export type RunStoryV2PlayerSelfReportExtractorInput = {
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly signal?: AbortSignal;
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly playerEntityId: string;
  readonly selfReport: string;
  readonly currentSubjectiveRows: readonly StorySubjectiveStateRow[];
  readonly entityLabels?: ReadonlyMap<string, string>;
  readonly captureTrace?: (trace: StoryV2PlayerSelfReportTrace) => void;
};

export async function runStoryV2PlayerSelfReportExtractor(
  input: RunStoryV2PlayerSelfReportExtractorInput,
): Promise<StorySubjectiveProposalDraft[]> {
  const messages = buildStoryV2PlayerSelfReportMessages(input);
  const completion = await input.adapter.completeChat({
    providerId: input.providerId,
    model: input.model,
    settings: input.settings,
    messages,
    signal: input.signal ?? new AbortController().signal,
  });

  const { drafts, stats } = parseStorySubjectiveProposalExtractionWithStats(completion.content, {
    knownEntityIds: [
      ...new Set([...input.storyEntityRefs.map((ref) => ref.id), input.playerEntityId]),
    ],
  });

  input.captureTrace?.({
    systemPrompt: messages.find((message) => message.role === 'system')?.content ?? '',
    userPrompt: messages.find((message) => message.role === 'user')?.content ?? '',
    rawResponse: completion.content,
    parseStats: stats,
    model: { providerId: input.providerId, model: input.model },
  });

  // Изоляция: заметка игрока пишет durable-психику только его персонажу, не НПС.
  return drafts.filter((draft) => draft.holderEntityId === input.playerEntityId);
}

function buildStoryV2PlayerSelfReportMessages(
  input: RunStoryV2PlayerSelfReportExtractorInput,
): ProviderChatMessage[] {
  const labelOf = (entityId: string): string => input.entityLabels?.get(entityId) ?? entityId;

  const systemContent = [
    'Игрок пишет приватную заметку от первого лица о внутреннем состоянии СВОЕГО персонажа (канал «Я:»). Преврати её в пропозалы изменения состояния этого персонажа.',
    'Верни строго JSON без markdown и пояснений.',
    'Это прямые слова игрока — бери их как достоверный источник о его персонаже, ничего не домысливай сверх сказанного.',
    'holderEntityId всегда равен id персонажа игрока (см. ниже). targetEntityId — id другого персонажа из списка, если состояние направлено на кого-то; иначе null.',
    'Все summary, evidence и rationale пиши на русском языке проекта; JSON-ключи оставляй как в схеме.',
    `Виды состояния (kind): ${storySubjectiveKindValues.join(', ')}.`,
    'Чувства и мысли игрока о САМОМ СЕБЕ (страх, решимость, стыд, колебание) — это currentThought или drive с targetEntityId null. sentiment, belief, phantom, desiredImage — про кого-то другого, targetEntityId обязателен и не равен персонажу игрока.',
    'В evidence ссылайся на слова игрока из заметки.',
    'Формат: {"proposals":[{"holderEntityId":"...","targetEntityId":null,"kind":"currentThought","stateKey":"...","proposedValue":{"summary":"...","evidence":["..."],"confidence":0.8,"polarity":0,"band":null,"details":{}},"rationale":"..."}]}.',
  ].join('\n');

  const userContent = [
    'Персонажи сцены (id: имя):',
    formatStoryV2PlayerEntityRoster(input.storyEntityRefs, labelOf),
    '',
    `Персонаж игрока (holderEntityId всегда такой): ${input.playerEntityId} (${labelOf(
      input.playerEntityId,
    )}).`,
    '',
    'Текущее состояние персонажа игрока (предлагай только изменения):',
    formatStoryV2PlayerSubjectiveRows(input.currentSubjectiveRows, input.playerEntityId, labelOf),
    '',
    'Что написал игрок (канал «Я:»):',
    input.selfReport.trim().length > 0 ? input.selfReport.trim() : '—',
  ].join('\n');

  return [
    { role: 'system', content: systemContent },
    { role: 'user', content: userContent },
  ];
}

function formatStoryV2PlayerEntityRoster(
  refs: readonly StoryRuntimeEntityRef[],
  labelOf: (entityId: string) => string,
): string {
  if (refs.length === 0) {
    return 'нет';
  }

  return refs.map((ref) => `- ${ref.id}: ${labelOf(ref.id)}`).join('\n');
}

function formatStoryV2PlayerSubjectiveRows(
  rows: readonly StorySubjectiveStateRow[],
  playerEntityId: string,
  labelOf: (entityId: string) => string,
): string {
  const lines: string[] = [];

  for (const row of rows) {
    if (row.holder_entity_id !== playerEntityId) {
      continue;
    }

    const value = storySubjectiveValueSchema.safeParse(row.value_json);

    if (!value.success) {
      continue;
    }

    const target = row.target_entity_id === null ? '' : ` → ${labelOf(row.target_entity_id)}`;
    lines.push(`- ${labelOf(row.holder_entity_id)}${target} [${row.kind}]: ${value.data.summary}`);

    if (lines.length >= 40) {
      break;
    }
  }

  return lines.length > 0 ? lines.join('\n') : 'нет';
}
