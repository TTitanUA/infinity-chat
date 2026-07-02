import type { StorySubjectiveStateRow } from '@main/db/schema';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type { JsonValue } from '@shared/ipc';
import type { StoryAgenticInputSplit } from '@shared/story-agentic-input';
import type { StoryNpcPrivateProposal } from '@shared/story-scene-memory';
import { storySubjectiveKindValues, storySubjectiveValueSchema } from '@shared/story-subjective';
import type { StoryRuntimeEntityRef } from './story-runtime-context';
import {
  parseStorySubjectiveProposalExtractionWithStats,
  type StorySubjectiveProposalDraft,
  type StorySubjectiveProposalParseStats,
} from './story-subjective-proposal-extractor';

/**
 * Приватный экстракт хода v2 (шаг 9b пайплайна — см. `00plans/story-turn-loop-v2-plan.md`).
 *
 * Достаёт durable-психику НПС из ФИНАЛЬНОЙ ПРОЗЫ хода (агент НПС в v2 отдаёт только публичное, его
 * приватный пропозал почти пуст — поэтому источник истины здесь именно проза). Возвращает черновики
 * пропозалов; review-gating (нормализация, дедуп, quality-policy, запись в очередь на ревью) делает
 * вызывающий модуль теми же средствами, что и легаси-путь. Промпт frame-free и русскоязычный.
 */

export type StoryNpcSubjectivePsycheHint = {
  readonly holderLabel: string;
  readonly kind: string;
  readonly summary: string;
};

/**
 * Описание L1-атрибута для выбора `aboutAttribute`. Раньше модели отдавался только голый ключ
 * (`appearance`, `age`…), и мелкая локалка матчила его по СОЗВУЧИЮ имени: впечатление «кажется
 * сильным» (appears/seems) уезжало в `appearance` — визуальный атрибут (см. [[story-codex-rule-quest-leak]]).
 * Теперь модель видит ещё и авторский смысл атрибута, поэтому выбирает по сути, а не по названию.
 */
export type StoryV2AttributeDescriptor = {
  readonly key: string;
  readonly label: string;
  readonly meaning: string;
};

export type RunStoryV2SubjectiveProposalExtractorInput = {
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly signal?: AbortSignal;
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly holderEntityIds: readonly string[];
  readonly inputSplit: StoryAgenticInputSplit;
  readonly npcPrivateProposals: readonly StoryNpcPrivateProposal[];
  readonly currentSubjectiveRows: readonly StorySubjectiveStateRow[];
  readonly finalProse: string;
  // Valid L1 attribute fieldKeys (Ф2 follow-up): used to validate the model's `aboutAttribute`
  // (unknown keys are dropped to null). Empty → lenient (no validation).
  readonly knownAttributeKeys?: readonly string[];
  // Same attributes as `knownAttributeKeys`, but carrying author-written meaning. When present, the
  // prompt lists a key→meaning directory so the model picks `aboutAttribute` by sense, not by name
  // similarity. Omit/empty → the prompt falls back to a bare key list (the prior behavior).
  readonly knownAttributeDescriptors?: readonly StoryV2AttributeDescriptor[];
  readonly entityLabels?: ReadonlyMap<string, string>;
  readonly captureTrace?: (trace: StoryV2SubjectiveExtractorTrace) => void;
};

export type StoryV2SubjectiveExtractorTrace = {
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly rawResponse: string;
  readonly parseStats: StorySubjectiveProposalParseStats;
  // Ф1 model roles: фактические provider/model этого прохода (story-extraction роль или её fallback).
  readonly model: { readonly providerId: string; readonly model: string };
};

