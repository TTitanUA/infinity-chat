import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type {
  MessageRow,
  ProjectRow,
  SessionRow,
  StoryEntityProfileFieldRow,
  StorySubjectiveProposalRow,
} from '@main/db/schema';
import type { ProviderAdapter } from '@main/providers/types';
import type { JsonValue } from '@shared/ipc';
import type { StoryAgenticInputSplit } from '@shared/story-agentic-input';
import type { StoryNpcPrivateProposal } from '@shared/story-scene-memory';
import { readCurrentThoughtLifecycle } from './story-current-thought-lifecycle';
import { isStoryTurnAbort } from './story-turn-cancellation';
import {
  createStoryNpcPsycheSignalProposalDrafts,
  dedupeExtractorDraftsAgainstStorySubjectiveProposalDrafts,
  dedupeStorySubjectiveProposalDrafts,
  dedupeStorySubjectiveProposalDraftsAgainstPendingProposals,
} from './story-psyche-signal-proposals';
import {
  selectStorySubjectiveEligibleRefs,
  type StoryRuntimeEntityRef,
} from './story-runtime-context';
import { normalizeStorySubjectiveProposalDrafts } from './story-subjective-draft-normalization';
import type { StorySubjectiveSource } from '@shared/story-subjective';
import { storySubjectiveSourceValues } from '@shared/story-subjective';
import type { StorySubjectiveProposalDraft } from './story-subjective-proposal-extractor';

type StorySourcedSubjectiveProposalDraft = StorySubjectiveProposalDraft & {
  readonly source: StorySubjectiveSource;
};

// Результат одной per-NPC рефлексии (9b ×N): черновики этого holder + его трейс (null при сбое).
type StoryV2HolderExtractorRun = {
  readonly holderEntityId: string;
  readonly drafts: StorySubjectiveProposalDraft[];
  readonly trace: StoryV2SubjectiveExtractorTrace | null;
};

function readStorySourcedDraftSource(draft: StorySubjectiveProposalDraft): StorySubjectiveSource {
  const source = (draft as { readonly source?: unknown }).source;

  return typeof source === 'string' &&
    storySubjectiveSourceValues.includes(source as StorySubjectiveSource)
    ? (source as StorySubjectiveSource)
    : 'extractor';
}

// Enabled character attributes with their author-written meaning, for `aboutAttribute` selection +
// validation (Ф2 follow-up). The meaning (description + prompt hint) lets the extractor pick a key by
// sense instead of by name similarity — without it a behavioral impression mislinks to a visual
// attribute like `appearance` (see [[story-codex-rule-quest-leak]]). Keys are derived from this list.
function collectStoryV2AttributeDescriptors(
  fields: readonly StoryEntityProfileFieldRow[],
): StoryV2AttributeDescriptor[] {
  const seen = new Set<string>();
  const descriptors: StoryV2AttributeDescriptor[] = [];

  for (const field of fields) {
    if (!field.is_enabled || field.storage_path !== `attributes.${field.key}`) {
      continue;
    }

    const key = field.key.trim();

    if (key.length === 0 || seen.has(key)) {
      continue;
    }

    seen.add(key);
    descriptors.push({ key, label: field.label.trim(), meaning: buildStoryV2AttributeMeaning(field) });
  }

  return descriptors;
}

// Compact author-written meaning: field description joined with its prompt hint (which often spells out
// what does NOT belong in the attribute, e.g. appearance excludes mood/character/evaluation). Capped so
// a verbose hint can't bloat the extractor prompt.
function buildStoryV2AttributeMeaning(field: StoryEntityProfileFieldRow): string {
  const merged = [field.description.trim(), field.prompt_hint.trim()]
    .filter((part) => part.length > 0)
    .join(' ');

  return merged.length > 240 ? `${merged.slice(0, 239).trimEnd()}…` : merged;
}
import {
  applyStorySubjectiveProposalQualityPolicy,
  createEmptyStorySubjectiveProposalQualitySummary,
} from './story-subjective-proposal-quality-policy';
import {
  runStoryV2SubjectiveProposalExtractor,
  type StoryV2AttributeDescriptor,
  type StoryV2SubjectiveExtractorTrace,
} from './story-v2-subjective-extract';
import {
  runStoryV2PlayerSelfReportExtractor,
  type StoryV2PlayerSelfReportTrace,
} from './story-v2-player-self-report-extract';

