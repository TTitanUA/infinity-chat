import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { CopilotScenePatchPayload } from '@shared/story-copilot';
import { decodeLiteralTextEscapes } from '@shared/lib/text-escapes';
import {
  createStoryEntityReferenceIndex,
  resolveStoryEntityReference,
  type StoryEntityRefLike,
} from '@shared/story-entity-refs';
import {
  storyInitiativeScaleValues,
  storyVoiceScaleValues,
  type StoryInitiativeScale,
  type StoryVoiceScale,
} from '@shared/story-scene-settings';

/** Приводит сырое значение из черновика к шкале инициативы (дефолт — обычная). */
export function toStoryInitiativeScale(value: unknown): StoryInitiativeScale {
  return typeof value === 'string' && (storyInitiativeScaleValues as readonly string[]).includes(value)
    ? (value as StoryInitiativeScale)
    : 'med';
}

/** Приводит сырое значение из черновика к шкале многословности (дефолт — обычная). */
export function toStoryVoiceScale(value: unknown): StoryVoiceScale {
  return typeof value === 'string' && (storyVoiceScaleValues as readonly string[]).includes(value)
    ? (value as StoryVoiceScale)
    : 'natural';
}

type Session = NonNullable<IpcResponse<'sessions:get'>>;
type PreparationPayload = IpcRequest<'storyScenes:updatePreparation'>['preparation'];

export type StoryScenePreparationDraft = {
  readonly location: string;
  readonly locationEntityId: string | null;
  readonly participantsText: string;
  readonly openingSituation: string;
  readonly possibleDevelopmentsText: string;
  readonly playerRoleEntityId: string | null;
  readonly playerRoleInstructions: string;
  readonly playerRoleLabel: string;
  readonly playerRoleMode: 'character' | 'director';
  readonly softLengthValue: string;
  readonly softLengthNote: string;
  readonly referenceFileIds: readonly string[];
  // Начальные цели на сцену на персонажа (Ф4.3): entityId → текст целей построчно. Посеваются в
  // scene.goals на старте сцены; дальше эволюционируют 9a. Отдельно от авторских persona.goals.
  readonly sceneGoalsByEntityId: Readonly<Record<string, string>>;
  // Стартовая поза на персонажа: entityId → {поза}. Посевается в наблюдаемый scene.positions на
  // старте; дальше эволюционирует 9a. Пустая `pose` → позиция не задана (в payload опускается).
  readonly scenePositionByEntityId: Readonly<Record<string, StoryScenePreparationPositionDraft>>;
  // Стартовые теги-состояния на персонажа: entityId → теги построчно (настроение/одежда/состояние).
  // Посеваются в наблюдаемый scene.conditions на старте; дальше эволюционируют 9a.
  readonly sceneConditionsByEntityId: Readonly<Record<string, string>>;
  // Per-scene оркестрационные ручки актёра (переехали с удалённой карточки персонажа-агента):
  // entityId → значение шкалы. initiative — активность взятия слова, voice — многословность реплик.
  readonly sceneInitiativeByEntityId: Readonly<Record<string, string>>;
  readonly sceneVoiceByEntityId: Readonly<Record<string, string>>;
  // Границы/табу именно на эту сцену: entityId → границы построчно. Стоящие границы персонажа живут
  // в атрибуте attributes.boundaries; здесь — сценовый слой.
  readonly sceneBoundariesByEntityId: Readonly<Record<string, string>>;
};

export type StoryScenePreparationPositionDraft = {
  readonly pose: string;
};

export type StoryScenePreparationValidationCode =
  | 'locationRequired'
  | 'participantsRequired'
  | 'openingSituationRequired'
  | 'participantsUnknownReference'
  | 'storyEntityReferencesUnavailable';

export type StoryScenePreparationValidationErrors = Partial<
  Record<
    'location' | 'participantsText' | 'openingSituation',
    StoryScenePreparationValidationCode
  >
>;

export type StoryScenePreparationValidationOptions = {
  readonly requireCoreFields?: boolean;
  readonly storyEntityReferencesLoaded?: boolean;
};

