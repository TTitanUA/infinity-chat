import {
  storySceneSessionSettingsSchema,
  type StorySceneSessionSettings,
} from '@shared/story-scene-settings';

// Узкие структурные типы вместо полных IPC DTO: pure-функция не должна тянуть зависимость на весь
// storyCodex/storyCharacterAgents контракт ради пары полей, и фикстуры в тестах остаются короткими.
export type StoryReadinessEntity = {
  readonly id: string;
  readonly kindId: string;
  readonly label: string;
  readonly status: string;
  readonly attributes: unknown;
};

export type StoryReadinessAgent = {
  readonly entityId: string;
  readonly enabled: boolean;
  readonly displayName: string;
  readonly goals: readonly string[];
};

// Кап на пункты «важная сущность с дырами» (Ф2 п. 5): важных персонажей может быть много, но
// чек-лист должен оставаться коротким списком «что сделать сейчас», а не простынёй.
const ENTITY_MISSING_FIELDS_ITEM_CAP = 5;
const IMPORTANT_ENTITY_MIN_IMPORTANCE = 3;

export type StoryReadinessChecklistItemKind =
  | 'pending-review'
  | 'scene-unprepared'
  | 'agent-without-goals'
  | 'draft-not-extracted'
  | 'entity-missing-fields'
  | 'no-scenes';

export type StoryReadinessChecklistTarget =
  | { readonly type: 'completion-review'; readonly id: string }
  | { readonly type: 'scene'; readonly id: string }
  | { readonly type: 'entity'; readonly id: string }
  | { readonly type: 'draft' };

export type StoryReadinessChecklistItem = {
  readonly id: string;
  readonly kind: StoryReadinessChecklistItemKind;
  readonly title: string;
  readonly description: string;
  readonly target: StoryReadinessChecklistTarget;
};

export type StoryReadinessSceneSession = {
  readonly id: string;
  readonly title: string;
  // Настройки сцены как они лежат в session.settings_json.story — уже распарсенные схемой сцены
  // вызывающей стороной (сервисом), а не сырой unknown, чтобы pure-функция оставалась чистой от
  // Zod-парсинга и целиком тестировалась на литеральных фикстурах.
  readonly story: StorySceneSessionSettings;
};

export type BuildStoryReadinessChecklistInput = {
  readonly draftMarkdown: string;
  readonly sceneSessions: readonly StoryReadinessSceneSession[];
  readonly entities: readonly StoryReadinessEntity[];
  readonly agents: readonly StoryReadinessAgent[];
};

export function buildStoryReadinessChecklist(
  input: BuildStoryReadinessChecklistInput,
): StoryReadinessChecklistItem[] {
  const items: StoryReadinessChecklistItem[] = [];

  items.push(...buildPendingReviewItems(input.sceneSessions));
  items.push(...buildSceneUnpreparedItems(input.sceneSessions));
  items.push(...buildAgentWithoutGoalsItems(input.agents));
  items.push(...buildDraftNotExtractedItem(input.draftMarkdown, input.entities));
  items.push(...buildEntityMissingFieldsItems(input.entities));
  items.push(...buildNoScenesItem(input.sceneSessions));

  return items;
}

// Правило 1: сцена завершена, но ревью извлечения ещё не подтверждено — ничего из сцены не попало
// в кодекс молча (privacy/canon-by-review инвариант), значит это самый срочный пункт списка.
function buildPendingReviewItems(
  sceneSessions: readonly StoryReadinessSceneSession[],
): StoryReadinessChecklistItem[] {
  return sceneSessions
    .filter(
      (session) =>
        session.story.phase === 'completed' && session.story.completionReview?.status === 'pending',
    )
    .map((session) => ({
      id: `pending-review:${session.id}`,
      kind: 'pending-review' as const,
      title: `Заверши ревью сцены «${session.title}»`,
      description: 'Сцена завершена, но извлечение ещё не подтверждено — в кодекс ничего не попадёт само.',
      target: { type: 'completion-review' as const, id: session.id },
    }));
}

// Правило 2: сцена ещё в черновике подготовки — перечисляем конкретные дыры, чтобы пункт сразу
// отвечал «чего не хватает», а не просто «сцена не готова». Ограничено фазой draft: confirmPreparation
// — единственный переход draft→ready и требует confirmed=true, так что ready/playing/completed уже
// прошли подготовку и не должны второй раз всплывать здесь, даже если sceneSetup исторически пуст.
function buildSceneUnpreparedItems(
  sceneSessions: readonly StoryReadinessSceneSession[],
): StoryReadinessChecklistItem[] {
  return sceneSessions
    .filter((session) => session.story.phase === 'draft')
    .map((session) => {
      const gaps = describeScenePreparationGaps(session.story);
      const description =
        gaps.length > 0
          ? `Не хватает: ${gaps.join(', ')}.`
          : 'Все поля заполнены — осталось подтвердить подготовку.';

      return {
        id: `scene-unprepared:${session.id}`,
        kind: 'scene-unprepared' as const,
        title: `Подготовь сцену «${session.title}»`,
        description,
        target: { type: 'scene' as const, id: session.id },
      };
    });
}

