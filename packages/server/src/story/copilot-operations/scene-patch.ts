import { z } from 'zod';
import { decodeJson } from '@main/db/json';
import { copilotScenePatchPayloadSchema } from '@shared/story-copilot';
import { storyScenePreparationSchema, storySceneTempoSchema } from '@shared/story-scene-settings';
import {
  copilotResolutionDirectory,
  resolveCopilotEntityRef,
  resolveCopilotSceneRef,
  type CopilotDirectoryEntry,
} from '../copilot-project-snapshot';
import {
  completeCopilotStageJson,
  CopilotOperationError,
  fixCopilotJsonSemicolons,
  type CopilotOperationContext,
  type CopilotOperationResult,
} from './types';

/**
 * Операция «править подготовку сцены» (Ф7c): единственная JSON-стадия, унаследованная ПО СУТИ от
 * клиентского ассистента сцены (снесённый story-scene-assistant-prompt.ts buildSceneAssistantPrompt /
 * story-scene-assistant-tools.ts) — та же роль (место, участники, опенинг, направление, актёры),
 * но как серверный исполнитель операции соавтора, а не отдельный чат-дровер.
 *
 * Цель (какую сцену править) резолвится ДО стадии генерации: ctx.targetEntityId несёт ref сцены
 * (id или title — диспетчер кладёт туда то же значение, что для entity.patch, но резолвится по
 * snapshot.sceneDirectory, а не entityDirectory). Если диспетчер не смог назвать сцену явно, но в
 * проекте есть ровно один черновик — берём его (частый случай: автор только что создал черновик и
 * просит его доработать, не называя явно).
 *
 * Модель получает ссылки на персонажей/локации (ref = id/refSlug/label — как в scene-propose.ts),
 * а не голые id — резолв на реальные entityId делается ПОСЛЕ стадии, тем же resolveCopilotEntityRef.
 */

const COPILOT_SCENE_PATCH_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON по схеме без markdown и пояснений.';
const COPILOT_SCENE_PATCH_MAX_ACTORS = 12;

const copilotScenePatchActorDraftSchema = z
  .object({
    entityRef: z.string().trim().min(1).max(160),
    roleLabel: z.string().trim().max(240).optional(),
    instructions: z.string().trim().max(2000).optional(),
    goals: z.array(z.string().trim().max(240)).max(10).optional(),
    conditions: z.array(z.string().trim().max(80)).max(10).optional(),
    position: z.string().trim().max(200).optional(),
  })
  .strict();

const copilotScenePatchDirectionDraftSchema = z
  .object({
    tempo: storySceneTempoSchema.optional(),
    toneTags: z.array(z.string().trim().max(60)).max(12).optional(),
    notes: z.string().trim().max(2000).optional(),
    maxReactors: z.number().int().min(1).max(8).optional(),
  })
  .strict();

// Локальная Zod-схема выхода стадии — черновик патча с РЕФЕРЕНСАМИ (locationRef/participantRefs/
// actors[].entityRef) вместо реальных entityId, резолвящихся ПОСЛЕ стадии (тот же паттерн, что
// scene-propose.ts). Отдельна от copilotScenePatchPayloadSchema (та уже несёт готовые entityId).
const copilotScenePatchDraftSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    location: z.string().trim().max(500).optional(),
    locationRef: z.string().trim().min(1).max(160).optional(),
    participantRefs: z.array(z.string().trim().max(160)).max(50).optional(),
    openingSituation: z.string().trim().max(5000).optional(),
    possibleDevelopments: z.array(z.string().trim().min(1).max(1000)).max(20).optional(),
    direction: copilotScenePatchDirectionDraftSchema.optional(),
    actors: z.array(copilotScenePatchActorDraftSchema).max(COPILOT_SCENE_PATCH_MAX_ACTORS).optional(),
  })
  .strict();

export type CopilotScenePatchDraft = z.output<typeof copilotScenePatchDraftSchema>;