export type StoryScenePreparationPayloadOptions = {
  readonly storyEntityReferencesLoaded?: boolean;
};

export const emptyStoryScenePreparationDraft: StoryScenePreparationDraft = {
  location: '',
  locationEntityId: null,
  participantsText: '',
  openingSituation: '',
  possibleDevelopmentsText: '',
  playerRoleEntityId: null,
  playerRoleInstructions:
    'Игрок направляет решения и внимание сцены, но не получает автоматический контроль над телом конкретного персонажа.',
  playerRoleLabel: 'Режиссер',
  playerRoleMode: 'director',
  softLengthValue: '',
  softLengthNote: '',
  referenceFileIds: [],
  sceneGoalsByEntityId: {},
  scenePositionByEntityId: {},
  sceneConditionsByEntityId: {},
  sceneInitiativeByEntityId: {},
  sceneVoiceByEntityId: {},
  sceneBoundariesByEntityId: {},
};

const unknownStoryEntityReferenceLabel = 'Неизвестная сущность';

export function deriveStoryScenePreparationDraft(
  session: Session | null,
  entityReferences: readonly StoryEntityRefLike[] = [],
): StoryScenePreparationDraft {
  const setup = getSceneSetup(session);

  if (!setup) {
    return emptyStoryScenePreparationDraft;
  }

  const referenceById = createStoryEntityReferenceIdMap(entityReferences);
  const participants = getStringArray(setup.participants);
  const actorIds = getActorIds(setup.actors);

  return {
    location: getString(setup.location),
    locationEntityId: getNullableString(setup.locationEntityId),
    participantsText: (participants.length > 0 ? participants : actorIds)
      .map((entityId) => formatStoryEntityReferenceForDraft(entityId, referenceById))
      .join('\n'),
    openingSituation: getString(setup.openingSituation),
    possibleDevelopmentsText: getStringArray(setup.possibleDevelopments).join('\n'),
    playerRoleEntityId: getNullableString(setup.playerRoleEntityId),
    playerRoleInstructions:
      getString(setup.playerRoleInstructions) ||
      emptyStoryScenePreparationDraft.playerRoleInstructions,
    playerRoleLabel:
      getString(setup.playerRoleLabel) || emptyStoryScenePreparationDraft.playerRoleLabel,
    playerRoleMode: getNullableString(setup.playerRoleEntityId) ? 'character' : 'director',
    softLengthValue: getSoftLengthValue(setup.softLengthTarget),
    softLengthNote: getSoftLengthNote(setup.softLengthTarget),
    referenceFileIds: getReferenceFileIds(setup.references),
    sceneGoalsByEntityId: getActorGoalsText(setup.actors),
    scenePositionByEntityId: getActorPositions(setup.actors),
    sceneConditionsByEntityId: getActorConditionsText(setup.actors),
    sceneInitiativeByEntityId: getActorScaleText(setup.actors, 'initiative'),
    sceneVoiceByEntityId: getActorScaleText(setup.actors, 'voice'),
    sceneBoundariesByEntityId: getActorBoundariesText(setup.actors),
  };
}

// Участники/референсы: refSlug'и и короткие имена — допускаем запятую и перенос строки.
const STORY_SCENE_TEXT_LIST_SEPARATOR = /[\n,]+/;
// Теги-состояния короткие, поэтому допускаем «;», «,» и перенос строки; при показе нормализуем в «; ».
const STORY_SCENE_TAG_LIST_SEPARATOR = /[\n,;]+/;
// Цели — это фразы и часто содержат запятую внутри, поэтому режем только по переносу строки.
const STORY_SCENE_LINE_LIST_SEPARATOR = /\n+/;

export const STORY_SCENE_TAG_SEPARATOR = '; ';

function splitStorySceneList(value: string, separator: RegExp): string[] {
  const seen = new Set<string>();
  const items: string[] = [];

  for (const item of decodeLiteralTextEscapes(value).split(separator)) {
    const trimmed = item.trim();

    if (!trimmed || seen.has(trimmed)) {
      continue;
    }

    seen.add(trimmed);
    items.push(trimmed);
  }

  return items;
}