function describeScenePreparationGaps(story: StorySceneSessionSettings): string[] {
  const setup = story.sceneSetup;
  const gaps: string[] = [];

  if (setup === undefined || setup.location.trim().length === 0) {
    gaps.push('локация');
  }

  if (setup === undefined || setup.actors.length === 0) {
    gaps.push('состав актёров');
  }

  if (setup === undefined || setup.openingSituation.trim().length === 0) {
    gaps.push('стартовая ситуация');
  }

  const actorsWithoutGoals = (setup?.actors ?? []).filter(
    (actor) => actor.controller === 'ai-personal' && actor.goals.length === 0,
  );

  if (actorsWithoutGoals.length > 0) {
    gaps.push(`цели ai-персонажей (${actorsWithoutGoals.length})`);
  }

  return gaps;
}

// Правило 3: включённый агент без целей на сцену теряет мотивацию в ходе — годная сигнатура прямо
// в кодексе персонажа, не только в подготовке конкретной сцены.
function buildAgentWithoutGoalsItems(
  agents: readonly StoryReadinessAgent[],
): StoryReadinessChecklistItem[] {
  return agents
    .filter((agent) => agent.enabled && agent.goals.length === 0)
    .map((agent) => ({
      id: `agent-without-goals:${agent.entityId}`,
      kind: 'agent-without-goals' as const,
      title: `У «${agent.displayName}» не заданы цели агента`,
      description: 'Без целей включённый агент в сцене потеряет мотивацию и будет действовать наугад.',
      target: { type: 'entity' as const, id: agent.entityId },
    }));
}

// Правило 4: в черновике есть текст, но кодекс пуст по персонажам — эвристика, не точный трекер
// прогресса извлечения (такого маркера в модели нет), поэтому пункт единственный и общий.
function buildDraftNotExtractedItem(
  draftMarkdown: string,
  entities: readonly StoryReadinessEntity[],
): StoryReadinessChecklistItem[] {
  const hasCharacters = entities.some((entity) => entity.kindId === 'character');

  if (draftMarkdown.trim().length === 0 || hasCharacters) {
    return [];
  }

  return [
    {
      id: 'draft-not-extracted',
      kind: 'draft-not-extracted' as const,
      title: 'Черновик ещё не разнесён в кодекс',
      description: 'В черновике есть текст, но ни один персонаж пока не извлечён в кодекс истории.',
      target: { type: 'draft' as const },
    },
  ];
}

// Правило 5: важная (importance >= 3) активная сущность-персонаж без role/personality — заметная
// дыра в кодексе. Капаем на ENTITY_MISSING_FIELDS_ITEM_CAP, чтобы не заспамить чек-лист.
function buildEntityMissingFieldsItems(
  entities: readonly StoryReadinessEntity[],
): StoryReadinessChecklistItem[] {
  const items: StoryReadinessChecklistItem[] = [];

  for (const entity of entities) {
    if (items.length >= ENTITY_MISSING_FIELDS_ITEM_CAP) {
      break;
    }

    if (entity.kindId !== 'character' || entity.status !== 'active') {
      continue;
    }

    if (!isImportantEntity(entity.attributes)) {
      continue;
    }

    const missingFields = describeMissingCharacterFields(entity.attributes);

    if (missingFields.length === 0) {
      continue;
    }

    items.push({
      id: `entity-missing-fields:${entity.id}`,
      kind: 'entity-missing-fields' as const,
      title: `У «${entity.label}» не заполнены ключевые поля`,
      description: `Пусто: ${missingFields.join(', ')}.`,
      target: { type: 'entity' as const, id: entity.id },
    });
  }

  return items;
}

function isImportantEntity(attributes: unknown): boolean {
  const importance = readRecordNumber(attributes, 'importance');

  return importance !== null && importance >= IMPORTANT_ENTITY_MIN_IMPORTANCE;
}

function describeMissingCharacterFields(attributes: unknown): string[] {
  const missing: string[] = [];

  if (readRecordString(attributes, 'role').length === 0) {
    missing.push('роль');
  }

  if (readRecordString(attributes, 'personality').length === 0) {
    missing.push('характер');
  }

  return missing;
}

// Правило 6: в проекте вообще нет сцен — общий пункт-подсказка, не привязанный к конкретной цели.
function buildNoScenesItem(
  sceneSessions: readonly StoryReadinessSceneSession[],
): StoryReadinessChecklistItem[] {
  if (sceneSessions.length > 0) {
    return [];
  }

  return [
    {
      id: 'no-scenes',
      kind: 'no-scenes' as const,
      title: 'В проекте пока нет сцен',
      description: 'Играть пока негде — создай первую сцену на карте истории.',
      target: { type: 'draft' as const },
    },
  ];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readRecordString(value: unknown, key: string): string {
  if (!isRecord(value)) {
    return '';
  }

  const raw = value[key];

  return typeof raw === 'string' ? raw.trim() : '';
}

function readRecordNumber(value: unknown, key: string): number | null {
  if (!isRecord(value)) {
    return null;
  }

  const raw = value[key];

  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

// Экспортируется для сервиса: парсит session.settings_json.story сцены в StorySceneSessionSettings,
// либо возвращает null для не-сценовых/битых сессий (сервис их отфильтрует до вызова pure-функции).
export function parseStoryReadinessSceneSettings(settingsStory: unknown): StorySceneSessionSettings | null {
  const parsed = storySceneSessionSettingsSchema.safeParse(settingsStory);

  return parsed.success ? parsed.data : null;
}