export async function runStoryV2SubjectiveProposalExtractor(
  input: RunStoryV2SubjectiveProposalExtractorInput,
): Promise<StorySubjectiveProposalDraft[]> {
  const messages = buildStoryV2SubjectiveExtractorMessages(input);
  const completion = await input.adapter.completeChat({
    providerId: input.providerId,
    model: input.model,
    settings: input.settings,
    messages,
    signal: input.signal ?? new AbortController().signal,
  });

  const { drafts, stats } = parseStorySubjectiveProposalExtractionWithStats(completion.content, {
    knownEntityIds: collectStoryV2KnownEntityIds(input),
    ...(input.knownAttributeKeys === undefined
      ? {}
      : { knownAttributeKeys: input.knownAttributeKeys }),
  });

  input.captureTrace?.({
    systemPrompt: messages.find((message) => message.role === 'system')?.content ?? '',
    userPrompt: messages.find((message) => message.role === 'user')?.content ?? '',
    rawResponse: completion.content,
    parseStats: stats,
    model: { providerId: input.providerId, model: input.model },
  });

  return drafts;
}

export function collectStoryV2PsycheHints(
  proposals: readonly StoryNpcPrivateProposal[],
  entityLabels: ReadonlyMap<string, string> | undefined,
): StoryNpcSubjectivePsycheHint[] {
  const hints: StoryNpcSubjectivePsycheHint[] = [];

  for (const proposal of proposals) {
    const holderLabel = entityLabels?.get(proposal.entityId) ?? proposal.entityId;

    for (const signal of proposal.psycheSignals) {
      const summary = signal.summary.trim();

      if (summary.length > 0) {
        hints.push({ holderLabel, kind: signal.kind, summary });
      }
    }
  }

  return hints.slice(0, 12);
}

function buildStoryV2SubjectiveExtractorMessages(
  input: RunStoryV2SubjectiveProposalExtractorInput,
): ProviderChatMessage[] {
  const labelOf = (entityId: string): string =>
    input.entityLabels?.get(entityId) ?? entityId;
  const hints = collectStoryV2PsycheHints(input.npcPrivateProposals, input.entityLabels);

  const systemContent = [
    'Ты извлекаешь изменения внутреннего состояния персонажей из финальной прозы хода.',
    'Верни строго JSON без markdown и пояснений.',
    'Извлекай только то, что персонаж в этом ходе прямо проявил, сказал или заметил. Не выдумывай скрытые факты.',
    'holderEntityId и targetEntityId — это id из списка персонажей ниже; бери их оттуда, не придумывай из прозы.',
    'Все summary, evidence и rationale пиши на русском языке проекта; JSON-ключи оставляй как в схеме.',
    `Виды состояния (kind): ${storySubjectiveKindValues.join(', ')}.`,
    'sentiment, belief, phantom, desiredImage о ком-то конкретном — задай targetEntityId этого персонажа.',
    'currentThought и drive — внутренние, про самого holder, с targetEntityId null.',
    'Чувства и мысли персонажа о САМОМ СЕБЕ (уязвимость, стыд, решимость, колебание) — это currentThought или drive с targetEntityId null, НЕ sentiment/belief. У sentiment/belief/phantom/desiredImage targetEntityId обязателен и не равен самому holder.',
    'Если персонаж в этом ходе УЗНАЛ или УСЛЫШАЛ что-то о другом (факт, черту, тайну) — это belief о том персонаже; слух или догадка с чужих слов = низкий confidence, увиденное лично = выше.',
    'Поле "aboutAttribute" в proposedValue заполняй ТОЛЬКО когда belief/phantom про устойчивую durable-характеристику персонажа (возраст, внешность, роль, происхождение, постоянная черта). Сиюминутное впечатление, поведение в этом ходе, эмоциональная реакция или твоя оценка — это НЕ характеристика: ставь aboutAttribute: null.',
    'Ключ aboutAttribute выбирай по СМЫСЛУ характеристики из справочника ниже, а не по похожему звучанию названия. Если ни один ключ по смыслу не подходит или ты не уверен — оставь null.',
    ...buildStoryV2AttributeDirectoryLines(input),
    'Если в этом ходе персонаж явно проявил хотя бы одно заметное изменение состояния — верни его. Пустой список proposals — только если в прозе действительно ничего не поменялось.',
    'Не предлагай состояние, которое уже записано (см. текущее состояние ниже) без реального изменения.',
    'Формат: {"proposals":[{"holderEntityId":"...","targetEntityId":null,"kind":"sentiment","stateKey":"...","proposedValue":{"summary":"...","evidence":["..."],"confidence":0.6,"polarity":0,"band":null,"details":{},"aboutAttribute":null},"rationale":"..."}]}.',
  ].join('\n');

  const userContent = [
    'Персонажи сцены (id: имя):',
    formatStoryV2EntityRoster(input.storyEntityRefs, labelOf),
    '',
    `Извлекай состояние только для этих персонажей: ${input.holderEntityIds
      .map(labelOf)
      .join(', ') || 'нет'}.`,
    `id этих персонажей: ${input.holderEntityIds.join(', ') || 'нет'}.`,
    '',
    `Действие игрока: ${input.inputSplit.playerAction.trim() || '—'}`,
    ...(input.inputSplit.oocDirective.trim().length > 0
      ? [`Указание автора: ${input.inputSplit.oocDirective.trim()}`]
      : []),
    '',
    'Что персонажи проявили в этот ход (подсказки):',
    hints.length > 0
      ? hints.map((hint) => `- ${hint.holderLabel} [${hint.kind}]: ${hint.summary}`).join('\n')
      : 'нет',
    '',
    'Текущее состояние персонажей (предлагай только изменения):',
    formatStoryV2SubjectiveRows(input.currentSubjectiveRows, input.holderEntityIds, labelOf),
    '',
    'Финальная проза хода:',
    input.finalProse.trim().length > 0 ? input.finalProse.trim() : '—',
  ].join('\n');

  return [
    { role: 'system', content: systemContent },
    { role: 'user', content: userContent },
  ];
}