export function parseStorySceneTextList(value: string): string[] {
  return splitStorySceneList(value, STORY_SCENE_TEXT_LIST_SEPARATOR);
}

// Теги-состояния: «;», «,» или перенос строки на входе.
export function parseStorySceneTagList(value: string): string[] {
  return splitStorySceneList(value, STORY_SCENE_TAG_LIST_SEPARATOR);
}

// Цели: строго по одной на строку (запятые остаются частью фразы).
export function parseStorySceneLineList(value: string): string[] {
  return splitStorySceneList(value, STORY_SCENE_LINE_LIST_SEPARATOR);
}

/**
 * Вливает правку сцены от соавтора (scene.patch payload) в локальный черновик формы подготовки —
 * направление «Принять заполняет форму»: правка ложится в поля, автор проверяет и сохраняет
 * (единственная запись в БД). Все скалярные поля (опенинг/место/развития) при наличии в патче
 * ЗАМЕЩАЮТ значение черновика; участники — ДОБАВЛЯЮТСЯ без дублей (id патча резолвится в refSlug
 * через `entityReferences`); пер-актёрные цели/состояние/поза замещаются для своей сущности.
 *
 * Направление сцены (tempo/tone/notes/maxReactors) черновик формы НЕ держит (оно в отдельном канале
 * updateSceneDirection) — эта часть патча в форму НЕ вливается, её печатать бесполезно тут.
 */
export function applyCopilotScenePatchToDraft(
  draft: StoryScenePreparationDraft,
  patch: CopilotScenePatchPayload,
  entityReferences: readonly StoryEntityRefLike[] = [],
): StoryScenePreparationDraft {
  const refSlugById = new Map(
    entityReferences.map((entity) => [entity.id, entity.refSlug] as const),
  );
  // Токен участника в поле (refSlug/id/имя) → его id, для дедупа при добавлении новых участников.
  const idByToken = new Map<string, string>();
  for (const entity of entityReferences) {
    idByToken.set(entity.refSlug, entity.id);
    idByToken.set(entity.id, entity.id);
    idByToken.set(entity.label, entity.id);
  }

  const participantTokens = parseStorySceneTextList(draft.participantsText);
  const presentIds = new Set<string>();
  for (const token of participantTokens) {
    const id = idByToken.get(token);
    if (id !== undefined) {
      presentIds.add(id);
    }
  }
  const addParticipant = (entityId: string): void => {
    if (presentIds.has(entityId)) {
      return;
    }
    presentIds.add(entityId);
    // Неизвестную (нет в references) сущность добавляем сырым id — форма покажет её как
    // «Неизвестная сущность», это честнее молчаливой потери участника.
    participantTokens.push(refSlugById.get(entityId) ?? entityId);
  };

  if (patch.participantEntityIds !== undefined) {
    for (const entityId of patch.participantEntityIds) {
      addParticipant(entityId);
    }
  }

  let sceneGoalsByEntityId = draft.sceneGoalsByEntityId;
  let sceneConditionsByEntityId = draft.sceneConditionsByEntityId;
  let scenePositionByEntityId = draft.scenePositionByEntityId;

  for (const actor of patch.actors ?? []) {
    // Пер-актёрные поля работают только для участников сцены — гарантируем присутствие.
    addParticipant(actor.entityId);

    if (actor.goals !== undefined) {
      sceneGoalsByEntityId = { ...sceneGoalsByEntityId, [actor.entityId]: actor.goals.join('\n') };
    }
    if (actor.conditions !== undefined) {
      sceneConditionsByEntityId = {
        ...sceneConditionsByEntityId,
        [actor.entityId]: actor.conditions.join(STORY_SCENE_TAG_SEPARATOR),
      };
    }
    if (actor.position !== undefined) {
      scenePositionByEntityId = {
        ...scenePositionByEntityId,
        [actor.entityId]: { pose: actor.position },
      };
    }
  }

  return {
    ...draft,
    location: patch.location !== undefined ? patch.location : draft.location,
    locationEntityId:
      patch.locationEntityId !== undefined ? patch.locationEntityId : draft.locationEntityId,
    participantsText: participantTokens.join('\n'),
    openingSituation:
      patch.openingSituation !== undefined ? patch.openingSituation : draft.openingSituation,
    possibleDevelopmentsText:
      patch.possibleDevelopments !== undefined
        ? patch.possibleDevelopments.join('\n')
        : draft.possibleDevelopmentsText,
    sceneGoalsByEntityId,
    sceneConditionsByEntityId,
    scenePositionByEntityId,
  };
}