/**
 * Запись review-gated приватной памяти НПС хода v2 (шаг 9b/10 — см.
 * `00plans/story-turn-loop-v2-plan.md`). Прогоняет прозо-экстрактор и тот же review-gating, что и
 * легаси-путь (нормализация → дедуп против pending → quality-policy → очередь на ревью), но без
 * agentic-frame. Легаси `updateStoryNarratorSubjectiveProposalMetadata` в v2 пропускается (там
 * agenticFrame === null), поэтому durable-психику НПС в v2 пишет именно этот модуль.
 */
export async function updateStoryV2SubjectiveProposalMetadata(input: {
  readonly repositories: Pick<Repositories, 'storySubjective' | 'messages' | 'storyProfileFields'>;
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly signal?: AbortSignal;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly userMessage: MessageRow;
  readonly assistantMessage: MessageRow;
  readonly turnRunId: string;
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly holderEntityIds: readonly string[];
  readonly presentEntityIds: readonly string[];
  readonly npcPrivateProposals: readonly StoryNpcPrivateProposal[];
  readonly inputSplit: StoryAgenticInputSplit;
  readonly entityLabels?: ReadonlyMap<string, string>;
  // Холдер канала `(Я:)` — персонаж игрока (B5). Самоотчёт из `inputSplit.playerSelfReport`
  // структурируется в его durable-психику (source 'manual'). null/без `(Я:)` → ветка не запускается.
  readonly playerSelfReportHolderEntityId?: string | null;
}): Promise<MessageRow> {
  const playerSelfReportHolderEntityId = input.playerSelfReportHolderEntityId ?? null;
  const shouldExtractPlayerSelfReport =
    playerSelfReportHolderEntityId !== null &&
    input.inputSplit.playerSelfReport.trim().length > 0;

  if (input.holderEntityIds.length === 0 && !shouldExtractPlayerSelfReport) {
    return input.repositories.messages.updateMessage({
      id: input.assistantMessage.id,
      metadata: mergeStoryV2SubjectiveExtractMetadata(
        mergeStorySubjectiveProposalsMetadata(readMessageMetadata(input.assistantMessage), {
          status: 'skipped',
          items: [],
          quality: createEmptyStorySubjectiveProposalQualitySummary(),
        }),
        { status: 'skipped' },
      ),
    });
  }

  const extractorTraces: StoryV2SubjectiveHolderTrace[] = [];

  try {
    const currentSubjectiveRows = await input.repositories.storySubjective.listStatesForHolders({
      projectId: input.project.id,
      sessionId: input.session.id,
      holderEntityIds: [
        ...new Set([
          ...input.holderEntityIds,
          ...input.presentEntityIds,
          ...(playerSelfReportHolderEntityId !== null ? [playerSelfReportHolderEntityId] : []),
        ]),
      ],
    });
    // Лик Rule/Quest (см. [[story-codex-rule-quest-leak]]): абстрактные тематические сущности кодекса
    // не должны быть holder/target субъективки. Убираем их из ростера и allowlist'а ДО всех веток 9b
    // (prose-экстрактор, self-report, psyche-signals все гейтят target по knownEntityIds), поэтому
    // модель не видит их в «персонажах сцены», а любой намайненный theme-target дропается на парсе.
    const subjectiveEligibleRefs = selectStorySubjectiveEligibleRefs(input.storyEntityRefs);
    const knownEntityIds = [
      ...new Set([...subjectiveEligibleRefs.map((ref) => ref.id), ...input.holderEntityIds]),
    ];
    // Valid L1 attributes for `aboutAttribute` (Ф2 follow-up): descriptors (key + meaning) drive the
    // prompt directory, keys drive parse-time validation. Project-accurate (custom fields included);
    // empty list → lenient parsing. One cheap query, shared across holders.
    const knownAttributeDescriptors = collectStoryV2AttributeDescriptors(
      await input.repositories.storyProfileFields.listFields({
        kindId: 'character',
        projectId: input.project.id,
      }),
    );
    const knownAttributeKeys = knownAttributeDescriptors.map((descriptor) => descriptor.key);
    // 'agent'-ветка: приватный самоотчёт НПС-агента (psycheSignals из шага 6) — это «Агент» в очереди
    // ревью. Источник истины о собственном состоянии персонажа, не выводимый из прозы наблюдателем.
    const agentDrafts: readonly StorySourcedSubjectiveProposalDraft[] =
      normalizeStorySubjectiveProposalDrafts(
        createStoryNpcPsycheSignalProposalDrafts({
          npcPrivateProposals: input.npcPrivateProposals,
          knownEntityIds,
          holderEntityIds: input.holderEntityIds,
        }),
      );
    // 'manual'-ветка (B5): приватный канал `(Я:)` игрока → durable-психика его персонажа. Стартуем
    // параллельно с НПС-рефлексиями; ждём ниже. source 'manual' → доверенные, всегда проходят policy.
    const playerRunPromise: Promise<StoryV2HolderExtractorRun | null> =
      shouldExtractPlayerSelfReport && playerSelfReportHolderEntityId !== null
        ? (async (): Promise<StoryV2HolderExtractorRun> => {
            let trace: StoryV2PlayerSelfReportTrace | null = null;
            const drafts = await runStoryV2PlayerSelfReportExtractor({
              adapter: input.adapter,
              providerId: input.providerId,
              model: input.model,
              settings: input.settings,
              ...(input.signal === undefined ? {} : { signal: input.signal }),
              storyEntityRefs: subjectiveEligibleRefs,
              playerEntityId: playerSelfReportHolderEntityId,
              selfReport: input.inputSplit.playerSelfReport,
              currentSubjectiveRows,
              ...(input.entityLabels === undefined ? {} : { entityLabels: input.entityLabels }),
              captureTrace: (captured) => {
                trace = captured;
              },
            });

            return { holderEntityId: playerSelfReportHolderEntityId, drafts, trace };
          })()
        : Promise.resolve(null);

    // 'extractor'-ветка (9b ×N): отдельная рефлексия на КАЖДОГО holder по финальной прозе. Локалка
    // точнее извлекает состояние одного субъекта, чем жонглирует всеми сразу, а поздно ходящий НПС
    // обрабатывает чужие действия (вся проза — его материал). Прогоны независимы → параллельно.
    const extractorRuns = await Promise.all(
      input.holderEntityIds.map(async (holderEntityId): Promise<StoryV2HolderExtractorRun> => {
        let holderTrace: StoryV2SubjectiveExtractorTrace | null = null;
        const drafts = await runStoryV2SubjectiveProposalExtractor({
          adapter: input.adapter,
          providerId: input.providerId,
          model: input.model,
          settings: input.settings,
          ...(input.signal === undefined ? {} : { signal: input.signal }),
          storyEntityRefs: subjectiveEligibleRefs,
          holderEntityIds: [holderEntityId],
          inputSplit: input.inputSplit,
          npcPrivateProposals: input.npcPrivateProposals.filter(
            (proposal) => proposal.entityId === holderEntityId,
          ),
          currentSubjectiveRows,
          finalProse: input.assistantMessage.content,
          ...(knownAttributeKeys.length === 0 ? {} : { knownAttributeKeys }),
          ...(knownAttributeDescriptors.length === 0 ? {} : { knownAttributeDescriptors }),
          ...(input.entityLabels === undefined ? {} : { entityLabels: input.entityLabels }),
          captureTrace: (captured) => {
            holderTrace = captured;
          },
        });

        return {
          holderEntityId,
          // Per-NPC изоляция: рефлексия НПС пишет durable-психику только про себя, не про соседей.
          drafts: drafts.filter((draft) => draft.holderEntityId === holderEntityId),
          trace: holderTrace,
        };
      }),
    );

    for (const run of extractorRuns) {
      if (run.trace !== null) {
        extractorTraces.push({ holderEntityId: run.holderEntityId, ...run.trace });
      }
    }

    const playerRun = await playerRunPromise;

    if (playerRun !== null && playerRun.trace !== null) {
      extractorTraces.push({ holderEntityId: playerRun.holderEntityId, ...playerRun.trace });
    }

    const extractorDrafts: readonly StorySourcedSubjectiveProposalDraft[] =
      normalizeStorySubjectiveProposalDrafts(
        extractorRuns
          .flatMap((run) => run.drafts)
          .map((draft) => ({ ...draft, source: 'extractor' as const })),
      );
    // 'manual'-черновики игрока: другой holder (персонаж игрока), поэтому с НПС/агент-ветками не
    // пересекаются — отдельной дедупликации против них не нужно.
    const playerDrafts: readonly StorySourcedSubjectiveProposalDraft[] =
      normalizeStorySubjectiveProposalDrafts(
        (playerRun?.drafts ?? []).map((draft) => ({ ...draft, source: 'manual' as const })),
      );
    // Агент-самоотчёт побеждает: extractor не должен дублировать то, что НПС уже сказал про себя.
    const dedupedExtractorDrafts = dedupeExtractorDraftsAgainstStorySubjectiveProposalDrafts(
      extractorDrafts,
      agentDrafts,
    );
    const combinedDrafts: readonly StorySourcedSubjectiveProposalDraft[] = [
      ...agentDrafts,
      ...dedupedExtractorDrafts,
      ...playerDrafts,
    ];
    const pendingProposals = await input.repositories.storySubjective.listPendingProposals({
      projectId: input.project.id,
      sessionId: input.session.id,
    });
    const pendingDedupedDrafts = dedupeStorySubjectiveProposalDraftsAgainstPendingProposals(
      combinedDrafts,
      pendingProposals,
    );
    const dedupedDrafts = dedupeStorySubjectiveProposalDrafts(pendingDedupedDrafts);
    const policyResult = applyStorySubjectiveProposalQualityPolicy(dedupedDrafts);
    const subjectiveProposalQuality = policyResult.quality;
    const subjectiveExtractDebug = buildStoryV2SubjectiveExtractDebug({
      status: 'ok',
      traces: extractorTraces,
      pipeline: {
        agentDrafts: agentDrafts.length,
        extractorDrafts: extractorDrafts.length,
        playerDrafts: playerDrafts.length,
        normalized: combinedDrafts.length,
        afterPendingDedupe: pendingDedupedDrafts.length,
        afterDraftDedupe: dedupedDrafts.length,
        kept: policyResult.drafts.length,
      },
    });

    // Абортированный ход (регенерация уже обрывает его и ждёт) не коммитит write-back'и: его
    // ветка выкидывается, и свежие предложения либо осиротели бы (SET NULL), либо упали бы FK
    // на удалённом сообщении (ревью отката, находка № 1).
    if (input.signal?.aborted === true) {
      return input.assistantMessage;
    }

    const result = await input.repositories.storySubjective.createProposalsForAssistantMessage({
      projectId: input.project.id,
      sessionId: input.session.id,
      assistantMessageId: input.assistantMessage.id,
      proposals: policyResult.drafts.map((draft) => ({
        holderEntityId: draft.holderEntityId,
        targetEntityId: draft.targetEntityId,
        kind: draft.kind,
        stateKey: draft.stateKey,
        proposedValue: draft.proposedValue,
        turnRunId: input.turnRunId,
        userMessageId: input.userMessage.id,
        assistantMessageId: input.assistantMessage.id,
        source: readStorySourcedDraftSource(draft),
        rationale: draft.rationale,
      })),
      buildAssistantMetadata: (proposals) =>
        mergeStoryV2SubjectiveExtractMetadata(
          mergeStorySubjectiveProposalsMetadata(readMessageMetadata(input.assistantMessage), {
            status: 'ok',
            items: proposals.map(toSubjectiveProposalMetadataItem),
            quality: subjectiveProposalQuality,
          }),
          subjectiveExtractDebug,
        ),
    });

    return result.assistantMessage;
  } catch (error) {
    // Аборт — не ошибка экстракции: сообщение ветки может быть уже удалено каскадом отката, и
    // metadata-запись сама упадёт на несуществующей строке. Выходим без записи.
    if (isStoryTurnAbort(input.signal, error)) {
      return input.assistantMessage;
    }

    return input.repositories.messages.updateMessage({
      id: input.assistantMessage.id,
      metadata: mergeStoryV2SubjectiveExtractMetadata(
        mergeStorySubjectiveProposalsMetadata(readMessageMetadata(input.assistantMessage), {
          status: 'error',
          items: [],
          error: error instanceof Error ? error.message : 'Subjective proposal extraction failed.',
          quality: createEmptyStorySubjectiveProposalQualitySummary(),
        }),
        buildStoryV2SubjectiveExtractDebug({
          status: 'error',
          traces: extractorTraces,
          error: error instanceof Error ? error.message : 'Subjective proposal extraction failed.',
        }),
      ),
    });
  }
}

