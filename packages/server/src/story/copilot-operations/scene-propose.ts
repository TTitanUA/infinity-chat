import { z } from 'zod';
import { copilotSceneProposePayloadSchema } from '@shared/story-copilot';
import {
  copilotResolutionDirectory,
  resolveCopilotEntityRef,
  type CopilotDirectoryEntry,
} from '../copilot-project-snapshot';
import {
  completeCopilotStageJson,
  CopilotOperationError,
  type CopilotOperationContext,
  type CopilotOperationResult,
} from './types';

/**
 * Операция «предложить сцену» (Ф5): одна LLM-стадия. Модель видит отдельные списки персонажей и
 * локаций (не всю директорию скопом) — так локальная модель реже путает id персонажа с id
 * локации при заполнении participantEntityIds/locationEntityId.
 */

const COPILOT_SCENE_PROPOSE_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON по схеме без markdown и пояснений.';
const COPILOT_SCENE_PROPOSE_MAX_PARTICIPANTS = 6;

const copilotSceneProposeDraftSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    location: z.string().trim().max(500).optional(),
    locationEntityId: z.string().trim().max(160).optional(),
    participantEntityIds: z.array(z.string().trim().max(160)).min(1).max(COPILOT_SCENE_PROPOSE_MAX_PARTICIPANTS),
    openingSituation: z.string().trim().min(1).max(5000),
  })
  .strict();

export async function runSceneProposeOperation(
  ctx: CopilotOperationContext,
): Promise<CopilotOperationResult> {
  const recall = await ctx.recall(ctx.instruction);
  // Промпт показываем по capped директории (размер контекста локальной модели), а РЕЗОЛВИМ
  // участников/локацию по ПОЛНОМУ кодексу: на богатом мире протагонист/второстепенные с importance 0
  // вытесняются из топ-40 (importance/recency), модель называет их по имени/слугу из инструкции, но
  // резолв против капа их не находит → «не удалось подобрать участников». Тот же фикс, что и для
  // target/имён (резолв по полному кодексу, 160258e4) — сцены в ту зачистку не попали.
  const characters = ctx.snapshot.entityDirectory.filter((entry) => entry.kindId === 'character');
  const locations = ctx.snapshot.entityDirectory.filter((entry) => entry.kindId === 'location');
  const resolutionDirectory = copilotResolutionDirectory(ctx.snapshot);
  const resolvableCharacters = resolutionDirectory.filter((entry) => entry.kindId === 'character');
  const resolvableLocations = resolutionDirectory.filter((entry) => entry.kindId === 'location');

  const messages = [
    { role: 'system' as const, content: buildSceneProposeSystemPrompt() },
    {
      role: 'user' as const,
      content: [
        'Персонажи проекта (id | label | summary):',
        formatDirectoryList(characters),
        '',
        'Локации проекта (id | label | summary):',
        formatDirectoryList(locations),
        '',
        '[Найденный контекст]',
        formatRecallText(recall),
        '',
        '[Инструкция]',
        ctx.instruction,
      ].join('\n'),
    },
  ];

  ctx.emitProgress?.('Стадия 1/1: черновик сцены');

  const draft = await completeCopilotStageJson({
    call: ctx.call,
    messages,
    schema: copilotSceneProposeDraftSchema,
    sanitize: sanitizeCopilotSceneProposeDraft,
    ...(ctx.captureTrace === undefined ? {} : { captureTrace: ctx.captureTrace }),
    ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
    retryHint: COPILOT_SCENE_PROPOSE_RETRY_HINT,
  });

  const resolvedParticipants = draft.participantEntityIds.map((ref) => ({
    ref,
    entry: resolveCopilotEntityRef(resolvableCharacters, ref),
  }));
  const participantEntityIds = [
    ...new Set(
      resolvedParticipants
        .map((item) => item.entry)
        .filter((entry): entry is CopilotDirectoryEntry => entry !== null)
        .map((entry) => entry.id),
    ),
  ];

  if (participantEntityIds.length === 0) {
    // Внятная ошибка: называем ненайденные ссылки, чтобы автор понял — это опечатка в имени или
    // персонажа ещё нет в кодексе (частый случай для «первой сцены» из ненаполненного проекта).
    const unresolved = resolvedParticipants
      .filter((item) => item.entry === null)
      .map((item) => item.ref);

    throw new CopilotOperationError(
      unresolved.length > 0
        ? `Не удалось подобрать участников сцены — этих персонажей нет в кодексе: ${unresolved.join(', ')}. Проверь имена или сначала добавь их в кодекс.`
        : 'Не удалось подобрать участников сцены.',
    );
  }

  const locationEntityId =
    draft.locationEntityId === undefined
      ? undefined
      : (resolveCopilotEntityRef(resolvableLocations, draft.locationEntityId)?.id ?? undefined);

  const payload = copilotSceneProposePayloadSchema.parse({
    title: draft.title,
    ...(draft.location === undefined ? {} : { location: draft.location }),
    ...(locationEntityId === undefined ? {} : { locationEntityId }),
    participantEntityIds,
    openingSituation: draft.openingSituation,
  });

  return {
    kind: 'scene.propose',
    payload,
    summaryText: `Предлагаю сцену «${draft.title}» с ${participantEntityIds.length} участниками`,
  };
}