export type StoryScenePreparationReadinessItemId =
  | 'location'
  | 'cast'
  | 'actorGoals'
  | 'openingSituation';

export type StoryScenePreparationReadinessItem = {
  readonly id: StoryScenePreparationReadinessItemId;
  readonly label: string;
  readonly detail: string;
  readonly ready: boolean;
};

/**
 * Компактный чек-лист готовности сцены (Ф2): локация / кастинг / цели ai-personal актёров /
 * опенинг. Переиспользует те же примитивы, что и validateStoryScenePreparationDraft (единый
 * источник правды о том, что нужно сцене), но возвращает читаемый статус на каждый пункт вместо
 * ошибок формы — под UI-индикатор «зелёная галка / серый кружок», а не под блокировку сабмита.
 */
export function evaluateStoryScenePreparationReadiness(
  draft: StoryScenePreparationDraft,
  entityReferences: readonly StoryEntityRefLike[] = [],
): StoryScenePreparationReadinessItem[] {
  const participantIds = parseStorySceneTextList(draft.participantsText);
  const hasCast = participantIds.length > 0;
  const presentEntities = resolveStoryScenePresentEntities(draft, entityReferences);
  const aiActorIds =
    draft.playerRoleMode === 'character' && draft.playerRoleEntityId !== null
      ? presentEntities.filter((entity) => entity.entityId !== draft.playerRoleEntityId)
      : presentEntities;
  // Defensive: некоторые вызывающие места (в т.ч. тестовые фикстуры) собирают частичный
  // StorySceneForm без этого поля — draft.sceneGoalsByEntityId сам по себе может быть undefined
  // в рантайме несмотря на непустой тип, поэтому не полагаемся на его гарантированное присутствие.
  const goalsByEntityId = draft.sceneGoalsByEntityId ?? {};
  const aiActorsWithoutGoals = aiActorIds.filter(
    (entity) => parseStorySceneLineList(goalsByEntityId[entity.entityId] ?? '').length === 0,
  );

  return [
    {
      id: 'location',
      label: 'Локация',
      detail: draft.location.trim().length > 0 ? draft.location.trim() : 'не выбрана',
      ready: draft.location.trim().length > 0,
    },
    {
      id: 'cast',
      label: 'Кастинг',
      detail: hasCast ? `${participantIds.length} участник(ов)` : 'участники не выбраны',
      ready: hasCast,
    },
    {
      id: 'actorGoals',
      label: 'Цели актёров',
      detail:
        aiActorIds.length === 0
          ? 'нет ai-персонажей в сцене'
          : aiActorsWithoutGoals.length === 0
            ? 'у всех ai-персонажей заданы цели'
            : `нет целей: ${aiActorsWithoutGoals.map((entity) => entity.label).join(', ')}`,
      ready: aiActorsWithoutGoals.length === 0,
    },
    {
      id: 'openingSituation',
      label: 'Опенинг',
      detail: draft.openingSituation.trim().length > 0 ? 'задан' : 'не задан',
      ready: draft.openingSituation.trim().length > 0,
    },
  ];
}

