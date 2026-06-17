import type {
  StoryAgenticDebug,
  StoryCharacterAgentsDebug,
  StoryChoiceGenerationDebug,
  StoryMechanicsDebug,
  StoryNarrativeQualityDebug,
  StoryNarrativeQualitySummary,
  StorySubjectiveProposalsDebug,
  StoryTurnV2Debug,
} from '../story-session-model';

export type StoryDebugSectionId =
  | 'scene-state'
  | 'turn-v2'
  | 'choices'
  | 'agentic'
  | 'character-agents'
  | 'narrative-quality'
  | 'narrative-quality-summary'
  | 'subjective-proposals';

export type StoryDebugSection = {
  readonly id: StoryDebugSectionId;
  readonly title: string;
  readonly summaryRows: readonly string[];
  readonly emptyText?: string;
  readonly rawLabel?: string;
  readonly rawValue?: unknown;
};

const SUBJECTIVE_PROPOSAL_STATUS_ORDER = ['pending', 'applied', 'approved', 'rejected'] as const;

export function buildStoryDebugSections(input: {
  readonly agentic: StoryAgenticDebug | null;
  readonly characterAgents: StoryCharacterAgentsDebug | null;
  readonly choiceGeneration: StoryChoiceGenerationDebug | null;
  readonly narrativeQuality: StoryNarrativeQualityDebug | null;
  readonly narrativeQualitySummary: StoryNarrativeQualitySummary | null;
  readonly sceneState: StoryMechanicsDebug | null;
  readonly subjectiveProposals: StorySubjectiveProposalsDebug | null;
  readonly turnV2: StoryTurnV2Debug | null;
}): readonly StoryDebugSection[] {
  const sections: StoryDebugSection[] = [buildSceneStateSection(input.sceneState)];

  if (input.turnV2) {
    sections.push(buildTurnV2Section(input.turnV2));
  }

  if (input.choiceGeneration) {
    sections.push(buildChoicesSection(input.choiceGeneration));
  }

  if (input.agentic) {
    sections.push(buildAgenticSection(input.agentic));
  }

  if (input.characterAgents) {
    sections.push(buildCharacterAgentsSection(input.characterAgents));
  }

  if (input.narrativeQuality) {
    sections.push(buildNarrativeQualitySection(input.narrativeQuality));
  }

  if (input.narrativeQualitySummary && input.narrativeQualitySummary.inspectedTurnCount > 0) {
    sections.push(buildNarrativeQualitySummarySection(input.narrativeQualitySummary));
  }

  if (input.subjectiveProposals) {
    sections.push(buildSubjectiveProposalsSection(input.subjectiveProposals));
  }

  return sections;
}

function buildSceneStateSection(sceneState: StoryMechanicsDebug | null): StoryDebugSection {
  if (!sceneState) {
    return {
      id: 'scene-state',
      title: 'Состояние сцены',
      summaryRows: [],
      emptyText: 'Состояние сцены не записано',
    };
  }

  const summaryRows: string[] = [];
  const beforeSnapshot = readFirstString(sceneState, [
    'stateBeforeSnapshotId',
    'beforeSnapshotId',
    'snapshotBeforeId',
  ]);
  const afterSnapshot = readFirstString(sceneState, [
    'stateAfterSnapshotId',
    'afterSnapshotId',
    'snapshotAfterId',
  ]);

  if (beforeSnapshot && afterSnapshot) {
    summaryRows.push(`Снимки: ${beforeSnapshot} -> ${afterSnapshot}`);
  }

  if (Array.isArray(sceneState.rejectedChanges)) {
    summaryRows.push(`Отклоненные изменения: ${sceneState.rejectedChanges.length}`);
    appendRejectedChangeSummary(summaryRows, sceneState.rejectedChanges);
  }

  const stateError = readFirstString(sceneState, ['error', 'extractionError']);

  if (stateError) {
    summaryRows.push(`Ошибка состояния: ${stateError}`);
  }

  return {
    id: 'scene-state',
    title: 'Состояние сцены',
    summaryRows,
    rawLabel: 'sceneState',
    rawValue: sceneState,
  };
}