// Трейс одной per-NPC рефлексии (9b ×N): тот же трейс экстрактора + id владельца.
type StoryV2SubjectiveHolderTrace = StoryV2SubjectiveExtractorTrace & {
  readonly holderEntityId: string;
};

/**
 * Свободный debug-блок 9b под `story.v2.subjectiveExtract`. Кладём именно в v2 (а не в строгий,
 * охраняемый `subjectiveProposals`), потому что v2-debug автор-владелец и не проходит фильтр
 * запрещённых полей — туда можно положить сырой ответ модели и постадийные счётчики отсева.
 * Per-NPC прогоны (9b ×N): postage-счётчики парса суммируем, сырые промпты/ответы кладём
 * пер-holder в `traces`.
 */
function buildStoryV2SubjectiveExtractDebug(input: {
  readonly status: 'ok' | 'skipped' | 'error';
  readonly traces: readonly StoryV2SubjectiveHolderTrace[];
  readonly pipeline?: {
    readonly agentDrafts: number;
    readonly extractorDrafts: number;
    readonly playerDrafts: number;
    readonly normalized: number;
    readonly afterPendingDedupe: number;
    readonly afterDraftDedupe: number;
    readonly kept: number;
  };
  readonly error?: string;
}): Record<string, unknown> {
  const { traces } = input;

  if (traces.length === 0) {
    return {
      status: input.status,
      ...(input.error === undefined ? {} : { error: input.error }),
    };
  }

  const aggregate = traces.reduce(
    (acc, trace) => ({
      rawCandidates: acc.rawCandidates + trace.parseStats.rawCandidates,
      parsed: acc.parsed + trace.parseStats.kept,
      droppedSchema: acc.droppedSchema + trace.parseStats.droppedSchema,
      droppedUnknownEntity: acc.droppedUnknownEntity + trace.parseStats.droppedUnknownEntity,
      droppedIdentity: acc.droppedIdentity + trace.parseStats.droppedIdentity,
    }),
    { rawCandidates: 0, parsed: 0, droppedSchema: 0, droppedUnknownEntity: 0, droppedIdentity: 0 },
  );

  return {
    status: input.status,
    ...(input.error === undefined ? {} : { error: input.error }),
    pipeline: {
      ...aggregate,
      ...(input.pipeline ?? {}),
    },
    traces: traces.map((trace) => ({
      holderEntityId: trace.holderEntityId,
      systemPrompt: trace.systemPrompt,
      userPrompt: trace.userPrompt,
      rawResponse: trace.rawResponse,
      // Ф1 model roles: без этого поля узел psycheExtract в messageTraces теряет фактическую модель.
      model: trace.model,
    })),
  };
}