export function validateStoryScenePreparationDraft(
  draft: StoryScenePreparationDraft,
  entityReferences: readonly StoryEntityRefLike[] = [],
  options: StoryScenePreparationValidationOptions = {},
): StoryScenePreparationValidationErrors {
  const errors: StoryScenePreparationValidationErrors = {};
  const requireCoreFields = options.requireCoreFields ?? true;

  if (requireCoreFields && !draft.location.trim()) {
    errors.location = 'locationRequired';
  }

  if (requireCoreFields && parseStorySceneTextList(draft.participantsText).length === 0) {
    errors.participantsText = 'participantsRequired';
  }

  if (requireCoreFields && !draft.openingSituation.trim()) {
    errors.openingSituation = 'openingSituationRequired';
  }

  const referenceIndex = createStoryEntityReferenceIndexOrNull(
    entityReferences,
    options.storyEntityReferencesLoaded,
  );

  if (referenceIndex === null) {
    if (hasStoryEntityRefSlug(draft.participantsText)) {
      errors.participantsText = 'storyEntityReferencesUnavailable';
    }
  } else {
    if (hasUnknownStoryEntityReference(draft.participantsText, referenceIndex)) {
      errors.participantsText = 'participantsUnknownReference';
    }
  }

  return errors;
}

export function buildStoryScenePreparationPayload(
  draft: StoryScenePreparationDraft,
  entityReferences: readonly StoryEntityRefLike[] = [],
  options: StoryScenePreparationPayloadOptions = {},
): PreparationPayload {
  const referenceIndex = createStoryEntityReferenceIndexOrNull(
    entityReferences,
    options.storyEntityReferencesLoaded,
  );
  const playerRoleInstructions = (
    draft.playerRoleInstructions ?? emptyStoryScenePreparationDraft.playerRoleInstructions
  ).trim();
  const playerRoleLabel =
    (draft.playerRoleLabel ?? emptyStoryScenePreparationDraft.playerRoleLabel).trim() ||
    emptyStoryScenePreparationDraft.playerRoleLabel;
  const playerRoleMode = draft.playerRoleMode ?? emptyStoryScenePreparationDraft.playerRoleMode;
  const participants = resolveStorySceneReferenceList(draft.participantsText, referenceIndex);
  const playerRoleEntityId = resolveStoryScenePlayerRoleValue(
    draft.playerRoleEntityId,
    entityReferences,
    referenceIndex,
  );

  return {
    location: draft.location.trim(),
    locationEntityId: draft.locationEntityId?.trim() || null,
    participants,
    actors: buildStorySceneActors({
      conditionsByEntityId: parseStorySceneListByEntityId(
        draft.sceneConditionsByEntityId,
        parseStorySceneTagList,
      ),
      goalsByEntityId: parseStorySceneListByEntityId(draft.sceneGoalsByEntityId, parseStorySceneLineList),
      boundariesByEntityId: parseStorySceneListByEntityId(
        draft.sceneBoundariesByEntityId,
        parseStorySceneLineList,
      ),
      initiativeByEntityId: draft.sceneInitiativeByEntityId ?? {},
      voiceByEntityId: draft.sceneVoiceByEntityId ?? {},
      participants,
      playerRoleEntityId,
      playerRoleInstructions,
      playerRoleLabel,
      playerRoleMode,
      positionByEntityId: draft.scenePositionByEntityId ?? {},
    }),
    openingSituation: draft.openingSituation.trim(),
    possibleDevelopments: parseStorySceneTextList(draft.possibleDevelopmentsText),
    playerRoleEntityId,
    playerRoleInstructions,
    playerRoleLabel,
    playerRoleMode,
    softLengthTarget: {
      unit: 'turns',
      value: parseSoftLengthValue(draft.softLengthValue),
      note: draft.softLengthNote.trim(),
    },
    references: {
      fileIds: [...draft.referenceFileIds],
      memoryItemIds: [],
      storyEntityIds: [],
      storyEventIds: [],
    },
  };
}

/**
 * Состав сцены из живого черновика: участники + акторы + роль игрока, уникально. Нужен агенту
 * подготовки персонажа, чтобы viewer видел свой полный профиль И публичные атрибуты остальных present
 * (firewall-срез на сервере). Опирается на тот же payload-резолвер, что и сохранение сцены.
 */