function buildTurnV2Section(turnV2: StoryTurnV2Debug): StoryDebugSection {
  const summaryRows: string[] = [];
  const active = Array.isArray(turnV2.activeNpcEntityIds)
    ? turnV2.activeNpcEntityIds.filter((value): value is string => typeof value === 'string')
    : [];

  if (active.length > 0) {
    summaryRows.push(`Активные НПС: ${active.join(', ')}`);
  }

  const poolSize = readNumber(turnV2.candidatePoolSize);

  if (poolSize !== null) {
    summaryRows.push(`Пул кандидатов: ${poolSize}`);
  }

  const beat = readNestedString(turnV2, ['planner', 'beatHint']);

  if (beat) {
    summaryRows.push(`Beat: ${beat}`);
  }

  const sceneSummary = formatTurnV2SceneStateSummary(turnV2.sceneState);

  if (sceneSummary) {
    summaryRows.push(sceneSummary);
  }

  if (Array.isArray(turnV2.npcs)) {
    for (const npc of turnV2.npcs) {
      if (!isRecord(npc)) {
        continue;
      }

      const label = readFirstString(npc, ['label', 'entityId']) ?? 'НПС';
      const status = readString(npc.status) ?? '?';
      const topK = readNumber(npc.topKCount);
      const publicOutput = isRecord(npc.public) ? npc.public : {};
      const said = readString(publicOutput.line) ?? readString(publicOutput.action) ?? '— (молчит)';

      summaryRows.push(
        `${label}: ${status}${topK !== null ? ` / top-k ${topK}` : ''} — ${said}`,
      );
    }
  }

  const extractSummary = formatTurnV2ExtractSummary(turnV2.extract);

  if (extractSummary) {
    summaryRows.push(extractSummary);
  }

  const subjectiveSummary = formatTurnV2SubjectiveExtractSummary(
    (turnV2 as { readonly subjectiveExtract?: unknown }).subjectiveExtract,
  );

  if (subjectiveSummary) {
    summaryRows.push(subjectiveSummary);
  }

  return {
    id: 'turn-v2',
    title: 'Ход v2 (память + агенты)',
    summaryRows,
    rawLabel: 'turnV2',
    rawValue: turnV2,
  };
}

function formatTurnV2SubjectiveExtractSummary(subjectiveExtract: unknown): string | null {
  if (!isRecord(subjectiveExtract)) {
    return null;
  }

  const status = readString(subjectiveExtract.status) ?? '?';
  const error = readString(subjectiveExtract.error);

  if (error) {
    return `Экстракт психики: ${status} — ${error}`;
  }

  const pipeline = isRecord(subjectiveExtract.pipeline) ? subjectiveExtract.pipeline : null;

  if (pipeline === null) {
    return `Экстракт психики: ${status}`;
  }

  const raw = readNumber(pipeline.rawCandidates) ?? 0;
  const parsed = readNumber(pipeline.parsed) ?? 0;
  const kept = readNumber(pipeline.kept) ?? 0;
  const droppedSchema = readNumber(pipeline.droppedSchema) ?? 0;
  const droppedEntity = readNumber(pipeline.droppedUnknownEntity) ?? 0;
  const droppedIdentity = readNumber(pipeline.droppedIdentity) ?? 0;
  const dropped = droppedSchema + droppedEntity + droppedIdentity;
  const parts = [`${raw} от модели`, `${parsed} распознано`, `${kept} в очередь`];

  if (dropped > 0) {
    parts.push(`отсев ${dropped} (форма ${droppedSchema}/сущность ${droppedEntity}/identity ${droppedIdentity})`);
  }

  return `Экстракт психики: ${status} — ${parts.join(', ')}`;
}

function formatTurnV2ExtractSummary(extract: unknown): string | null {
  if (!isRecord(extract)) {
    return null;
  }

  const status = readString(extract.status) ?? '?';
  const error = readString(extract.error);

  if (error) {
    return `Экстракт сцены: ${status} — ${error}`;
  }

  const applied = isRecord(extract.applied) ? extract.applied : {};
  const beats = readNumber(applied.beatsAdded) ?? 0;
  const opened = readNumber(applied.questionsOpened) ?? 0;
  const resolved = readNumber(applied.questionsResolved) ?? 0;
  const positions = readNumber(applied.positions) ?? 0;
  const objectStates = readNumber(applied.objectStates) ?? 0;
  const location = readString(applied.location);
  const perceptionLogged = readNumber(extract.perceptionLogged) ?? 0;
  const parts = [
    `+${beats} beats`,
    `+${opened} вопросов`,
    `✓${resolved} закрыто`,
    `${positions} позиций`,
    `${objectStates} предметов`,
    `${perceptionLogged} наблюдений`,
  ];

  if (location) {
    parts.push(`локация → ${location}`);
  }

  return `Экстракт сцены: ${status} — ${parts.join(', ')}`;
}

