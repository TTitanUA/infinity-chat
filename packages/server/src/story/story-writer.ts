import {
  formatStoryCandidateLine,
  formatStorySceneConditionLines,
  type StoryCandidate,
  type StoryNpcPublicOutput,
} from '@shared/story-scene-memory';
import { formatStoryScenePositionSummary, type StoryScenePosition } from '@shared/story-state';
import type { StoryPublicPlayerStimulus, StoryWriterSceneView } from '@shared/story-turn-firewall';

/**
 * Писатель хода v2 (шаг 8 пайплайна — см. `00plans/story-turn-loop-v2-plan.md`).
 *
 * Здесь — firewall-чистая сборка того, что видит писатель: shared-срез сцены, PUBLIC-выходы НПС,
 * публичный стимул игрока (без `(Я:)`), реранкнутый top-k и одно прошлое сообщение для манеры.
 * Приватка (NpcPrivateProposal, приватные слои, `(Я:)`) сюда структурно не попадает — типы входа
 * её не несут. Сам стрим прозы делает существующий conversation-runner; здесь — только промпт.
 */

// Сколько последних битов сцены видит писатель: короткая хроника «что уже случилось» против
// повторов/переоткрытий (планнер видит 12 — писателю хватает свежего хвоста).
export const STORY_WRITER_RECENT_BEATS = 6;

// Запрос на реранк под писателя: бит + кто present + действие игрока.
export function buildStoryWriterRerankQuery(input: {
  readonly beatHint: string | null;
  readonly present: readonly string[];
  readonly visibleAction: string;
}): string {
  const presentLine = input.present.length > 0 ? `present: ${input.present.join(', ')}` : null;

  return [input.beatHint, presentLine, input.visibleAction]
    .map((part) => part?.trim() ?? '')
    .filter((part) => part.length > 0)
    .join('. ');
}

export type StoryWriterTurnInput = {
  readonly sceneView: StoryWriterSceneView;
  readonly topK: readonly StoryCandidate[];
  readonly npcPublicOutputs: readonly StoryNpcPublicOutput[];
  readonly stimulus: StoryPublicPlayerStimulus;
  readonly priorAssistantMessage: string | null;
  readonly entityLabels?: ReadonlyMap<string, string>;
  // Ф3 turn-taking: present-НПС, которых планировщик НЕ выбрал в этот ход (говорили другие). Идут
  // писателю отдельным блоком, чтобы они не исчезали из кадра и им не выдумывались реплики.
  readonly silentNpcEntityIds?: readonly string[];
  // Ф2→Ф3: подмножество silentNpcEntityIds, к кому стимул был обращён по смыслу (stimulusRead.targets),
  // но кап оставил молчащими — помечаются «(к нему обратились)», их молчание = заметный бит.
  readonly addressedSilentNpcEntityIds?: readonly string[];
  // Ф4: подмножество silentNpcEntityIds, выбранное планировщиком «на фоне» — помечаются «(фон)»,
  // писатель даёт им короткий невербальный штрих без реплик.
  readonly backgroundNpcEntityIds?: readonly string[];
  // Ф7 turn-taking (schisming): параллельные разговоры в этот ход (связные компоненты реактор-DAG).
  // Подаётся ТОЛЬКО когда сцена реально распалась (≥2 группы) — иначе undefined (блок не печатается),
  // чтобы малые сцены получали байт-в-байт прежний промпт. Группы = списки entityId собеседников.
  readonly conversationClusters?: readonly (readonly string[])[];
  // Ф5 (G-A): участники сетапа сцены, которых уже нет в present (ушли по ходу игры — нарративно или
  // через OOC/пульт). Подаётся ТОЛЬКО когда кто-то реально ушёл — иначе undefined/пусто (блок не
  // печатается, промпт байт-в-байт прежний).
  readonly departedEntityIds?: readonly string[];
  // Скрытое присутствие: кто в сцене скрыт (подслушивает) и ОСТАЁТСЯ скрытым в этот ход. Писатель
  // всеведущ и знает о них, но пока персонаж скрыт — его нельзя называть в прозе: транскрипт хода
  // читают НПС следующего хода, и имя выдало бы скрытого всей сцене. Пусто/omit — блока нет.
  readonly concealedEntityIds?: readonly string[];
  // Скрытое присутствие: кто в ЭТОТ ход сознательно раскрывает себя (его публичный выход есть в
  // npcPublicOutputs) — писатель показывает момент обнаружения. Пусто/omit — блока нет.
  readonly revealedEntityIds?: readonly string[];
};