export function collectStorySceneCastEntityIds(
  draft: StoryScenePreparationDraft,
  entityReferences: readonly StoryEntityRefLike[] = [],
): string[] {
  const payload = buildStoryScenePreparationPayload(draft, entityReferences);
  const ids = [
    ...(payload.participants ?? []),
    ...(payload.actors ?? []).map((actor) => actor.entityId),
    payload.playerRoleEntityId,
  ];

  return [...new Set(ids.filter((id): id is string => typeof id === 'string' && id.length > 0))];
}

function buildStorySceneActors(input: {
  readonly conditionsByEntityId: Readonly<Record<string, readonly string[]>>;
  readonly goalsByEntityId: Readonly<Record<string, readonly string[]>>;
  readonly boundariesByEntityId: Readonly<Record<string, readonly string[]>>;
  readonly initiativeByEntityId: Readonly<Record<string, string>>;
  readonly voiceByEntityId: Readonly<Record<string, string>>;
  readonly participants: readonly string[];
  readonly playerRoleEntityId: string | null;
  readonly playerRoleInstructions: string;
  readonly playerRoleLabel: string;
  readonly playerRoleMode: StoryScenePreparationDraft['playerRoleMode'];
  readonly positionByEntityId: Readonly<Record<string, StoryScenePreparationPositionDraft>>;
}): NonNullable<PreparationPayload['actors']> {
  const actors: NonNullable<PreparationPayload['actors']> = [];
  const goalsOf = (entityId: string): string[] => [...(input.goalsByEntityId[entityId] ?? [])];
  const conditionsOf = (entityId: string): string[] => [
    ...(input.conditionsByEntityId[entityId] ?? []),
  ];
  const boundariesOf = (entityId: string): string[] => [
    ...(input.boundariesByEntityId[entityId] ?? []),
  ];

  for (const entityId of input.participants) {
    const isPlayer = input.playerRoleMode === 'character' && input.playerRoleEntityId === entityId;
    const position = buildStorySceneActorPosition(input.positionByEntityId[entityId]);
    const conditions = conditionsOf(entityId);
    const boundaries = boundariesOf(entityId);

    actors.push({
      controller: isPlayer ? 'player' : 'ai-personal',
      entityId,
      goals: goalsOf(entityId),
      instructions: isPlayer ? input.playerRoleInstructions : '',
      initiative: toStoryInitiativeScale(input.initiativeByEntityId[entityId]),
      voice: toStoryVoiceScale(input.voiceByEntityId[entityId]),
      ...(boundaries.length > 0 ? { boundaries } : {}),
      ...(conditions.length > 0 ? { conditions } : {}),
      ...(position === null ? {} : { position }),
      roleLabel: isPlayer ? input.playerRoleLabel : '',
    });
  }

  return actors;
}

function buildStorySceneActorPosition(
  draft: StoryScenePreparationPositionDraft | undefined,
): NonNullable<NonNullable<PreparationPayload['actors']>[number]['position']> | null {
  const pose = draft?.pose.trim() ?? '';

  if (pose.length === 0) {
    return null;
  }

  return { pose };
}

function createStoryEntityReferenceIdMap(
  entityReferences: readonly StoryEntityRefLike[],
): ReadonlyMap<string, StoryEntityRefLike> {
  return new Map(entityReferences.map((entity) => [entity.id, entity]));
}

function formatStoryEntityReferenceForDraft(
  entityId: string,
  referenceById: ReadonlyMap<string, StoryEntityRefLike>,
): string {
  return referenceById.get(entityId)?.refSlug ?? unknownStoryEntityReferenceLabel;
}

function createStoryEntityReferenceIndexOrNull(
  entityReferences: readonly StoryEntityRefLike[],
  storyEntityReferencesLoaded: boolean | undefined,
): ReturnType<typeof createStoryEntityReferenceIndex> | null {
  const isLoaded = storyEntityReferencesLoaded ?? entityReferences.length > 0;

  return isLoaded ? createStoryEntityReferenceIndex(entityReferences) : null;
}

