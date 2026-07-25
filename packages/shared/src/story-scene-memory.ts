import { z } from 'zod';
import type { StoryAgenticInputSplit } from './story-agentic-input';
import type {
  StorySceneBeat,
  StorySceneChangeEntry,
  StorySceneCondition,
  StorySceneObjectState,
  StorySceneOpenQuestion,
  StoryScenePosition,
} from './story-state';
import type { StorySubjectiveKind, StorySubjectiveState } from './story-subjective';

/**
 * Контрактные типы пайплайна хода сцены v2 (см. `00plans/story-turn-loop-v2-plan.md`).
 *
 * Здесь живут типы, которые пересекают стадии пайплайна: ввод игрока, память сцены (read-model),
 * строка-кандидат для реранкера, публичный/приватный выход НПС и контракт планировщика.
 * Persisted-состояние сцены (snapshot) — в `story-state.ts`; здесь — то, что собирается на ход.
 */

// --- Ввод игрока -------------------------------------------------------------
// Ход всегда приходит текстом (без id). Парсинг каналов (`(Я:)`/`(OOC:)`) — в
// `splitStoryAgenticInput`. Маппинг полей плана → реализации:
//   visibleAction  → playerAction
//   selfReport(Я:) → playerSelfReport
//   oocDirective   → oocDirective
export type StoryPlayerInput = StoryAgenticInputSplit;

// --- Строка-кандидат для реранкера ------------------------------------------
export const storyCandidateKindValues = ['mem', 'canon', 'rel', 'thread', 'fact'] as const;

export const storyCandidateSchema = z
  .object({
    id: z.string().trim().min(1).max(120),
    kind: z.enum(storyCandidateKindValues),
    subjectEntityId: z.string().trim().min(1).max(80).optional(),
    // Секрет: кандидат виден ТОЛЬКО своему холдеру (через subjectEntityId), но дополнительно
    // не попадает к всеведущему писателю — чтобы приватная связь/факт не утекли в видимую прозу.
    // NPC-firewall режет по subjectEntityId; писатель реранкает нескоупленный пул, поэтому ему
    // нужен отдельный фильтр `selectStoryCandidatesForNarrator`.
    secret: z.boolean().optional(),
    text: z.string().trim().min(1).max(600),
  })
  .strict();

export type StoryCandidateKind = z.output<typeof storyCandidateSchema>['kind'];
export type StoryCandidate = z.output<typeof storyCandidateSchema>;

/**
 * Самодостаточная строка кандидата: `[kind:id] text`. Реранкер сопоставляет именно текст,
 * поэтому он должен быть без «висячих» местоимений (субъект/владелец уже внутри текста).
 */
export function formatStoryCandidateLine(candidate: StoryCandidate): string {
  return `[${candidate.kind}:${candidate.id}] ${candidate.text}`;
}

// --- Публичный выход НПС (единственное, что пересекает firewall) -------------
// Строго `{ entityId, action, line, visibleEmotion }` — без `publicIntent` и любого
// полу-приватного. `.strict()` ловит лишние ключи на парсинге выхода модели.
export const storyNpcPublicOutputSchema = z
  .object({
    entityId: z.string().trim().min(1).max(80),
    action: z.string().trim().min(1).max(800).nullable().default(null),
    line: z.string().trim().min(1).max(1_200).nullable().default(null),
    visibleEmotion: z.string().trim().min(1).max(200).nullable().default(null),
  })
  .strict();

export type StoryNpcPublicOutput = z.output<typeof storyNpcPublicOutputSchema>;

// --- Приватный пропозал НПС (никогда не выходит за пределы экстракта 9b) ------
export type StoryNpcPsycheSignal = {
  readonly kind: StorySubjectiveKind;
  readonly stateKey: string;
  readonly summary: string;
  readonly targetEntityId?: string | null;
  // Агент-самоотчёт несёт эти поля (см. storyCharacterAgentPsycheSignalSchema); сохраняем их, чтобы
  // 'agent'-пропозал в очереди ревью имел реальные evidence/confidence, а не дефолты.
  readonly evidence?: readonly string[];
  readonly confidence?: number;
  readonly polarity?: number;
  readonly band?: number | null;
  readonly rationale?: string;
};

export type StoryNpcPerceptionDelta = {
  readonly text: string;
};

export type StoryNpcPrivateProposal = {
  readonly entityId: string;
  readonly psycheSignals: readonly StoryNpcPsycheSignal[];
  readonly perceptionDeltas: readonly StoryNpcPerceptionDelta[];
};

// --- Контракт планировщика (DAG) --------------------------------------------
export const storyPlannerDagNodeSchema = z
  .object({
    npcEntityId: z.string().trim().min(1).max(80),
    dependsOn: z.array(z.string().trim().min(1).max(80)).max(16).default([]),
    initiative: z.boolean().optional(),
  })
  .strict();