// Инструкция писателю на ход: единственный turn-specific блок промпта стрима (системный промпт
// проекта/канон собираются отдельно). Содержит ТОЛЬКО публичное.
export function buildStoryWriterTurnInstruction(input: StoryWriterTurnInput): string {
  const { shared } = input.sceneView;
  const labelOf = (entityId: string): string => input.entityLabels?.get(entityId) ?? entityId;
  // Жёстко скоупим наблюдаемое состояние на present: позиции/состояния персонажей, выведенных из
  // кадра (тумблер «в кадре» / OOC), НЕ должны доходить до писателя — иначе он продолжает их
  // описывать и давать им реплики, хотя их в сцене уже нет (баг пульта: present из 2 персонажей,
  // а отключённый всё равно «участвует»). Раньше скоупились только conditions, но не positions.
  const presentSet = new Set(shared.present);
  const presentPositions = shared.positions.filter((entry) => presentSet.has(entry.entityId));
  const concealedSet = new Set(input.concealedEntityIds ?? []);
  const positionByEntityId = new Map(shared.positions.map((entry) => [entry.entityId, entry]));

  return [
    'Ты пишешь прозу следующего бита интерактивной истории. Пиши только прозу — без списков, JSON и служебных пометок.',
    'Источник истины — актуальное состояние сцены ниже. Не сбрасывай уже установленное (локация, предметы, позы, расположение): оно сохраняется между ходами.',
    'positions и conditions — жёсткие физические ограничения. Не давай персонажу действий, несовместимых с его позой/расположением/состоянием (например: тот, кто стоит спиной, не «смотрит на» собеседника без явного поворота; связанный/удерживаемый не двигается свободно). Если поза меняется — сначала опиши само движение.',
    'В сцене физически присутствуют ТОЛЬКО персонажи из present. Не давай реплик, действий, взглядов или внутренних состояний тем, кого нет в present — даже если они фигурировали в предыдущем фрагменте прозы или в памяти: считай, что они ушли или находятся вне сцены. Не возвращай их в кадр по своей инициативе.',
    'Не выдумывай скрытые мотивации или факты сверх данного. Реакции НПС бери только из их публичных выходов ниже — у тебя нет доступа к их приватным мыслям.',
    'Ни один персонаж не обращается к самому себе и не отвечает на собственную реплику: реплики, взгляды и реакции всегда направлены на ДРУГИХ участников. Каждую реплику приписывай ровно тому персонажу, чей это публичный выход.',
    'Не давай каждому присутствующему персонажу действие или реплику каждый ход; часть может оставаться на фоне. Избегай дословного повтора недавних жестов.',
    'Промолчавшие в этот ход НПС (список ниже) НЕ исчезли — они по-прежнему в сцене. Можешь отметить их присутствие лёгким штрихом (жест, взгляд, продолжение прежнего занятия) или оставить на фоне, но НЕ придумывай им реплик и не делай молчащего центром. Молчание — часть сцены, а не «персонажа тут нет». Если промолчавший помечен «(к нему обратились)» — покажи его молчание как заметный бит (пауза, отведённый взгляд, уклонение): это осмысленный отказ ответить, а не игнор. Помеченный «(фон)» — дай короткий НЕВЕРБАЛЬНЫЙ штрих (кивок, усмешка, переглядывание), без реплик и без новых фактов.',
    'OOC — авторская директива на ход: учитывай направление, но не превращай её в реплику или действие персонажа.',
    '',
    'Состояние сцены:',
    `location: ${shared.location}`,
    `timeBlock: ${shared.timeBlock ?? 'none'}`,
    `present: ${formatStoryWriterList(
      shared.present.map((entityId) =>
        concealedSet.has(entityId) ? `${labelOf(entityId)} (скрыт)` : labelOf(entityId),
      ),
    )}`,
    // Осознание сцены (Волна 1): завязка раньше жила только в system-промпте (openingSituation) и
    // спорила со свежей turn-инструкцией; хвост битов писателю не подавался вовсе — «состояние
    // есть, истории нет» (проза переоткрывала уже случившееся).
    `objective: ${shared.objective ?? 'none'}`,
    `currentThread: ${shared.currentThread ?? 'none'}`,
    `tone: ${shared.tone ?? 'none'}`,
    `tempo: ${shared.tempo ?? 'none'}`,
    `objectStates: ${formatStoryWriterObjectStates(shared.objectStates)}`,
    `positions: ${formatStoryWriterPositions(presentPositions, labelOf)}`,
    `conditions: ${formatStoryWriterList(
      formatStorySceneConditionLines(shared.conditions ?? {}, shared.present, labelOf),
    )}`,
    `openQuestions: ${formatStoryWriterList(
      shared.openQuestions
        .filter((question) => question.status === 'open')
        .map((question) => question.text),
    )}`,
    `recentBeats (это уже случилось — не переоткрывай): ${formatStoryWriterList(
      shared.beats.slice(-STORY_WRITER_RECENT_BEATS).map((beat) => beat.text),
    )}`,
    ...formatStoryWriterSceneChangesBlock(shared.sceneChanges ?? []),
    '',
    `Действие игрока: ${input.stimulus.visibleAction || 'none'}`,
    `OOC-директива: ${input.stimulus.oocDirective || 'none'}`,
    '',
    'Публичные выходы НПС в этот ход (только это видно снаружи):',
    formatStoryWriterPublicOutputs(input.npcPublicOutputs, labelOf),
    ...formatStoryWriterClusterBlock(input.conversationClusters ?? [], labelOf),
    '',
    'Присутствуют, но промолчали в этот ход (в кадре, реплик им не придумывай):',
    formatStoryWriterSilentNpcs(
      input.silentNpcEntityIds ?? [],
      new Set(input.addressedSilentNpcEntityIds ?? []),
      new Set(input.backgroundNpcEntityIds ?? []),
      labelOf,
    ),
    ...formatStoryWriterDepartedBlock(input.departedEntityIds ?? [], labelOf),
    ...formatStoryWriterConcealedBlock(
      input.concealedEntityIds ?? [],
      positionByEntityId,
      labelOf,
    ),
    ...formatStoryWriterRevealedBlock(input.revealedEntityIds ?? [], labelOf),
    '',
    'Релевантная память (top-k):',
    input.topK.length === 0
      ? 'none'
      : input.topK.map((candidate) => formatStoryCandidateLine(candidate)).join('\n'),
    '',
    'Предыдущий фрагмент прозы (только для манеры, не копируй):',
    input.priorAssistantMessage?.trim() ? input.priorAssistantMessage.trim() : 'none',
  ].join('\n');
}

