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

const generatedNpcOutputSchema = z
  .object({
    action: z.string().trim().max(1_200).nullable().default(null),
    line: z.string().trim().max(1_200).nullable().default(null),
    visibleEmotion: z.string().trim().max(500).nullable().default(null),
    perception: z.array(z.string().trim().min(1).max(400)).max(8).default([]),
    psycheSignals: z.array(storyCharacterAgentPsycheSignalSchema.strip()).max(8).default([]),
  })
  .strip();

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
  let lastError: unknown;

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
      const parsed = generatedNpcOutputSchema.safeParse(
        extractStoryJsonObject(completion.content),
      );

      if (parsed.success) {
        return toStoryNpcAgentOutcome(input.persona, parsed.data);
      }

      lastError = parsed.error;
    } catch (error) {
      lastError = error;
    }
  }

  return degradedStoryNpcOutcome(input.persona.entityId, lastError);
}

function toStoryNpcAgentOutcome(
  persona: StoryNpcAgentPersona,
  generated: z.output<typeof generatedNpcOutputSchema>,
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

function degradedStoryNpcOutcome(entityId: string, error: unknown): StoryNpcAgentOutcome {
  return {
    status: 'degraded',
    public: { entityId, action: null, line: null, visibleEmotion: null },
    private: { entityId, psycheSignals: [], perceptionDeltas: [] },
    error: formatStoryNpcAgentError(error),
  };
}

function formatStoryNpcAgentError(error: unknown): string {
  if (error instanceof z.ZodError) {
    return 'Агент НПС вернул ответ не по схеме.';
  }

  return 'Агент НПС не отдал валидный ответ.';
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
        'Ты приватный агент одного персонажа. Верни только его реакцию на текущий ход — строго JSON без markdown.',
        'Публичные поля (action, line, visibleEmotion) — это то, что видят другие; не раскрывай в них приватные заметки и скрытую психику.',
        'perception — что персонаж приватно заметил в этот ход; psycheSignals — заметные приватные внутренние сдвиги (это самоотчёт, не финальная проза).',
        'Не пиши прозу сцены: реплика/действие — короткий ввод для писателя, а не абзац повествования.',
        'OOC — авторская директива на ход, учитывай, но это не действие персонажа.',
        'Все текстовые поля пиши на русском; JSON-ключи оставляй как в схеме.',
        `psycheSignals.kind ∈ {sentiment, belief, phantom, desiredImage, currentThought, drive}; targetEntityId — известный id сущности сцены или null.`,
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
        'Верни JSON такой формы:',
        '{"action":null,"line":null,"visibleEmotion":null,"perception":[],"psycheSignals":[{"kind":"currentThought","stateKey":"default","summary":"...","targetEntityId":null,"evidence":[],"confidence":0.65,"polarity":0,"band":null,"rationale":""}]}',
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