function resolveStorySceneReferenceValue(
  value: string | null,
  referenceIndex: ReturnType<typeof createStoryEntityReferenceIndex> | null,
): string | null {
  const reference = value?.trim() ?? '';

  if (!reference) {
    return null;
  }

  if (referenceIndex === null) {
    if (isStoryEntityRefSlug(reference)) {
      throw new Error(`Story entity references are required to resolve refSlug: ${reference}`);
    }

    return reference;
  }

  const entity = resolveStoryEntityReference(reference, referenceIndex);

  if (entity === null) {
    throw new Error(`Unknown story entity reference: ${reference}`);
  }

  return entity.id;
}

function resolveStoryScenePlayerRoleValue(
  value: string | null,
  entityReferences: readonly StoryEntityRefLike[],
  referenceIndex: ReturnType<typeof createStoryEntityReferenceIndex> | null,
): string | null {
  const reference = value?.trim() ?? '';

  if (!reference) {
    return null;
  }

  if (referenceIndex === null) {
    if (isStoryEntityRefSlug(reference)) {
      throw new Error(`Story entity references are required to resolve refSlug: ${reference}`);
    }

    return reference;
  }

  if (entityReferences.some((entity) => entity.id === reference)) {
    return reference;
  }

  const entity = resolveStoryEntityReference(reference, referenceIndex);

  if (entity === null) {
    throw new Error(`Unknown story entity reference: ${reference}`);
  }

  return entity.id;
}

function resolveStorySceneReferenceList(
  value: string,
  referenceIndex: ReturnType<typeof createStoryEntityReferenceIndex> | null,
): string[] {
  return parseStorySceneTextList(value)
    .map((reference) => resolveStorySceneReferenceValue(reference, referenceIndex))
    .filter((entityId): entityId is string => entityId !== null);
}

export type StoryScenePresentEntity = {
  readonly entityId: string;
  readonly label: string;
};

/**
 * Список присутствующих персонажей (участники сцены), для которых редактируется блок начальных
 * целей. Резолвит refSlug'и черновика в entityId+label через references; если references ещё не
 * загружены — пусто (редактор целей просто не показывается).
 */
export function resolveStoryScenePresentEntities(
  draft: StoryScenePreparationDraft,
  entityReferences: readonly StoryEntityRefLike[] = [],
): StoryScenePresentEntity[] {
  const referenceIndex = createStoryEntityReferenceIndexOrNull(entityReferences, undefined);

  if (referenceIndex === null) {
    return [];
  }

  const seen = new Set<string>();
  const present: StoryScenePresentEntity[] = [];

  for (const reference of parseStorySceneTextList(draft.participantsText)) {
    const entity = resolveStoryEntityReference(reference, referenceIndex);

    if (entity === null || seen.has(entity.id)) {
      continue;
    }

    seen.add(entity.id);
    present.push({ entityId: entity.id, label: entity.label || entity.refSlug });
  }

  return present;
}

function getActorGoalsText(value: unknown): Record<string, string> {
  if (!Array.isArray(value)) {
    return {};
  }

  const result: Record<string, string> = {};

  for (const item of value) {
    if (!isRecord(item) || typeof item.entityId !== 'string' || item.entityId.trim().length === 0) {
      continue;
    }

    const goals = Array.isArray(item.goals)
      ? item.goals.filter((goal): goal is string => typeof goal === 'string')
      : [];

    if (goals.length > 0) {
      result[item.entityId] = goals.join('\n');
    }
  }

  return result;
}

function getActorConditionsText(value: unknown): Record<string, string> {
  if (!Array.isArray(value)) {
    return {};
  }

  const result: Record<string, string> = {};

  for (const item of value) {
    if (!isRecord(item) || typeof item.entityId !== 'string' || item.entityId.trim().length === 0) {
      continue;
    }

    const conditions = Array.isArray(item.conditions)
      ? item.conditions.filter((tag): tag is string => typeof tag === 'string')
      : [];

    if (conditions.length > 0) {
      result[item.entityId] = conditions.join(STORY_SCENE_TAG_SEPARATOR);
    }
  }

  return result;
}

