import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type { JsonValue } from '@shared/ipc';
import { storyCharacterAgentPsycheSignalSchema } from '@shared/story-character-intent';
import type { StoryInitiativeScale, StoryVoiceScale } from '@shared/story-scene-settings';
import {
  formatStoryScenePositionSummary,
  isStoryConditionObservable,
  type StorySceneCondition,
  type StoryScenePosition,
} from '@shared/story-state';
import {
  formatStorySceneConditionLines,
  type StoryCandidate,
  type StoryNpcPrivateProposal,
  type StoryNpcPublicOutput,
} from '@shared/story-scene-memory';
import {
  toStoryNpcPublicOutput,
  type StoryNpcSceneView,
  type StoryPublicPlayerStimulus,
} from '@shared/story-turn-firewall';
import { z } from 'zod';
import { extractStoryJsonObject, toStoryStageTrace, type StoryStageTrace } from './story-llm-json';
import {
  collectStoryPrivateFragments,
  redactStoryPrivateNullable,
} from './story-private-redaction';

/**
 * Агент НПС хода v2 (шаг 6 пайплайна — см. `00plans/story-turn-loop-v2-plan.md`).
 *
 * Видит свой приватный слой + shared-срез + top-k реранкнутой памяти + PUBLIC-выходы предков по
 * DAG + публичный стимул игрока (без `(Я:)`). Отдаёт firewall-разнесённый выход: NpcPublicOutput
 * (action/line/visibleEmotion — единственное, что пересекает firewall) и NpcPrivateProposal
 * (психо-сигналы + сдвиги восприятия — только в экстракт). retry×3 → degrade-to-background.
 */

export const STORY_NPC_AGENT_MAX_ATTEMPTS = 3;

// Сколько последних битов сцены видит НПС (короткая хроника «что уже случилось»; полная
// последовательность — забота планировщика/писателя, НПС хватает свежего хвоста).
export const STORY_NPC_RECENT_BEATS = 3;

export type StoryNpcAgentPersona = {
  readonly entityId: string;
  readonly displayName: string;
  // Ф6.1: отыгрыш растворён в атрибуты сущности — характер приходит из profileContextBlock
  // (L1-атрибуты), включая стоящие цели (attributes.goals). Персона держит только per-scene
  // оркестрацию: `initiative`/`voice`/`boundaries` приходят с актёра сцены. `privateRedactionText` —
  // приватные атрибуты для firewall-редакции.
  readonly initiative: StoryInitiativeScale;
  // Многословность реплик (оркестрация, не характер): краткость↔развёрнутость. Манера речи/акцент —
  // в L1-атрибуте `manners`, приходит через profileContextBlock; voice не дублирует его.
  readonly voice: StoryVoiceScale;
  // Границы/табу именно на эту сцену (per-scene, с актёра). Стоящие границы персонажа приходят
  // отдельно через profileContextBlock (attributes.boundaries).
  readonly boundaries: readonly string[];
  readonly privateRedactionText: string;
};

export type StoryNpcAgentOutcome = {
  readonly status: 'ok' | 'degraded';
  readonly public: StoryNpcPublicOutput;
  readonly private: StoryNpcPrivateProposal;
  readonly error?: string;
};

// Приватный асайд игрока (`(Приватно <Адресат>: ...)`, in-scene firewall): 'addressed' — этот НПС и
// есть адресат (получает полный приватный текст); 'observed' — асайд был, но не ему (получает
// заранее отредактированную фразу-наблюдение, полного текста не видит).
export type StoryNpcAgentPlayerAside = {
  readonly mode: 'addressed' | 'observed';
  readonly text: string;
};

// Локалка — зона повышенного рендома: она плохо держит строгую JSON-схему (особенно вложенные
// psycheSignals). Поэтому парсинг максимально прощающий: любой JSON-объект даёт валидный выход
// (поля коэрсятся, синонимы ключей принимаются, кривые psycheSignals best-effort отбрасываются).
// Глубокую психику всё равно добирает фоновый экстракт (шаг 5/9b) из финальной прозы.
type StoryNpcPsycheSignalData = z.output<typeof storyCharacterAgentPsycheSignalSchema>;