function formatTurnV2SceneStateSummary(sceneState: unknown): string | null {
  if (!isRecord(sceneState)) {
    return null;
  }

  const parts: string[] = [];
  const location = readString(sceneState.location);

  if (location) {
    parts.push(`локация ${location}`);
  }

  const present = Array.isArray(sceneState.present)
    ? sceneState.present.filter((value): value is string => typeof value === 'string')
    : [];

  if (present.length > 0) {
    parts.push(`present ${present.join(', ')}`);
  }

  parts.push(`beats ${Array.isArray(sceneState.beats) ? sceneState.beats.length : 0}`);
  parts.push(
    `openQuestions ${Array.isArray(sceneState.openQuestions) ? sceneState.openQuestions.length : 0}`,
  );

  return `Стейт: ${parts.join('; ')}`;
}

function buildChoicesSection(choiceGeneration: StoryChoiceGenerationDebug): StoryDebugSection {
  const choices = Array.isArray(choiceGeneration.choices) ? choiceGeneration.choices : [];
  const summaryRows = [`Вариантов: ${choices.length}`];
  const snapshot = readFirstString(choiceGeneration, ['stateSnapshotId', 'snapshotId']);

  if (snapshot) {
    summaryRows.push(`Снимок: ${snapshot}`);
  }

  return {
    id: 'choices',
    title: 'Варианты действия',
    summaryRows,
    rawLabel: 'choiceGeneration',
    rawValue: choiceGeneration,
  };
}

function buildAgenticSection(agentic: StoryAgenticDebug): StoryDebugSection {
  const summaryRows: string[] = [];
  const playerAction = readNestedString(agentic, ['inputSplit', 'playerAction']);
  const plannerBeat = readNestedString(agentic, ['planner', 'beat']);
  const writerFinalText = readNestedString(agentic, ['writer', 'finalText']);

  if (playerAction) {
    summaryRows.push(`Действие игрока: ${playerAction}`);
  }

  if (plannerBeat) {
    summaryRows.push(`Planner beat: ${plannerBeat}`);
  }

  if (writerFinalText) {
    summaryRows.push(`Финальный текст: ${writerFinalText}`);
  }

  return {
    id: 'agentic',
    title: 'Agentic pipeline',
    summaryRows,
    rawLabel: 'agentic',
    rawValue: agentic,
  };
}

function buildCharacterAgentsSection(
  characterAgents: StoryCharacterAgentsDebug,
): StoryDebugSection {
  const identities = characterAgents.runs
    .map((run) => formatCharacterAgentRunIdentity(run))
    .filter((identity): identity is string => identity !== null);
  const summaryRows = [`Запусков: ${characterAgents.runs.length}`];

  if (identities.length > 0) {
    summaryRows.push(`Агенты: ${identities.join(', ')}`);
  }

  return {
    id: 'character-agents',
    title: 'Персонажные агенты',
    summaryRows,
    rawLabel: 'characterAgents',
    rawValue: characterAgents,
  };
}

function buildNarrativeQualitySection(
  narrativeQuality: StoryNarrativeQualityDebug,
): StoryDebugSection {
  const signalIds = narrativeQuality.signals.map((signal) => signal.id);
  const summaryRows = [`Статус: ${narrativeQuality.status}`];

  if (signalIds.length > 0) {
    summaryRows.push(`Сигналы: ${signalIds.join(', ')}`);
  }

  for (const signal of narrativeQuality.signals) {
    summaryRows.push(`${signal.severity}: ${signal.message}`);
  }

  return {
    id: 'narrative-quality',
    title: 'Качество прозы',
    summaryRows,
    rawLabel: 'narrativeQuality',
    rawValue: narrativeQuality,
  };
}

function buildNarrativeQualitySummarySection(
  narrativeQualitySummary: StoryNarrativeQualitySummary,
): StoryDebugSection {
  const summaryRows = [
    `Проверено ходов: ${narrativeQualitySummary.inspectedTurnCount}`,
    `Ходов с предупреждениями: ${narrativeQualitySummary.warningTurnCount}`,
  ];
  const signalSummary = narrativeQualitySummary.signalCounts
    .map((signal) => `${signal.id} ${signal.count}`)
    .join(', ');

  if (signalSummary.length > 0) {
    summaryRows.push(`Сигналы: ${signalSummary}`);
  }

  return {
    id: 'narrative-quality-summary',
    title: 'Качество прозы за последние ходы',
    summaryRows,
  };
}

