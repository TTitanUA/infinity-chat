import type {
  StoryAgenticDebug,
  StoryCharacterAgentsDebug,
  StoryChoiceGenerationDebug,
  StoryMechanicsDebug,
  StorySubjectiveProposalsDebug,
} from '../story-session-model';

export type StoryDebugSectionId =
  | 'scene-state'
  | 'choices'
  | 'agentic'
  | 'character-agents'
  | 'subjective-proposals';

export type StoryDebugSection = {
  readonly id: StoryDebugSectionId;
  readonly title: string;
  readonly summaryRows: readonly string[];
  readonly emptyText?: string;
  readonly rawLabel?: string;
  readonly rawValue?: unknown;
};

export function buildStoryDebugSections(input: {
  readonly agentic: StoryAgenticDebug | null;
  readonly characterAgents: StoryCharacterAgentsDebug | null;
  readonly choiceGeneration: StoryChoiceGenerationDebug | null;
  readonly sceneState: StoryMechanicsDebug | null;
  readonly subjectiveProposals: StorySubjectiveProposalsDebug | null;
}): readonly StoryDebugSection[] {
  const sections: StoryDebugSection[] = [buildSceneStateSection(input.sceneState)];

  if (input.choiceGeneration) {
    sections.push(buildChoicesSection(input.choiceGeneration));
  }

  if (input.agentic) {
    sections.push(buildAgenticSection(input.agentic));
  }

  if (input.characterAgents) {
    sections.push(buildCharacterAgentsSection(input.characterAgents));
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
  }

  return {
    id: 'scene-state',
    title: 'Состояние сцены',
    summaryRows,
    rawLabel: 'sceneState',
    rawValue: sceneState,
  };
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

function buildSubjectiveProposalsSection(
  subjectiveProposals: StorySubjectiveProposalsDebug,
): StoryDebugSection {
  return {
    id: 'subjective-proposals',
    title: 'Предложения психики',
    summaryRows: [
      `Статус: ${subjectiveProposals.status}`,
      `Предложений: ${subjectiveProposals.items.length}`,
    ],
    rawLabel: 'subjectiveProposals',
    rawValue: subjectiveProposals,
  };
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