type GeneratedNpcOutput = {
  readonly action: string | null;
  readonly line: string | null;
  readonly visibleEmotion: string | null;
  readonly perception: readonly string[];
  readonly psycheSignals: readonly StoryNpcPsycheSignalData[];
};

const LINE_KEYS = ['line', 'speech', 'say', 'says', 'reply', 'dialogue', 'utterance'] as const;
const ACTION_KEYS = ['action', 'act', 'deed', 'behavior'] as const;
const EMOTION_KEYS = ['visibleEmotion', 'emotion', 'feeling', 'mood'] as const;
const PERCEPTION_KEYS = ['perception', 'noticed', 'observations'] as const;

function parseGeneratedNpcOutput(raw: Record<string, unknown>): GeneratedNpcOutput {
  return {
    action: coerceNullableString(pickStoryField(raw, ACTION_KEYS)),
    line: coerceNullableString(pickStoryField(raw, LINE_KEYS)),
    visibleEmotion: coerceNullableString(pickStoryField(raw, EMOTION_KEYS)),
    perception: coerceStringArray(pickStoryField(raw, PERCEPTION_KEYS)),
    psycheSignals: coercePsycheSignals(raw.psycheSignals ?? raw.signals),
  };
}

function pickStoryField(raw: Record<string, unknown>, keys: readonly string[]): unknown {
  for (const key of keys) {
    if (raw[key] !== undefined && raw[key] !== null) {
      return raw[key];
    }
  }

  return null;
}

function coerceNullableString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();

  return trimmed.length === 0 ? null : trimmed.slice(0, 1_200);
}

function coerceStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => entry.trim().slice(0, 400))
    .filter((entry) => entry.length > 0)
    .slice(0, 8);
}

function coercePsycheSignals(value: unknown): StoryNpcPsycheSignalData[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const signals: StoryNpcPsycheSignalData[] = [];

  for (const entry of value) {
    const parsed = storyCharacterAgentPsycheSignalSchema.strip().safeParse(entry);

    if (parsed.success) {
      signals.push(parsed.data);
    }

    if (signals.length >= 8) {
      break;
    }
  }

  return signals;
}