// Ф2 turn-taking: разбор стимула игрока планировщиком. Речевой акт + смысловые адресаты (present-НПС,
// к кому стимул обращён по смыслу — даже без имени). targets = МЯГКИЙ пол реакции в
// normalizeStoryReactorPlan (идут после именных адресатов, но кап не поднимают).
export const storyStimulusSpeechActSchema = z.enum([
  'question',
  'accusation',
  'request',
  'greeting',
  'statement',
  'other',
]);

export const storyPlannerStimulusReadSchema = z
  .object({
    speechAct: storyStimulusSpeechActSchema.default('other'),
    targets: z.array(z.string().trim().min(1).max(80)).max(16).default([]),
  })
  .strict();

export const storyPlannerOutputSchema = z
  .object({
    dag: z.array(storyPlannerDagNodeSchema).max(32),
    beatHint: z.string().trim().min(1).max(600).nullable().default(null),
    // optional (не default null): чтобы конструирование StoryPlannerOutput без stimulusRead
    // оставалось валидным по типам; отсутствие/null → нет смыслового пола (нормализатор чистит).
    stimulusRead: storyPlannerStimulusReadSchema.nullable().optional(),
    // Ф4 turn-taking: present-НПС, которые НЕ берут слово (не в dag), но заметно реагируют невербально
    // «на фоне» (кивок, усмешка). Агент для них НЕ зовётся — это подсказка писателю. optional (см. выше).
    background: z.array(z.string().trim().min(1).max(80)).max(16).optional(),
  })
  .strict();

export type StoryPlannerDagNode = z.output<typeof storyPlannerDagNodeSchema>;
export type StoryPlannerOutput = z.output<typeof storyPlannerOutputSchema>;
export type StoryPlannerStimulusRead = z.output<typeof storyPlannerStimulusReadSchema>;

// --- Память сцены (read-model, собирается на ход) ----------------------------
// Общий слой собирается из snapshot.scene + статичного sceneSetup (тон/темп);
// приватный слой — из субъективной системы + perceptionLog (окно).
export type StoryScenePerceptionLogEntry = {
  readonly turnIndex: number;
  readonly text: string;
};

export type StoryScenePrivateMemory = {
  readonly entityId: string;
  readonly perceptionLog: readonly StoryScenePerceptionLogEntry[];
  readonly psyche: readonly StorySubjectiveState[];
  readonly goals: readonly string[];
  readonly relationshipDeltas: readonly string[];
};

export type StorySceneSharedMemory = {
  readonly location: string;
  readonly timeBlock: string | null;
  readonly present: readonly string[];
  // Скрытое присутствие (подслушивание): подмножество present «в сцене, но не обнаружен».
  // В срезах открытых НПС это поле ПУСТОЕ, а сами скрытые вырезаны из present/positions/conditions
  // (см. concealStorySceneSharedMemoryForOpenNpc). optional — back-compat для сборщиков вне рантайма.
  readonly concealedPresent?: readonly string[];
  readonly currentThread: string | null;
  readonly tone: string | null;
  readonly tempo: string | null;
  readonly objectStates: readonly StorySceneObjectState[];
  readonly positions: readonly StoryScenePosition[];
  readonly openQuestions: readonly StorySceneOpenQuestion[];
  readonly beats: readonly StorySceneBeat[];
  // Наблюдаемые теги-состояния на персонажа (entityId → активные состояния). Видят все стадии.
  readonly conditions: Readonly<Record<string, readonly StorySceneCondition[]>>;
  // Осознание сцены: завязка (scene.objective = openingSituation) — раньше доезжала только до
  // писателя, из-за чего НПС на первых ходах не знали, «зачем мы здесь собрались». optional —
  // back-compat для сборщиков вне рантайма (тесты, легаси-пути).
  readonly objective?: string | null;
  // Осознание сцены: хвост структурных изменений (пришёл/ушёл/сменилось место) — раньше журнал
  // sceneChanges писался в снапшот, но не подавался ни одному потребителю.
  readonly sceneChanges?: readonly StorySceneChangeEntry[];
};

/**
 * Строки-состояния для промпта: `<label>: <tag>[ (severity)] (с хода N)` по каждому перечисленному
 * персонажу с активными состояниями. Чистый формат, общий для НПС и писателя. `entityIds` задаёт
 * и набор, и порядок (обычно — present сцены).
 */
export function formatStorySceneConditionLines(
  conditions: Readonly<Record<string, readonly StorySceneCondition[]>>,
  entityIds: readonly string[],
  labelOf: (entityId: string) => string,
): string[] {
  const lines: string[] = [];

  for (const entityId of entityIds) {
    const entries = conditions[entityId];

    if (entries === undefined || entries.length === 0) {
      continue;
    }

    const formatted = entries.map(formatStorySceneConditionEntry).join(', ');
    lines.push(`${labelOf(entityId)}: ${formatted}`);
  }

  return lines;
}

function formatStorySceneConditionEntry(condition: StorySceneCondition): string {
  const severity = condition.severity ? ` (${condition.severity})` : '';

  return `${condition.tag}${severity} (с хода ${condition.since})`;
}

export type StorySceneMemory = {
  readonly shared: StorySceneSharedMemory;
  readonly private: Readonly<Record<string, StoryScenePrivateMemory>>;
};