// Читает скалярную ручку актёра (initiative/voice) в карту entityId → значение. Кладём только явно
// заданные не-дефолтные значения — дефолт диалог подставит сам (toStoryInitiative/VoiceScale).
function getActorScaleText(value: unknown, key: 'initiative' | 'voice'): Record<string, string> {
  if (!Array.isArray(value)) {
    return {};
  }

  const allowed = key === 'initiative' ? storyInitiativeScaleValues : storyVoiceScaleValues;
  const result: Record<string, string> = {};

  for (const item of value) {
    if (!isRecord(item) || typeof item.entityId !== 'string' || item.entityId.trim().length === 0) {
      continue;
    }

    const raw = item[key];

    if (typeof raw === 'string' && (allowed as readonly string[]).includes(raw)) {
      result[item.entityId] = raw;
    }
  }

  return result;
}

function getActorBoundariesText(value: unknown): Record<string, string> {
  if (!Array.isArray(value)) {
    return {};
  }

  const result: Record<string, string> = {};

  for (const item of value) {
    if (!isRecord(item) || typeof item.entityId !== 'string' || item.entityId.trim().length === 0) {
      continue;
    }

    const boundaries = Array.isArray(item.boundaries)
      ? item.boundaries.filter((entry): entry is string => typeof entry === 'string')
      : [];

    if (boundaries.length > 0) {
      result[item.entityId] = boundaries.join('\n');
    }
  }

  return result;
}

function getActorPositions(value: unknown): Record<string, StoryScenePreparationPositionDraft> {
  if (!Array.isArray(value)) {
    return {};
  }

  const result: Record<string, StoryScenePreparationPositionDraft> = {};

  for (const item of value) {
    if (!isRecord(item) || typeof item.entityId !== 'string' || item.entityId.trim().length === 0) {
      continue;
    }

    const position = isRecord(item.position) ? item.position : null;
    const pose = position !== null && typeof position.pose === 'string' ? position.pose : '';

    if (pose.trim().length === 0) {
      continue;
    }

    result[item.entityId] = { pose };
  }

  return result;
}

function parseStorySceneListByEntityId(
  byEntityId: Readonly<Record<string, string>> | undefined,
  split: (value: string) => string[],
): Record<string, string[]> {
  const result: Record<string, string[]> = {};

  for (const [entityId, text] of Object.entries(byEntityId ?? {})) {
    const items = split(text);

    if (items.length > 0) {
      result[entityId] = items;
    }
  }

  return result;
}

function hasUnknownStoryEntityReference(
  value: string,
  referenceIndex: ReturnType<typeof createStoryEntityReferenceIndex>,
): boolean {
  return parseStorySceneTextList(value).some(
    (reference) => resolveStoryEntityReference(reference, referenceIndex) === null,
  );
}

function hasStoryEntityRefSlug(value: string): boolean {
  return parseStorySceneTextList(value).some(isStoryEntityRefSlug);
}

function isStoryEntityRefSlug(value: string): boolean {
  return /^[A-Z]{2,}_[A-Z0-9_]+_\d+$/.test(value.trim());
}

function parseSoftLengthValue(value: string): number | null {
  const trimmed = value.trim();

  if (!/^\d+$/.test(trimmed)) {
    return null;
  }

  const parsed = Number(trimmed);

  return Number.isSafeInteger(parsed) ? parsed : null;
}

function getSceneSetup(session: Session | null): Record<string, unknown> | null {
  const settings = session?.settings;

  if (!isRecord(settings) || !isRecord(settings.story) || !isRecord(settings.story.sceneSetup)) {
    return null;
  }

  return settings.story.sceneSetup;
}

function getString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function getNullableString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function getStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((item): item is string => typeof item === 'string');
}

function getActorIds(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((item) => (isRecord(item) ? item.entityId : null))
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

function getSoftLengthValue(value: unknown): string {
  if (!isRecord(value) || typeof value.value !== 'number') {
    return '';
  }

  return String(value.value);
}

function getSoftLengthNote(value: unknown): string {
  return isRecord(value) && typeof value.note === 'string' ? value.note : '';
}

function getReferenceFileIds(value: unknown): string[] {
  if (!isRecord(value) || !Array.isArray(value.fileIds)) {
    return [];
  }

  return value.fileIds.filter((item): item is string => typeof item === 'string');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