// Когда модель проигнорировала JSON и вернула короткую прозу — спасаем её как реплику, чтобы НПС
// не молчал. Только короткий одиночный ответ: длинные рамбли и обломки JSON не трогаем.
function salvageStoryNpcLine(content: string): string | null {
  const trimmed = content.trim();

  if (trimmed.length === 0 || trimmed.length > 300 || trimmed.includes('{')) {
    return null;
  }

  const firstLine = trimmed.split(/\r?\n/u)[0]?.trim() ?? '';
  const cleaned = firstLine.replace(/^["'«»\s]+|["'«»\s]+$/gu, '').trim();

  return cleaned.length === 0 ? null : cleaned.slice(0, 1_200);
}

function isStoryRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function runStoryNpcAgent(input: {
  readonly adapter: ProviderAdapter;
  readonly providerId: string;
  readonly model: string;
  readonly settings: JsonValue;
  readonly signal?: AbortSignal;
  readonly persona: StoryNpcAgentPersona;
  readonly sceneView: StoryNpcSceneView;
  readonly subjectiveContextBlock: string;
  readonly profileContextBlock?: string;
  // Лейбл привязанной локации-сущности (null/omit — сцена без привязки). Нужен, чтобы связать
  // строку «Место:» с профиль-блоком локации ниже: для маленькой модели связка «Место: X» ↔
  // профиль «X» иначе держится только на совпадении строк, которое экстракт свободно парафразирует.
  readonly locationEntityLabel?: string | null;
  // Участники сетапа, которых сейчас НЕТ в present (ушли по ходу игры): НПС явно говорится, что их
  // здесь физически нет — иначе их профиль и свежие реплики в транскрипте перевешивают отсутствие
  // в «Рядом:», и НПС беседует с пустотой.
  readonly absentEntityIds?: readonly string[];
  // Скрытое присутствие: ЭТОТ НПС скрыт в сцене (подслушивает). anchor — где именно (из его позы),
  // null — без якоря. Контракт раскрытия: непустые action/line = сознательно себя обнаружить;
  // остаться скрытым = action и line null, наблюдения — в noticed/psycheSignals.
  readonly selfConcealed?: { readonly anchor: string | null };
  readonly topK: readonly StoryCandidate[];
  // Объективные связи как гарантированный факт (тип родства и т.п.), вне рерайта (фикс «плавает в
  // родстве»). Общее канон-знание — одни и те же строки для всех НПС сцены.
  readonly relationFacts?: readonly string[];
  readonly ancestorPublicOutputs: readonly StoryNpcPublicOutput[];
  readonly stimulus: StoryPublicPlayerStimulus;
  // Приватный асайд игрока, адресованный именно этому НПС ('addressed') или редактированное
  // наблюдение о чужом асайде ('observed'). Omit — асайдов в этот ход не было вовсе.
  readonly playerAside?: StoryNpcAgentPlayerAside;
  readonly beatHint: string | null;
  readonly initiative: boolean;
  readonly recentTranscript: string;
  readonly entityLabels?: ReadonlyMap<string, string>;
  readonly captureTrace?: (trace: StoryStageTrace) => void;
}): Promise<StoryNpcAgentOutcome> {
  const baseMessages = buildStoryNpcAgentMessages(input);
  let lastContent = '';

  for (let attempt = 1; attempt <= STORY_NPC_AGENT_MAX_ATTEMPTS; attempt += 1) {
    const messages =
      attempt === 1
        ? baseMessages
        : [...baseMessages, { role: 'system' as const, content: STORY_NPC_AGENT_RETRY_HINT }];

    try {
      const completion = await input.adapter.completeChat({
        providerId: input.providerId,
        model: input.model,
        messages,
        settings: input.settings,
        signal: input.signal ?? new AbortController().signal,
      });
      input.captureTrace?.(
        toStoryStageTrace(messages, completion.content, {
          providerId: input.providerId,
          model: input.model,
        }),
      );
      lastContent = completion.content;
      const extracted = extractStoryJsonObject(completion.content);

      // Любой JSON-объект → валидный выход (best-effort), без жёсткого отказа по схеме.
      if (isStoryRecord(extracted)) {
        return toStoryNpcAgentOutcome(input.persona, parseGeneratedNpcOutput(extracted));
      }
    } catch {
      // Падение вызова/парсинга — пробуем следующую попытку.
    }
  }

  // JSON так и не пришёл за все попытки: спасаем короткую прозу как реплику, иначе degrade.
  const salvagedLine = salvageStoryNpcLine(lastContent);

  if (salvagedLine !== null) {
    return toStoryNpcAgentOutcome(input.persona, {
      action: null,
      line: salvagedLine,
      visibleEmotion: null,
      perception: [],
      psycheSignals: [],
    });
  }

  return degradedStoryNpcOutcome(input.persona.entityId);
}

function toStoryNpcAgentOutcome(
  persona: StoryNpcAgentPersona,
  generated: GeneratedNpcOutput,
): StoryNpcAgentOutcome {
  const fragments = collectStoryPrivateFragments(persona.privateRedactionText);
  const publicOutput = toStoryNpcPublicOutput({
    entityId: persona.entityId,
    action: redactStoryPrivateNullable(generated.action, fragments),
    line: redactStoryPrivateNullable(generated.line, fragments),
    visibleEmotion: redactStoryPrivateNullable(generated.visibleEmotion, fragments),
  });

  return {
    status: 'ok',
    public: publicOutput,
    private: {
      entityId: persona.entityId,
      psycheSignals: generated.psycheSignals.map((signal) => ({
        kind: signal.kind,
        stateKey: signal.stateKey,
        summary: signal.summary,
        targetEntityId: signal.targetEntityId,
        evidence: signal.evidence,
        confidence: signal.confidence,
        polarity: signal.polarity,
        band: signal.band,
        rationale: signal.rationale,
      })),
      perceptionDeltas: generated.perception.map((text) => ({ text })),
    },
  };
}

function degradedStoryNpcOutcome(entityId: string): StoryNpcAgentOutcome {
  return {
    status: 'degraded',
    public: { entityId, action: null, line: null, visibleEmotion: null },
    private: { entityId, psycheSignals: [], perceptionDeltas: [] },
    error: 'Агент НПС не вернул ни JSON, ни короткой реплики за 3 попытки.',
  };
}

const STORY_NPC_AGENT_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON по схеме без markdown и пояснений.';

function buildStoryNpcAgentMessages(input: {
  readonly persona: StoryNpcAgentPersona;
  readonly sceneView: StoryNpcSceneView;
  readonly subjectiveContextBlock: string;
  readonly profileContextBlock?: string;
  readonly locationEntityLabel?: string | null;
  readonly absentEntityIds?: readonly string[];
  readonly selfConcealed?: { readonly anchor: string | null };
  readonly topK: readonly StoryCandidate[];
  readonly relationFacts?: readonly string[];
  readonly ancestorPublicOutputs: readonly StoryNpcPublicOutput[];
  readonly stimulus: StoryPublicPlayerStimulus;
  readonly playerAside?: StoryNpcAgentPlayerAside;
  readonly beatHint: string | null;
  readonly initiative: boolean;
  readonly recentTranscript: string;
  readonly entityLabels?: ReadonlyMap<string, string>;
}): ProviderChatMessage[] {
  const { persona, sceneView } = input;
  const labelOf = (entityId: string): string => input.entityLabels?.get(entityId) ?? entityId;

  // --- Кто ты (роль) -------------------------------------------------------
  // Характер берётся из profileContextBlock (L1-атрибуты, Ф6.1) — отдельного поля персоны больше нет.
  const systemLines = [
    `Ты — ${persona.displayName}, персонаж интерактивной истории. Отыгрывай его от первого лица, в характере.`,
  ];

  if (persona.boundaries.length > 0) {
    systemLines.push(`Твои границы: ${persona.boundaries.join('; ')}.`);
  }

  const initiativeHint = formatStoryNpcInitiativeHint(persona.initiative);

  if (initiativeHint !== null) {
    systemLines.push(initiativeHint);
  }

  const voiceHint = formatStoryNpcVoiceHint(persona.voice);

  if (voiceHint !== null) {
    systemLines.push(voiceHint);
  }

  const hiddenState = formatStoryNpcHiddenState(input.subjectiveContextBlock);

  if (hiddenState.length > 0) {
    systemLines.push(
      '',
      'Скрытое (не произноси вслух, но действуй с учётом этого):',
      ...hiddenState,
    );
  }

  systemLines.push(
    '',
    'Как отвечать:',
    'Реши, что ты делаешь и/или говоришь прямо сейчас — коротко, по-русски, в характере.',
    'Если к тебе обратились или есть повод — обязательно дай реплику или действие. Молчи только если это осмысленно.',
    'Описывай только свой ход: не пиши за других персонажей и не давай абзац повествования.',
    'Говори и действуй только от своего лица. Никогда не обращайся к самому себе, не отвечай на собственные прошлые реплики и не упоминай себя как отдельного собеседника — твой собеседник всегда кто-то другой.',
    'Учитывай своё расположение и состояние (поза, к кому повёрнут, чем ограничен в движении): не совершай действий, несовместимых с ними. Если хочешь сменить позу или повернуться — сначала опиши само движение, а не его результат.',
    'Верни ТОЛЬКО JSON, без markdown и пояснений:',
    '{"action": "видимое действие или null", "line": "прямая речь или null", "visibleEmotion": "видимая эмоция или null", "noticed": ["что важного ты подметил в этот ход"], "psycheSignals": [{"kind": "currentThought", "summary": "что ты сейчас чувствуешь, думаешь или хочешь", "targetEntityId": null}]}',
    'Поля noticed и psycheSignals приватные — их не увидят другие персонажи и читатель. Заполняй их, только если в этот ход у тебя действительно что-то изменилось внутри; иначе оставь пустыми ([]).',
    'kind в psycheSignals: currentThought или drive — про тебя самого, targetEntityId null; sentiment/belief/phantom/desiredImage — про кого-то другого, тогда targetEntityId = его id из списка «id персонажей рядом» ниже.',
  );

  // --- Что происходит сейчас (ситуация) ------------------------------------
  // Ситуационный якорь (осознание сцены): связный блок «где ты, что происходит, что с тобой, кто
  // рядом» в начале user-промпта — вместо разрозненных строк, из которых маленькая модель не
  // собирала картину (см. 00plans/story-scene-awareness-plan.md, Волна 1).
  const locationLabel = input.locationEntityLabel?.trim() ?? '';
  const userLines: string[] = [
    `Место: ${sceneView.shared.location}${sceneView.shared.timeBlock ? `, ${sceneView.shared.timeBlock}` : ''}.${
      locationLabel.length > 0 ? ` Описание этого места — в профиле «${locationLabel}» ниже.` : ''
    }`,
  ];

  // Завязка и живая нить: раньше objective/currentThread доезжали только до писателя/планнера —
  // НПС на первых ходах не знал, «зачем мы здесь собрались».
  const objective = sceneView.shared.objective?.trim() ?? '';

  if (objective.length > 0) {
    userLines.push(`Завязка сцены: ${objective}`);
  }

  const currentThread = sceneView.shared.currentThread?.trim() ?? '';

  if (currentThread.length > 0) {
    userLines.push(`Сейчас в сцене: ${currentThread}`);
  }

  const recentBeats = sceneView.shared.beats.slice(-STORY_NPC_RECENT_BEATS);

  if (recentBeats.length > 0) {
    userLines.push('Недавние события сцены:', ...recentBeats.map((beat) => `- ${beat.text}`));
  }

  const sceneChanges = sceneView.shared.sceneChanges ?? [];

  if (sceneChanges.length > 0) {
    userLines.push(
      `Недавно в сцене изменилось: ${sceneChanges.map((entry) => entry.detail).join('; ')}.`,
    );
  }
  if (sceneView.shared.objectStates.length > 0) {
    userLines.push(`Обстановка: ${formatStoryObjectStates(sceneView.shared.objectStates)}.`);
  }

  // Своё положение — во втором лице и отдельно от чужих (раньше тонуло третьим лицом в общей куче
  // «Расположение», где лежали и позы уже ушедших). Позы v2: стойка+якорь одной строкой, одежда —
  // отдельной (она не «поза», но так же липнет в положении).
  const presentSet = new Set(sceneView.shared.present);
  const positionByEntityId = new Map(
    sceneView.shared.positions.map((entry) => [entry.entityId, entry]),
  );
  const selfPosition = positionByEntityId.get(persona.entityId);
  const selfSummary = selfPosition === undefined ? null : formatStoryScenePositionSummary(selfPosition);

  if (selfSummary !== null) {
    userLines.push(`Ты сейчас: ${selfSummary}.`);
  }
  if (selfPosition?.outfit !== undefined) {
    userLines.push(`На тебе: ${selfPosition.outfit}.`);
  }

  // Скрытое присутствие: этот НПС подслушивает. Статус + контракт раскрытия — заговорить или
  // сделать видимое действие означает выдать себя (пайплайн детерминированно снимет скрытость).
  if (input.selfConcealed !== undefined) {
    const anchor = input.selfConcealed.anchor?.trim() ?? '';
    userLines.push(
      '',
      `Ты СКРЫТ${anchor.length > 0 ? ` (${anchor})` : ''}: остальные не знают, что ты здесь. Ты видишь и слышишь всё, что происходит в сцене.`,
      'Пока хочешь оставаться незамеченным — верни action: null и line: null, а свои наблюдения и мысли пиши в noticed и psycheSignals.',
      'Непустые action или line — это сознательное решение выдать себя: тебя сразу обнаружат. Делай это только если твой персонаж действительно решил раскрыться или вмешаться.',
    );
  }

  // Фантом-файрвол субъективки не задет: conditions извлекаются 9a-экстрактом из ФИНАЛЬНОЙ
  // ПУБЛИЧНОЙ прозы, то есть наблюдаемы по построению; интероцепция (psyche) в них не попадает.
  // Свои состояния — отдельным блоком во втором лице.
  const conditionLines = formatStorySceneConditionLines(
    sceneView.shared.conditions ?? {},
    [persona.entityId],
    labelOf,
  );

  if (conditionLines.length > 0) {
    userLines.push('', 'Твоё состояние:', ...conditionLines.map((line) => `- ${line}`));
  }

  // «Кто рядом» — агрегат на соседа (имя — поза; заметное состояние), ТОЛЬКО present: раньше это
  // был голый список имён, позы всех (включая ушедших) лежали отдельно, а наблюдаемая физика
  // соседей («истекает кровью») не подавалась вовсе — сосед был безликой фигурой.
  const neighborIds = sceneView.shared.present.filter((entityId) => entityId !== persona.entityId);

  if (neighborIds.length > 0) {
    userLines.push(
      '',
      'Рядом с тобой:',
      ...neighborIds.map((entityId) =>
        formatStoryNpcNeighborLine({
          label: labelOf(entityId),
          position: positionByEntityId.get(entityId),
          conditions: sceneView.shared.conditions?.[entityId] ?? [],
        }),
      ),
    );
  } else if (presentSet.has(persona.entityId)) {
    userLines.push('', 'Рядом никого нет — ты в этой сцене сейчас один.');
  }

  // Дыра «НПС говорит с пустотой»: писателю блок «Покинули сцену» подавался, а НПС — нет, при том
  // что профиль и свежие реплики ушедшего у НПС перед глазами (профиль-контекст собирается из
  // участников сетапа, транскрипт — из последних ходов). Явно проговариваем отсутствие.
  const absent = (input.absentEntityIds ?? []).map(labelOf);

  if (absent.length > 0) {
    userLines.push(
      '',
      `Физически НЕ в сцене: ${absent.join(', ')} — их здесь сейчас нет. Не обращайся к ним и не жди их реакции; говорить или думать О них — можно.`,
    );
  }
  // Родство/связи как твёрдый факт (вне рерайта): не путай степень родства между персонажами.
  const relationFacts = input.relationFacts ?? [];

  if (relationFacts.length > 0) {
    userLines.push(
      '',
      'Связи между персонажами (факт — не путай и не выдумывай родство):',
      ...relationFacts.map((fact) => `- ${fact}`),
    );
  }

  // Образ сцены (Ф4.2): твой L1 (свой полный профиль + публичные факты о других). Firewall уже
  // вырезал приватные атрибуты чужих — здесь только то, что тебе позволено знать.
  const profileContext = input.profileContextBlock?.trim() ?? '';

  if (profileContext.length > 0) {
    userLines.push('', profileContext);
  }

  // Живые цели на сцену (Ф4.3): что ты сейчас хочешь добиться здесь. Приватны тебе (firewall уже
  // отдал только твои), накапливаются по ходу сцены — отличаются от твоих общих целей выше.
  const sceneGoals = sceneView.self.goals;

  if (sceneGoals.length > 0) {
    userLines.push('', 'Чего ты сейчас добиваешься в этой сцене:', ...sceneGoals.map((goal) => `- ${goal}`));
  }

  const openQuestionRows = sceneView.shared.openQuestions.filter(
    (question) => question.status === 'open',
  );
  const openQuestions = openQuestionRows
    // № 9 п.6: вопрос с тегом адресатов (aboutEntityIds) показываем только релевантному НПС; без
    // тега — сцен-широкий (виден всем). Так из хвоста уходят «вопросы не про этого персонажа».
    // Ф5: свой заданный вопрос автор видит ВСЕГДА (мимо гейта aboutEntityIds).
    // Планировщик/писатель (всеведущие) фильтр не проходят — видят все вопросы.
    .filter(
      (question) =>
        question.aboutEntityIds === undefined ||
        question.aboutEntityIds.length === 0 ||
        question.aboutEntityIds.includes(persona.entityId) ||
        question.askedByEntityId === persona.entityId,
    )
    .map((question) => question.text);

  if (openQuestions.length > 0) {
    userLines.push(`Открытые вопросы: ${openQuestions.join('; ')}.`);
  }
  // Ф5 turn-taking: свой повисший вопрос — прямой нудж вернуться к нити (он в state с прошлого хода ⇒
  // ответа так и не было).
  const myDanglingQuestions = openQuestionRows
    .filter((question) => question.askedByEntityId === persona.entityId)
    .map((question) => question.text);

  if (myDanglingQuestions.length > 0) {
    userLines.push(
      `Ты недавно спросил, но тебе так и не ответили: ${myDanglingQuestions.join('; ')}. Если уместно — вернись к этому: повтори/переформулируй вопрос или отреагируй на то, что тебя проигнорировали.`,
    );
  }
  if (input.topK.length > 0) {
    userLines.push('', 'Что стоит помнить:', ...input.topK.map((candidate) => `- ${candidate.text}`));
  }

  const perceptionLog = sceneView.self.perceptionLog;

  if (perceptionLog.length > 0) {
    userLines.push(
      '',
      'Что ты сам подмечал в этой сцене раньше:',
      ...perceptionLog.map((entry) => `- ${entry.text}`),
    );
  }
  if (input.recentTranscript.trim().length > 0) {
    userLines.push(
      '',
      `Недавно в сцене (это уже произошло; слова и действия ${persona.displayName} здесь — твои собственные, прошлые: не отвечай на них как на чужую реплику):`,
      input.recentTranscript.trim(),
    );
  }

  userLines.push('', `Сейчас игрок: ${input.stimulus.visibleAction || '—'}`);

  // Приватный асайд (in-scene firewall): 'addressed' — этому НПС тихо сказали что-то отдельно;
  // 'observed' — асайд шёл кому-то другому, этот НПС видит только редактированное наблюдение.
  if (input.playerAside?.mode === 'addressed') {
    userLines.push(`Тебе вполголоса (не слышат другие): ${input.playerAside.text}`);
  } else if (input.playerAside?.mode === 'observed') {
    userLines.push(input.playerAside.text);
  }

  const ancestorLines = formatStoryAncestorOutputLines(input.ancestorPublicOutputs, labelOf);

  if (ancestorLines.length > 0) {
    // № 5 симптом 1: подаём выводы соседей не «фоном», а как обращённые к тебе прямо сейчас реплики
    // и действия, на которые ты отвечаешь в этом же ходу. Это НПС из твоих dependsOn — планировщик
    // связал тебя с ними намеренно. Инструкция гнёт к диалогу С ними, а не рефлексии ПРО них.
    userLines.push(
      '',
      'Прямо сейчас, в этот же момент, при тебе происходит (ты отвечаешь на это в этом ходу, а не пересказываешь как прошлое):',
      ...ancestorLines.map((line) => `- ${line}`),
      'Если это обращено к тебе или задевает тебя — отзовись напрямую: ответь репликой или действием, продолжи разговор с ними, а не думай о них отвлечённо.',
    );
  }
  if (input.stimulus.oocDirective) {
    userLines.push(`Указание автора (не реплика персонажа): ${input.stimulus.oocDirective}`);
  }
  if (input.beatHint) {
    userLines.push(`Куда движется сцена: ${input.beatHint}`);
  }
  if (input.initiative) {
    userLines.push('У тебя есть пространство проявить инициативу.');
  }

  const presentOtherIds = sceneView.shared.present.filter(
    (entityId) => entityId !== persona.entityId,
  );

  if (presentOtherIds.length > 0) {
    userLines.push(
      '',
      'id персонажей рядом (для targetEntityId в psycheSignals):',
      ...presentOtherIds.map((entityId) => `- ${entityId}: ${labelOf(entityId)}`),
    );
  }

  userLines.push('', 'Что ты делаешь или говоришь сейчас? Ответь JSON.');

  return [
    { role: 'system', content: systemLines.join('\n') },
    { role: 'user', content: userLines.join('\n') },
  ];
}

// Подсказка по инициативе (Ф6.2): мягкая, не приказ. 'med' — без подсказки (нейтрально).
function formatStoryNpcInitiativeHint(initiative: StoryInitiativeScale): string | null {
  if (initiative === 'high') {
    return 'Инициатива: ты охотно берёшь слово и действуешь сам, даже когда к тебе не обращаются напрямую.';
  }

  if (initiative === 'low') {
    return 'Инициатива: ты сдержан — вступай в основном когда к тебе обращаются или это явно уместно; иначе можешь промолчать.';
  }

  return null;
}

// Подсказка по многословности (Ф6.1 follow-up): мягкая, про длину реплик, а не про характер.
// 'natural' — без подсказки (нейтрально). Манера/акцент задаются атрибутом `manners`, не здесь.
function formatStoryNpcVoiceHint(voice: StoryVoiceScale): string | null {
  if (voice === 'terse') {
    return 'Речь: говори коротко и по делу — обрывистые фразы, без лишних слов.';
  }

  if (voice === 'verbose') {
    return 'Речь: говори развёрнуто — полнее раскрывай мысль, можешь добавить деталь или образ.';
  }

  return null;
}

// Почищенный субъективный блок (без служебного заголовка и «none»). Ф6.1: persona/privateNotes
// больше не источник скрытого — приватный характер приходит из profileContextBlock (L1).
function formatStoryNpcHiddenState(subjectiveContextBlock: string): string[] {
  const lines: string[] = [];
  const subjective = subjectiveContextBlock
    .replace(/^Субъективный контекст персонажа:\s*/u, '')
    .trim();

  if (subjective.length > 0 && subjective.toLowerCase() !== 'none') {
    lines.push(subjective);
  }

  return lines;
}

// № 5 симптом 1 (кринж НПС↔НПС): выводы соседей, на которых этот НПС реагирует по DAG (его
// dependsOn — планировщик явно связал «ты отвечаешь им»). Одна атрибутированная строка на соседа,
// действие впереди реплики (естественнее для «он сделал X и сказал Y → отзовись»). Раньше это был
// слот-дамп через `; `, поданный как фоновая декорация; теперь — обращённые реплики + инструкция
// ответить (см. точку впрыска).
function formatStoryAncestorOutputLines(
  outputs: readonly StoryNpcPublicOutput[],
  labelOf: (entityId: string) => string,
): string[] {
  return outputs
    .map((output) => {
      const parts = [
        output.action,
        output.line ? `«${output.line}»` : null,
        output.visibleEmotion ? `(${output.visibleEmotion})` : null,
      ].filter((part): part is string => part !== null && part.length > 0);

      return parts.length === 0 ? null : `${labelOf(output.entityId)}: ${parts.join(' ')}`;
    })
    .filter((entry): entry is string => entry !== null);
}

function formatStoryObjectStates(
  objectStates: StoryNpcSceneView['shared']['objectStates'],
): string {
  return objectStates.length === 0
    ? 'none'
    : objectStates.map((entry) => `${entry.label}: ${entry.state}`).join(' | ');
}

// Строка соседа в блоке «Рядом с тобой»: имя — положение (стойка, якорь); одежда; заметное
// состояние. Фантом-файрвол: из чужих conditions доходят ТОЛЬКО помеченные visibility:'observable'
// (видно постороннему взглядом); непомеченные/internal (в т.ч. вся интероцепция, просочившаяся в
// conditions вопреки инструкции экстракта) остаются скрытыми — телепатии нет. Формат состояний:
// теги + severity, без служебного «(с хода N)».
function formatStoryNpcNeighborLine(input: {
  readonly label: string;
  readonly position: StoryScenePosition | undefined;
  readonly conditions: readonly StorySceneCondition[];
}): string {
  const summary = input.position === undefined ? null : formatStoryScenePositionSummary(input.position);
  const outfit = input.position?.outfit;
  const observable = input.conditions
    .filter(isStoryConditionObservable)
    .map((condition) => `${condition.tag}${condition.severity ? ` (${condition.severity})` : ''}`)
    .join(', ');
  const parts = [
    summary === null ? null : ` — ${summary}`,
    outfit === undefined ? null : `; одежда: ${outfit}`,
    observable.length === 0 ? null : `; заметно: ${observable}`,
  ].filter((part): part is string => part !== null);

  return `- ${input.label}${parts.join('')}`;
}