export async function runScenePatchOperation(
  ctx: CopilotOperationContext,
): Promise<CopilotOperationResult> {
  const targetScene = resolveScenePatchTarget(ctx);
  const currentPreparation = await readCurrentScenePreparation(ctx, targetScene.id);
  const recall = await ctx.recall(ctx.instruction);
  // Промпт — capped директория (размер контекста локалки), РЕЗОЛВ ссылок (участники/локация/актёры)
  // — по ПОЛНОМУ кодексу: иначе вытесненные из топ-40 сущности не резолвятся, хотя существуют (тот же
  // фикс, что в scene-propose и 160258e4 для target/имён).
  const characters = ctx.snapshot.entityDirectory.filter((entry) => entry.kindId === 'character');
  const locations = ctx.snapshot.entityDirectory.filter((entry) => entry.kindId === 'location');
  const resolutionDirectory = copilotResolutionDirectory(ctx.snapshot);
  const resolvableCharacters = resolutionDirectory.filter((entry) => entry.kindId === 'character');
  const resolvableLocations = resolutionDirectory.filter((entry) => entry.kindId === 'location');

  const messages = [
    { role: 'system' as const, content: buildScenePatchSystemPrompt() },
    {
      role: 'user' as const,
      content: [
        `Сцена: «${targetScene.title}» (id ${targetScene.id}).`,
        'Текущая подготовка сцены:',
        formatCurrentPreparation(currentPreparation, ctx.snapshot.entityDirectory),
        '',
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

  ctx.emitProgress?.('Стадия 1/1: правка подготовки сцены');

  const draft = await completeCopilotStageJson({
    call: ctx.call,
    messages,
    schema: copilotScenePatchDraftSchema,
    sanitize: sanitizeCopilotScenePatchDraft,
    preprocessRaw: fixCopilotJsonSemicolons,
    ...(ctx.captureTrace === undefined ? {} : { captureTrace: ctx.captureTrace }),
    ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
    retryHint: COPILOT_SCENE_PATCH_RETRY_HINT,
  });

  const resolvedPatch = resolveScenePatchDraft(draft, resolvableCharacters, resolvableLocations);

  if (Object.keys(resolvedPatch).length === 0) {
    throw new CopilotOperationError('Модель не предложила изменений подготовки сцены.');
  }

  const payload = copilotScenePatchPayloadSchema.parse({
    sceneSessionId: targetScene.id,
    ...resolvedPatch,
  });

  return {
    kind: 'scene.patch',
    payload,
    summaryText: `Предлагаю правку сцены «${targetScene.title}»: ${Object.keys(resolvedPatch).join(', ')}`,
  };
}

// Резолв цели ДО стадии генерации (fail-loud раньше вызова модели): ctx.targetEntityId несёт ref
// сцены (см. комментарий модуля). Без ref — единственный черновик проекта берётся сам, иначе ошибка
// с просьбой уточнить (несколько черновиков — модель не должна гадать, какой из них имелась в виду).
function resolveScenePatchTarget(
  ctx: CopilotOperationContext,
): { readonly id: string; readonly title: string } {
  const ref = ctx.targetEntityId;

  if (ref !== undefined) {
    const resolved = resolveCopilotSceneRef(ctx.snapshot.sceneDirectory, ref);

    if (resolved === null) {
      throw new CopilotOperationError(`Не удалось найти сцену «${ref}» в проекте.`);
    }

    return resolved;
  }

  const drafts = ctx.snapshot.sceneDirectory.filter((entry) => entry.phase === 'draft');

  if (drafts.length === 1) {
    return drafts[0]!;
  }

  throw new CopilotOperationError('Уточните, какую сцену править.');
}

async function readCurrentScenePreparation(
  ctx: CopilotOperationContext,
  sceneSessionId: string,
): Promise<ReturnType<typeof storyScenePreparationSchema.parse>> {
  const session = await ctx.repositories.sessions.getSession(sceneSessionId);

  if (session === null) {
    throw new CopilotOperationError('Сцена недоступна.');
  }

  const settings = decodeJson<unknown>(session.settings_json);
  const storySettings = isRecord(settings) && isRecord(settings.story) ? settings.story : {};

  return storyScenePreparationSchema.parse(storySettings.sceneSetup ?? {});
}

function buildScenePatchSystemPrompt(): string {
  return [
    'Ты исполнитель операции «править подготовку сцены» интерактивной истории.',
    'Сцена — это подготовка будущего игрового эпизода: место, участники, стартовая ситуация, возможные ходы, направление (тон/темп) и актёры (персонажи-участники со своими целями и состоянием на эту сцену).',
    'Верни строго один JSON-объект без markdown и пояснений — ЧАСТИЧНЫЙ патч, только меняющиеся поля.',
    'Пример: {"title":"...","locationRef":"<id или label локации>","participantRefs":["<id или label персонажа>"],"openingSituation":"...","direction":{"tempo":"steady","toneTags":["Тревожный"]},"actors":[{"entityRef":"<id или label персонажа>","goals":["узнать правду"],"conditions":["встревожен"]}]}',
    'Меняй только то, что просит инструкция или явно вытекает из найденного контекста — не изобретай лишнего. Не заполняй поле, если нет оснований для уверенного значения.',
    'locationRef и participantRefs/entityRef — ссылки на сущности из справочников ниже: id, либо точное название (label). Не выдумывай id, которых нет в справочниках.',
    `Допустимые tempo: ${storySceneTempoSchema.options.join(', ')}.`,
    'actors — участники сцены с индивидуальной подготовкой: roleLabel (короткая роль в этой сцене), instructions (режиссёрская заметка для этого актёра), goals (1-3 коротких цели на сцену), conditions (наблюдаемые теги состояния: настроение/одежда/физическое состояние), position (поза/расположение на старте). Патч актёра — тоже частичный: не повторяй поля, которые не меняешь.',
    'Если инструкция не даёт оснований что-либо менять — верни пустой JSON-объект {} без выдумывания правок.',
  ].join('\n');
}

function formatCurrentPreparation(
  preparation: ReturnType<typeof storyScenePreparationSchema.parse>,
  entityDirectory: readonly CopilotDirectoryEntry[],
): string {
  const labelById = new Map(entityDirectory.map((entry) => [entry.id, entry.label] as const));
  const participantLabels = preparation.participants.map((id) => labelById.get(id) ?? id);
  const actorLines = preparation.actors.map((actor) => {
    const label = labelById.get(actor.entityId) ?? actor.entityId;
    const goals = actor.goals.length > 0 ? actor.goals.join('; ') : '(нет)';
    const conditions = actor.conditions.length > 0 ? actor.conditions.join('; ') : '(нет)';

    return `- ${label}: роль «${actor.roleLabel || '(не задана)'}», цели: ${goals}, состояние: ${conditions}`;
  });

  return [
    `Место: ${preparation.location || '(не задано)'}`,
    `Участники: ${participantLabels.length > 0 ? participantLabels.join(', ') : '(нет)'}`,
    `Опенинг: ${truncateText(preparation.openingSituation || '(не задан)', 1500)}`,
    `Направление: темп ${preparation.sceneDirection.tempo}, тон ${preparation.sceneDirection.toneTags.join(', ') || '(нет)'}`,
    'Актёры:',
    ...(actorLines.length > 0 ? actorLines : ['(нет)']),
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

function truncateText(value: string, maxLength: number): string {
  const normalized = value.replace(/\s+/gu, ' ').trim();

  return normalized.length > maxLength ? `${normalized.slice(0, maxLength).trimEnd()}…` : normalized;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Пост-обработка (после стадии, ДО parse через copilotScenePatchPayloadSchema): резолвит все ref'ы
// на реальные entityId. participantRefs — только character, дедуп; locationRef невалидный →
// поле просто опускается (не роняем весь патч); actors без резолва entityRef — отбрасываются (та же
// логика, что участники сцены в scene-propose.ts — модель может назвать несуществующую сущность,
// это не должно завалить остальной патч).
function resolveScenePatchDraft(
  draft: CopilotScenePatchDraft,
  characters: readonly CopilotDirectoryEntry[],
  locations: readonly CopilotDirectoryEntry[],
): Partial<z.input<typeof copilotScenePatchPayloadSchema>> {
  const participantEntityIds =
    draft.participantRefs === undefined
      ? undefined
      : [
          ...new Set(
            draft.participantRefs
              .map((ref) => resolveCopilotEntityRef(characters, ref))
              .filter((entry): entry is CopilotDirectoryEntry => entry !== null)
              .map((entry) => entry.id),
          ),
        ];
  const locationEntityId =
    draft.locationRef === undefined
      ? undefined
      : (resolveCopilotEntityRef(locations, draft.locationRef)?.id ?? undefined);
  const actors =
    draft.actors === undefined
      ? undefined
      : draft.actors
          .map((actor) => {
            const resolved = resolveCopilotEntityRef(characters, actor.entityRef);

            if (resolved === null) {
              return null;
            }

            return {
              entityId: resolved.id,
              ...(actor.roleLabel === undefined ? {} : { roleLabel: actor.roleLabel }),
              ...(actor.instructions === undefined ? {} : { instructions: actor.instructions }),
              ...(actor.goals === undefined ? {} : { goals: actor.goals }),
              ...(actor.conditions === undefined ? {} : { conditions: actor.conditions }),
              ...(actor.position === undefined ? {} : { position: actor.position }),
            };
          })
          .filter((actor): actor is NonNullable<typeof actor> => actor !== null);

  return {
    ...(draft.title === undefined ? {} : { title: draft.title }),
    ...(draft.location === undefined ? {} : { location: draft.location }),
    ...(locationEntityId === undefined ? {} : { locationEntityId }),
    ...(participantEntityIds === undefined || participantEntityIds.length === 0
      ? {}
      : { participantEntityIds }),
    ...(draft.openingSituation === undefined ? {} : { openingSituation: draft.openingSituation }),
    ...(draft.possibleDevelopments === undefined
      ? {}
      : { possibleDevelopments: draft.possibleDevelopments }),
    ...(draft.direction === undefined ? {} : { direction: draft.direction }),
    ...(actors === undefined || actors.length === 0 ? {} : { actors }),
  };
}

// Best-effort санитайзер ДО Zod (как sanitizeCopilotSceneProposeDraft в scene-propose.ts): не-record
// вход → return raw (retry, урок Ф7a — не маскируем мусор в валидное пусто); лишний элемент массива
// actors срезаем до капа сами, иначе .max(12) отбраковал бы ВЕСЬ ответ на одном лишнем актёре.
function sanitizeCopilotScenePatchDraft(raw: unknown): unknown {
  if (!isRecord(raw)) {
    return raw;
  }

  const actors = Array.isArray(raw.actors) ? raw.actors.slice(0, COPILOT_SCENE_PATCH_MAX_ACTORS) : undefined;

  return {
    ...(typeof raw.title === 'string' ? { title: raw.title } : {}),
    ...(typeof raw.location === 'string' ? { location: raw.location } : {}),
    ...(typeof raw.locationRef === 'string' ? { locationRef: raw.locationRef } : {}),
    ...(Array.isArray(raw.participantRefs) ? { participantRefs: raw.participantRefs } : {}),
    ...(typeof raw.openingSituation === 'string' ? { openingSituation: raw.openingSituation } : {}),
    ...(Array.isArray(raw.possibleDevelopments) ? { possibleDevelopments: raw.possibleDevelopments } : {}),
    ...(isRecord(raw.direction) ? { direction: raw.direction } : {}),
    ...(actors === undefined ? {} : { actors }),
  };
}