// Справочник «ключ → смысл» для выбора aboutAttribute. С дескрипторами модель видит авторский смысл
// атрибута и не путает визуальную `appearance` с впечатлением «кажется сильным». Без них — деградация
// к голому списку ключей (прежнее поведение); ни того ни другого → строки нет (lenient-парс).
function buildStoryV2AttributeDirectoryLines(
  input: RunStoryV2SubjectiveProposalExtractorInput,
): string[] {
  const descriptors = input.knownAttributeDescriptors ?? [];

  if (descriptors.length > 0) {
    return [
      'Справочник характеристик для aboutAttribute (ключ — что это):',
      ...descriptors.map((descriptor) => {
        const head =
          descriptor.label.trim().length > 0
            ? `${descriptor.key} (${descriptor.label.trim()})`
            : descriptor.key;
        const meaning = descriptor.meaning.trim();

        return meaning.length > 0 ? `- ${head}: ${meaning}` : `- ${head}`;
      }),
    ];
  }

  if (input.knownAttributeKeys && input.knownAttributeKeys.length > 0) {
    return [`Допустимые ключи aboutAttribute: ${input.knownAttributeKeys.join(', ')}.`];
  }

  return [];
}

function formatStoryV2EntityRoster(
  refs: readonly StoryRuntimeEntityRef[],
  labelOf: (entityId: string) => string,
): string {
  if (refs.length === 0) {
    return 'нет';
  }

  return refs.map((ref) => `- ${ref.id}: ${labelOf(ref.id)}`).join('\n');
}

function formatStoryV2SubjectiveRows(
  rows: readonly StorySubjectiveStateRow[],
  holderEntityIds: readonly string[],
  labelOf: (entityId: string) => string,
): string {
  const holders = new Set(holderEntityIds);
  const lines: string[] = [];

  for (const row of rows) {
    if (!holders.has(row.holder_entity_id)) {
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

function collectStoryV2KnownEntityIds(
  input: RunStoryV2SubjectiveProposalExtractorInput,
): string[] {
  return [
    ...new Set([...input.storyEntityRefs.map((ref) => ref.id), ...input.holderEntityIds]),
  ];
}
