import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import type { JsonValue } from '@shared/ipc';
import { storyCharacterAgentPsycheSignalSchema } from '@shared/story-character-agents';
import {
  formatStoryCandidateLine,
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

export type StoryNpcAgentPersona = {
  readonly entityId: string;
  readonly displayName: string;
  readonly publicPersona: string;
  readonly privateNotes: string;
  readonly goals: readonly string[];
  readonly boundaries: readonly string[];
};

export type StoryNpcAgentOutcome = {
  readonly status: 'ok' | 'degraded';
  readonly public: StoryNpcPublicOutput;
  readonly private: StoryNpcPrivateProposal;
  readonly error?: string;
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
  readonly topK: readonly StoryCandidate[];
  readonly ancestorPublicOutputs: readonly StoryNpcPublicOutput[];
  readonly stimulus: StoryPublicPlayerStimulus;
  readonly beatHint: string | null;
  readonly initiative: boolean;
  readonly recentTranscript: string;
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
      input.captureTrace?.(toStoryStageTrace(messages, completion.content));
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
  const fragments = collectStoryPrivateFragments(persona.privateNotes);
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
  readonly topK: readonly StoryCandidate[];
  readonly ancestorPublicOutputs: readonly StoryNpcPublicOutput[];
  readonly stimulus: StoryPublicPlayerStimulus;
  readonly beatHint: string | null;
  readonly initiative: boolean;
  readonly recentTranscript: string;
}): ProviderChatMessage[] {
  const { persona, sceneView } = input;

  return [
    {
      role: 'system',
      content: [
        'запрос намерения агента персонажа',
        'Ты играешь одного персонажа. Ответь, что он ДЕЛАЕТ и/или ГОВОРИТ в этот ход — строго JSON без markdown и пояснений.',
        'Если к персонажу обратились, его упомянули, или у него есть инициатива — дай конкретную реплику (line) и/или действие (action). Не отмалчивайся без явной причины: пустой ответ — только если молчание осмысленно.',
        'action — короткое видимое действие, line — прямая реплика персонажа, visibleEmotion — видимая эмоция. Это то, что видят другие; не вставляй сюда приватные заметки.',
        'Не пиши прозу сцены целым абзацем: line/action — короткий ввод для писателя.',
        'OOC — авторская директива на ход, учитывай, но это не действие персонажа.',
        'Все текстовые значения пиши на русском; ключи JSON оставляй как в примере.',
        'psycheSignals и perception необязательны (можно пустыми) — приоритет у line/action.',
        '',
        `persona.displayName: ${persona.displayName}`,
        `persona.entityId: ${persona.entityId}`,
        `persona.publicPersona: ${persona.publicPersona || 'none'}`,
        `persona.privateNotes: ${persona.privateNotes || 'none'}`,
        `persona.goals: ${formatStoryAgentList(persona.goals)}`,
        `persona.boundaries: ${formatStoryAgentList(persona.boundaries)}`,
        '',
        input.subjectiveContextBlock,
        '',
        'Сцена (актуальное состояние — источник истины):',
        `location: ${sceneView.shared.location}`,
        `timeBlock: ${sceneView.shared.timeBlock ?? 'none'}`,
        `present: ${formatStoryAgentList(sceneView.shared.present)}`,
        `currentThread: ${sceneView.shared.currentThread ?? 'none'}`,
        `tone: ${sceneView.shared.tone ?? 'none'}`,
        `tempo: ${sceneView.shared.tempo ?? 'none'}`,
        `objectStates: ${formatStoryObjectStates(sceneView.shared.objectStates)}`,
        `positions: ${formatStoryPositions(sceneView.shared.positions)}`,
        `openQuestions: ${formatStoryAgentList(
          sceneView.shared.openQuestions
            .filter((question) => question.status === 'open')
            .map((question) => question.text),
        )}`,
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        `visibleAction: ${input.stimulus.visibleAction || 'none'}`,
        `oocDirective: ${input.stimulus.oocDirective || 'none'}`,
        `beatHint: ${input.beatHint ?? 'none'}`,
        `initiative: ${input.initiative ? 'есть пространство действовать' : 'нет'}`,
        '',
        'Уже прозвучало в этот ход (публично, до тебя):',
        formatStoryAncestorOutputs(input.ancestorPublicOutputs),
        '',
        'Релевантная память (top-k):',
        input.topK.length === 0
          ? 'none'
          : input.topK.map((candidate) => formatStoryCandidateLine(candidate)).join('\n'),
        '',
        'Недавний публичный транскрипт:',
        input.recentTranscript.trim().length === 0 ? 'none' : input.recentTranscript,
        '',
        'Верни JSON такой формы (заполни line и/или action конкретикой):',
        '{"action":"делает шаг ближе","line":"Я тебя помню.","visibleEmotion":"настороженность","perception":[],"psycheSignals":[]}',
      ].join('\n'),
    },
  ];
}

function formatStoryAncestorOutputs(outputs: readonly StoryNpcPublicOutput[]): string {
  if (outputs.length === 0) {
    return 'none';
  }

  return outputs
    .map((output) => {
      const parts = [
        output.action ? `действие: ${output.action}` : null,
        output.line ? `реплика: ${output.line}` : null,
        output.visibleEmotion ? `эмоция: ${output.visibleEmotion}` : null,
      ].filter((part): part is string => part !== null);

      return `- ${output.entityId}: ${parts.length === 0 ? 'без видимого действия' : parts.join('; ')}`;
    })
    .join('\n');
}

function formatStoryObjectStates(
  objectStates: StoryNpcSceneView['shared']['objectStates'],
): string {
  return objectStates.length === 0
    ? 'none'
    : objectStates.map((entry) => `${entry.label}: ${entry.state}`).join(' | ');
}

function formatStoryPositions(positions: StoryNpcSceneView['shared']['positions']): string {
  return positions.length === 0
    ? 'none'
    : positions
        .map((entry) => `${entry.entityId}: ${entry.where}${entry.pose ? ` (${entry.pose})` : ''}`)
        .join(' | ');
}

function formatStoryAgentList(values: readonly string[]): string {
  return values.length === 0 ? 'none' : values.join(' | ');
}