function buildSubjectiveProposalsSection(
  subjectiveProposals: StorySubjectiveProposalsDebug,
): StoryDebugSection {
  const summaryRows: string[] = [
    `Статус: ${subjectiveProposals.status}`,
    `Предложений: ${subjectiveProposals.items.length}`,
  ];
  const statusSummary = buildSubjectiveProposalStatusSummary(subjectiveProposals.items);
  const error = readString(subjectiveProposals.error);

  if (statusSummary) {
    summaryRows.push(statusSummary);
  }

  if (error) {
    summaryRows.push(`Ошибка предложений: ${error}`);
  }

  appendSubjectiveProposalQualitySummary(summaryRows, subjectiveProposals.quality);

  return {
    id: 'subjective-proposals',
    title: 'Предложения психики',
    summaryRows,
    rawLabel: 'subjectiveProposals',
    rawValue: subjectiveProposals,
  };
}

function appendRejectedChangeSummary(
  summaryRows: string[],
  rejectedChanges: readonly unknown[],
): void {
  const readableChange = rejectedChanges.filter(isRecord).map(formatRejectedChange).find(Boolean);

  if (readableChange) {
    summaryRows.push(`Отклонено: ${readableChange}`);
  }

  if (rejectedChanges.length > 1) {
    summaryRows.push(`Еще отклонений: ${rejectedChanges.length - 1}`);
  }
}

function formatRejectedChange(change: Record<string, unknown>): string | null {
  const path = readString(change.path);
  const reason = readString(change.reason);

  if (path && reason) {
    return `${path} - ${reason}`;
  }

  return path ?? reason;
}

function buildSubjectiveProposalStatusSummary(
  items: readonly StorySubjectiveProposalsDebug['items'][number][],
): string | null {
  const counts = new Map<string, number>();

  for (const item of items) {
    const status = readString(item.status);

    if (status) {
      counts.set(status, (counts.get(status) ?? 0) + 1);
    }
  }

  const statusParts = SUBJECTIVE_PROPOSAL_STATUS_ORDER.map((status) => {
    const count = counts.get(status) ?? 0;

    return count > 0 ? `${status} ${count}` : null;
  }).filter((part): part is string => part !== null);

  return statusParts.length > 0 ? `Статусы: ${statusParts.join(', ')}` : null;
}

function appendSubjectiveProposalQualitySummary(
  summaryRows: string[],
  quality: StorySubjectiveProposalsDebug['quality'],
): void {
  if (!isRecord(quality)) {
    return;
  }

  const input = readNumber(quality.input);
  const kept = readNumber(quality.kept);

  if (input !== null && kept !== null) {
    summaryRows.push(`Качество: kept ${kept} / input ${input}`);
  }

  if (!isRecord(quality.suppressed)) {
    return;
  }

  const confidence = readNumber(quality.suppressed.confidence);
  const weak = readNumber(quality.suppressed.weak);
  const cap = readNumber(quality.suppressed.cap);

  if (confidence !== null && weak !== null && cap !== null) {
    summaryRows.push(`Отфильтровано: confidence ${confidence}, weak ${weak}, cap ${cap}`);
  }
}

function formatCharacterAgentRunIdentity(
  run: StoryCharacterAgentsDebug['runs'][number],
): string | null {
  const displayName =
    readNestedString(run, ['sanitizedIntent', 'displayName']) ??
    readFirstString(run, ['displayName']);
  const refSlug = readFirstString(run, ['refSlug']);
  const runId = readFirstString(run, ['runId']);

  if (displayName && refSlug) {
    return `${displayName} (${refSlug})`;
  }

  return displayName ?? refSlug ?? runId;
}

function readFirstString(record: Record<string, unknown>, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = readString(record[key]);

    if (value) {
      return value;
    }
  }

  return null;
}

function readNestedString(value: unknown, path: readonly string[]): string | null {
  let current: unknown = value;

  for (const key of path) {
    if (!isRecord(current)) {
      return null;
    }

    current = current[key];
  }

  return readString(current);
}

function readString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();

  return trimmed.length > 0 ? trimmed : null;
}

function readNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