function buildSceneProposeSystemPrompt(): string {
  return [
    'Ты исполнитель операции «предложить сцену» интерактивной истории.',
    'Верни строго JSON без markdown:',
    '{"title":"...","location":"текст места","locationEntityId":"<id локации из списка или опусти>","participantEntityIds":["<id персонажей из списка>"],"openingSituation":"3-6 предложений открывающей ситуации"}',
    'participantEntityIds — 1-6 персонажей, ТОЛЬКО id из списка персонажей ниже.',
    'locationEntityId — ТОЛЬКО id из списка локаций ниже; если подходящей локации нет — не указывай поле, но заполни текстовое location.',
    'openingSituation — открывающая ситуация сцены: где и в каком положении оказываются участники прямо сейчас.',
  ].join('\n');
}

function formatDirectoryList(directory: readonly CopilotDirectoryEntry[]): string {
  if (directory.length === 0) {
    return 'нет';
  }

  return directory.map((entry) => `${entry.id} | ${entry.label} | ${entry.summary}`).join('\n');
}

function formatRecallText(recall: { readonly canonContext: string | null; readonly memories: readonly string[] }): string {
  const lines: string[] = [];

  if (recall.canonContext !== null) {
    lines.push(recall.canonContext);
  }

  if (recall.memories.length > 0) {
    lines.push('Память:', ...recall.memories.map((memory) => `- ${memory}`));
  }

  return lines.length === 0 ? 'ничего не найдено' : lines.join('\n');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeCopilotSceneProposeDraft(raw: unknown): unknown {
  if (!isRecord(raw)) {
    return raw;
  }

  const participantEntityIds = Array.isArray(raw.participantEntityIds)
    ? raw.participantEntityIds
        .filter((entry): entry is string => typeof entry === 'string')
        // Излишек участников срезаем до капа сами: иначе .max(6) схемы отбраковал бы ВЕСЬ ответ
        // и сжёг попытку retry из-за одного лишнего участника.
        .slice(0, COPILOT_SCENE_PROPOSE_MAX_PARTICIPANTS)
    : [];

  return {
    ...(typeof raw.title === 'string' ? { title: raw.title } : {}),
    ...(typeof raw.location === 'string' ? { location: raw.location } : {}),
    ...(typeof raw.locationEntityId === 'string' ? { locationEntityId: raw.locationEntityId } : {}),
    participantEntityIds,
    ...(typeof raw.openingSituation === 'string' ? { openingSituation: raw.openingSituation } : {}),
  };
}