function mergeStoryV2SubjectiveExtractMetadata(
  metadata: Record<string, unknown>,
  subjectiveExtract: Record<string, unknown>,
): Record<string, unknown> {
  const story = isRecord(metadata.story) ? metadata.story : {};
  const v2 = isRecord(story.v2) ? story.v2 : {};

  return {
    ...metadata,
    story: {
      ...story,
      v2: {
        ...v2,
        subjectiveExtract,
      },
    },
  };
}

function toSubjectiveProposalMetadataItem(proposal: StorySubjectiveProposalRow) {
  const proposedValue = isRecord(proposal.proposed_value_json) ? proposal.proposed_value_json : {};
  const summary = typeof proposedValue.summary === 'string' ? proposedValue.summary : '';
  const confidence =
    typeof proposedValue.confidence === 'number' && Number.isFinite(proposedValue.confidence)
      ? proposedValue.confidence
      : proposal.confidence;
  const currentThoughtLifecycle =
    proposal.kind === 'currentThought' ? readCurrentThoughtLifecycle(proposedValue) : null;

  return {
    id: proposal.id,
    holderEntityId: proposal.holder_entity_id,
    targetEntityId: proposal.target_entity_id,
    kind: proposal.kind,
    stateKey: proposal.state_key,
    summary,
    confidence,
    source: proposal.source,
    status: proposal.status,
    ...(currentThoughtLifecycle === null ? {} : { currentThoughtLifecycle }),
    ...(proposal.rationale.length === 0 ? {} : { rationale: proposal.rationale }),
  };
}

function mergeStorySubjectiveProposalsMetadata(
  metadata: Record<string, unknown>,
  subjectiveProposals: Record<string, unknown>,
): Record<string, unknown> {
  const story = isRecord(metadata.story) ? metadata.story : {};

  return {
    ...metadata,
    story: {
      ...story,
      subjectiveProposals,
    },
  };
}

function readMessageMetadata(message: MessageRow): Record<string, unknown> {
  const metadata = decodeJson<unknown>(message.metadata_json);

  return isRecord(metadata) ? metadata : {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