function formatStoryWriterPublicOutputs(
  outputs: readonly StoryNpcPublicOutput[],
  labelOf: (entityId: string) => string,
): string {
  if (outputs.length === 0) {
    return 'none';
  }

  return outputs
    .map((output) => {
      const parts = [
        output.action ? `действие: ${output.action}` : null,
        output.line ? `реплика: ${output.line}` : null,
        output.visibleEmotion ? `видимая эмоция: ${output.visibleEmotion}` : null,
      ].filter((part): part is string => part !== null);

      return `- ${labelOf(output.entityId)}: ${
        parts.length === 0 ? 'без видимого действия' : parts.join('; ')
      }`;
    })
    .join('\n');
}

// Ф3 turn-taking: present-НПС, промолчавшие в этот ход — писателю списком, чтобы не исчезали из кадра.
// Смыслово адресованные, но молчащие (Ф2) помечаются «(к нему обратились)» — их молчание = бит.
function formatStoryWriterSilentNpcs(
  silentNpcEntityIds: readonly string[],
  addressedSilentSet: ReadonlySet<string>,
  backgroundSet: ReadonlySet<string>,
  labelOf: (entityId: string) => string,
): string {
  return silentNpcEntityIds.length === 0
    ? 'none'
    : silentNpcEntityIds
        .map((entityId) => {
          const label = labelOf(entityId);

          if (addressedSilentSet.has(entityId)) {
            return `${label} (к нему обратились)`;
          }

          return backgroundSet.has(entityId) ? `${label} (фон)` : label;
        })
        .join(' | ');
}

// Ф5 (G-A): участников сетапа, которых уже нет в present (ушли по ходу игры), — отдельным блоком,
// чтобы писатель не возвращал их в кадр по инерции прежней прозы/памяти. Печатаем ТОЛЬКО когда кто-то
// реально ушёл — иначе пустой массив (блок отсутствует, промпт байт-в-байт прежний), тот же приём,
// что и у formatStoryWriterClusterBlock.
function formatStoryWriterDepartedBlock(
  departedEntityIds: readonly string[],
  labelOf: (entityId: string) => string,
): string[] {
  if (departedEntityIds.length === 0) {
    return [];
  }

  return [
    '',
    `Покинули сцену: ${departedEntityIds.map(labelOf).join(', ')} — не возвращай их в кадр.`,
  ];
}

// Скрытое присутствие: скрытые (подслушивающие) участники — писателю отдельным блоком. Ключевое
// правило — НЕ называть скрытого в прозе: финальная проза хода попадает в транскрипт, который на
// следующем ходу читают НПС, и имя выдало бы скрытого всей сцене. Печатаем ТОЛЬКО когда скрытые
// есть (иначе промпт байт-в-байт прежний).
function formatStoryWriterConcealedBlock(
  concealedEntityIds: readonly string[],
  positionByEntityId: ReadonlyMap<string, StoryScenePosition>,
  labelOf: (entityId: string) => string,
): string[] {
  if (concealedEntityIds.length === 0) {
    return [];
  }

  const entries = concealedEntityIds
    .map((entityId) => {
      const anchor = positionByEntityId.get(entityId)?.anchor?.trim() ?? '';

      return `${labelOf(entityId)}${anchor.length > 0 ? ` (${anchor})` : ''}`;
    })
    .join(', ');

  return [
    '',
    `Скрыто присутствуют и подслушивают: ${entries}. Персонажи сцены о них НЕ знают. В прозе этого хода НЕ называй скрытых по имени, не описывай их действий и не выдавай их присутствия поведением других персонажей (никаких «кто-то наблюдает», косых взглядов в их сторону и т.п.) — для читателя сцена выглядит так, будто их здесь нет. Реплик и действий скрытым не пиши.`,
  ];
}

// Скрытое присутствие: сознательное раскрытие в этот ход — публичный выход скрытого уже в списке
// выходов, писателю нужно показать сам момент обнаружения.
function formatStoryWriterRevealedBlock(
  revealedEntityIds: readonly string[],
  labelOf: (entityId: string) => string,
): string[] {
  if (revealedEntityIds.length === 0) {
    return [];
  }

  return [
    '',
    `Раскрывают себя в этот ход: ${revealedEntityIds
      .map(labelOf)
      .join(', ')} — до сих пор этот персонаж скрыто присутствовал в сцене (подслушивал), остальные о нём не знали. Покажи момент обнаружения: как он выдаёт себя (его публичный выход выше) и как присутствующие внезапно осознают, что он был здесь и всё слышал.`,
  ];
}

// Ф7 turn-taking (schisming): параллельные разговоры — писателю отдельным блоком, чтобы он не сливал
// независимые нити в один общий обмен репликами. Печатаем ТОЛЬКО при реальном расколе сцены (≥2 групп);
// иначе пустой массив (блок отсутствует, промпт не меняется). Ведущая пустая строка отделяет блок.
function formatStoryWriterClusterBlock(
  clusters: readonly (readonly string[])[],
  labelOf: (entityId: string) => string,
): string[] {
  if (clusters.length < 2) {
    return [];
  }

  return [
    '',
    'Параллельные разговоры в этот ход (разные группы говорят о своём одновременно — покажи их как отдельные нити, НЕ сливай в один общий обмен репликами):',
    ...clusters.map(
      (cluster, index) => `- разговор ${index + 1}: ${cluster.map(labelOf).join(', ')}`,
    ),
  ];
}

// Осознание сцены (Волна 1): хвост структурных изменений (пришёл/ушёл/сменилось место) — раньше
// журнал sceneChanges не подавался никому. Печатаем ТОЛЬКО при непустом хвосте (иначе промпт
// байт-в-байт прежний — тот же приём, что у departed/cluster-блоков).
function formatStoryWriterSceneChangesBlock(
  sceneChanges: readonly { readonly detail: string }[],
): string[] {
  if (sceneChanges.length === 0) {
    return [];
  }

  return [`sceneChanges (недавние перемены): ${sceneChanges.map((entry) => entry.detail).join(' | ')}`];
}

function formatStoryWriterObjectStates(
  objectStates: StoryWriterSceneView['shared']['objectStates'],
): string {
  return objectStates.length === 0
    ? 'none'
    : objectStates.map((entry) => `${entry.label}: ${entry.state}`).join(' | ');
}

// Позы v2: композит «стойка, якорь» + одежда отдельной пометкой. Запись без заполненных слотов
// (теоретический мусор) рендерится прочерком, а не падает.
function formatStoryWriterPositions(
  positions: StoryWriterSceneView['shared']['positions'],
  labelOf: (entityId: string) => string,
): string {
  return positions.length === 0
    ? 'none'
    : positions
        .map((entry) => {
          const summary = formatStoryScenePositionSummary(entry) ?? '—';
          const outfit = entry.outfit ? `; одежда: ${entry.outfit}` : '';

          return `${labelOf(entry.entityId)}: ${summary}${outfit}`;
        })
        .join(' | ');
}

function formatStoryWriterList(values: readonly string[]): string {
  return values.length === 0 ? 'none' : values.join(' | ');
}
