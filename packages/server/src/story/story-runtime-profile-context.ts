import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { JsonValue, StoryEntityProfileFieldRow, StoryEntityRow } from '@main/db/schema';
import {
  normalizeStoryAttributeVisibilityMap,
  resolveAttributeVisibility,
} from '@shared/story-attribute-visibility';
import {
  compareStoryProfilePromptFields,
  formatStoryProfileFieldPromptLine,
  type StoryProfilePromptJsonValue,
} from '@shared/story-profile-field-prompts';
import { isStoryProfileFieldGenderScopeApplicable } from '@shared/story-profile-fields';
import type { StoryScenePreparation } from '@shared/story-settings';

// Сжатие L1 чужих (аудит #C): публичные поведенческие поля ДРУГИХ present (характер/манеры/роль)
// печатаются полным текстом — стена слов на каждого. Для per-NPC viewer'а режем значения чужих до
// краткой длины (свой профиль и всеведущий нарратор/писатель — полностью, без обрезки). Короткие
// значения (имя/возраст/роль) не страдают, длинные абзацы сворачиваются в блерб.
export const STORY_OTHER_PROFILE_VALUE_MAX = 120;
// № 9 п.4: чужих present сворачиваем в ОДНУ строку (имя + краткий публичный гист через «; »), а не в
// многострочную стену «поле: значение» на каждого. Общий кап на всю строку чужого. Свой профиль и
// всеведущий нарратор/писатель — без изменений (многострочно/полно).
export const STORY_OTHER_PROFILE_LINE_MAX = 160;

export async function loadStoryRuntimeProfileFields(input: {
  readonly kindIds: readonly StoryEntityRow['kind_id'][];
  readonly projectId: string;
  readonly repositories: Repositories;
}): Promise<StoryEntityProfileFieldRow[]> {
  const kindIds = [...new Set(input.kindIds)];
  const fieldGroups = await Promise.all(
    kindIds.map((kindId) =>
      input.repositories.storyProfileFields.listFields({
        kindId,
        projectId: input.projectId,
      }),
    ),
  );

  return fieldGroups.flat();
}

export function collectStoryProfileContextSceneEntityIds(
  sceneSetup: StoryScenePreparation,
): string[] {
  return [
    ...new Set([
      ...sceneSetup.participants,
      ...sceneSetup.actors.map((actor) => actor.entityId),
      ...(sceneSetup.playerRoleEntityId === null ? [] : [sceneSetup.playerRoleEntityId]),
      // Сущность-локация сцены (gripe № 11): её профиль (visual/atmosphere/function/landmarks…)
      // рендерится тем же блоком «Контекст профилей истории» → атрибуты места доезжают в ход.
      ...(sceneSetup.locationEntityId === null ? [] : [sceneSetup.locationEntityId]),
      ...sceneSetup.references.storyEntityIds,
    ]),
  ];
}

export function buildStoryRuntimeProfileContext(input: {
  readonly entities: readonly StoryEntityRow[];
  readonly profileFields: readonly StoryEntityProfileFieldRow[];
  readonly sceneEntityIds: readonly string[];
  /**
   * Firewall (L1): when set to a holder's entity id, private attributes of every OTHER scene
   * entity are withheld — the viewer sees its own full L1 plus only the public L1 of others.
   * Omit (or `null`) for omniscient consumers (narrator/writer/choices) that see everything.
   */
  readonly viewerEntityId?: string | null;
  /**
   * Печатать ли блок «Схема:» (определения полей с type/format/settings/aiHint). Нужен всеведущим
   * потребителям (нарратор/экстракт) для уважения форматов. Для per-NPC отыгрыша это authoring-
   * метадата-шум — там передаём `false`, оставляя только значения профилей.
   */
  readonly includeSchema?: boolean;
}): string | null {
  const includeSchema = input.includeSchema ?? true;
  const contextFields = input.profileFields
    .filter((field) => field.is_enabled && field.include_in_context)
    .filter((field) => field.storage_path === `attributes.${field.key}`)
    .sort(
      (left, right) => left.sort_order - right.sort_order || left.label.localeCompare(right.label),
    );

  if (contextFields.length === 0) {
    return null;
  }

  const sceneEntityIds = new Set(input.sceneEntityIds);
  const sceneEntities = input.entities
    .filter((entity) => sceneEntityIds.has(entity.id))
    .filter((entity) => entity.status === 'active' && entity.visibility !== 'private')
    .sort((left, right) => left.label.localeCompare(right.label));
  const schemaLines = includeSchema
    ? contextFields
        .filter((field) =>
          sceneEntities.some((entity) => isProfileFieldApplicableToEntity(field, entity)),
        )
        .map((field) => toPromptField(field))
        .sort(compareStoryProfilePromptFields)
        .map((field) => formatStoryProfileFieldPromptLine(field, { includeRequired: true }))
    : [];
  const omniscient = input.viewerEntityId === undefined || input.viewerEntityId === null;
  const valueLines = sceneEntities
    .map((entity) => {
      const isSelf = entity.id === input.viewerEntityId;

      const isOther = !omniscient && !isSelf;
      // Локация/обстановка сцены (gripe № 11 follow-up) — общий фон, а не «чужой персонаж»: её
      // ПУБЛИЧНЫЙ профиль показываем НПС ПОЛНО (без трима «other» и без вырезки визуальных тегов —
      // визуал места важен для отыгрыша). Приватка места (secrets/extras) при этом всё равно скрыта
      // от НПС: `includePrivate` завязан только на self/всеведущего, поэтому firewall места держится.
      const isSharedSceneEntity = entity.kind_id !== 'character';
      const isTrimmedOther = isOther && !isSharedSceneEntity;

      return formatEntityProfileValues(entity, contextFields, {
        includePrivate: omniscient || isSelf,
        // Сжатие контекста НПС: SD-визуальные теги (внешность/одежда) — это метадата для генерации
        // картинки, агенту НПС для отыгрыша они не нужны, особенно про ЧУЖИХ. У per-NPC viewer'а
        // режем их у других present-персонажей (свой профиль, локация и всеведущий нарратор — без изменений).
        excludeVisualTags: isTrimmedOther,
        // L1 чужих — кратко: длинные поведенческие тексты других present обрезаем (свой/всеведущий/
        // локация — полностью). См. STORY_OTHER_PROFILE_VALUE_MAX.
        ...(isTrimmedOther ? { maxValueLength: STORY_OTHER_PROFILE_VALUE_MAX } : {}),
        // № 9 п.4: чужой present-персонаж — ОДНА строка значений (общий кап), а не стена «поле: значение».
        // Только в per-NPC читаемом пути (без «Схемы:»); схема-несущий key=value-путь не трогаем.
        ...(isTrimmedOther && !includeSchema
          ? { singleLine: true, maxLineLength: STORY_OTHER_PROFILE_LINE_MAX }
          : {}),
        // Читаемая раскладка только для per-NPC блока (без «Схемы:»): заголовок-персонаж + по строке
        // на поле с человеческим лейблом, без служебных slug/kind. Всеведущий путь (нарратор/экстракт)
        // держит компактный `key=value`, т.к. его ключи завязаны на блок «Схема:».
        readable: !includeSchema,
      });
    })
    .filter((line): line is string => line !== null);

  // Без схемы и без значений per-NPC блок пустой — не зашумляем промпт «none»-болванкой.
  if (!includeSchema && valueLines.length === 0) {
    return null;
  }

  return [
    'Контекст профилей истории:',
    includeSchema
      ? 'Используй эти значения профилей как устойчивые ограничения сцены. Уважай тип/формат/настройки схемы при трактовке чисел, выборов, тегов и текста. Не выводи этот блок как видимую прозу.'
      : 'Устойчивые факты о персонажах сцены. Учитывай их, но не выводи этот блок как видимую прозу.',
    ...(includeSchema ? ['Схема:', ...(schemaLines.length === 0 ? ['none'] : schemaLines)] : []),
    'Значения профилей сущностей сцены:',
    ...(valueLines.length === 0 ? ['none'] : valueLines),
  ].join('\n');
}

/**
 * Per-NPC компиляция образа сцены (живая модель мира Ф4.2, детерминированный срез): для каждого
 * холдера — его viewer-aware L1 (свой полный профиль public+private + только публичные атрибуты
 * других present). Это тот самый firewall-сем Ф1: per-NPC агент впервые получает сырые L1-атрибуты,
 * не нарушая приватность чужого. Кэш на сцену и LLM-подсказка начальных целей — отложены (срез
 * чистый и дешёвый, пересобирается на ход). Возвращает только холдеров с непустым блоком.
 */
export function buildStoryNpcProfileContextByHolder(input: {
  readonly entities: readonly StoryEntityRow[];
  readonly profileFields: readonly StoryEntityProfileFieldRow[];
  readonly sceneEntityIds: readonly string[];
  readonly holderEntityIds: readonly string[];
}): Map<string, string> {
  const byHolder = new Map<string, string>();

  for (const holderEntityId of input.holderEntityIds) {
    const block = buildStoryRuntimeProfileContext({
      entities: input.entities,
      profileFields: input.profileFields,
      sceneEntityIds: input.sceneEntityIds,
      viewerEntityId: holderEntityId,
      // Per-NPC отыгрышу схема полей не нужна — это authoring-метадата (см. аудит, #2a).
      includeSchema: false,
    });

    if (block !== null) {
      byHolder.set(holderEntityId, block);
    }
  }

  return byHolder;
}

/**
 * Ф6.1 (растворение персоны): источник фрагментов для firewall-редакции вместо устаревшего
 * `private_notes`. Для каждого холдера собирает значения его ПРИВАТНЫХ атрибутов (resolved private),
 * которые затем вырезаются из публичного выхода НПС. Покрывает все включённые приватные атрибуты,
 * а не только include_in_context — defense-in-depth (лишняя редакция невидимого секрета безвредна).
 */
export function buildStoryNpcPrivateRedactionTextByHolder(input: {
  readonly entities: readonly StoryEntityRow[];
  readonly profileFields: readonly StoryEntityProfileFieldRow[];
  readonly holderEntityIds: readonly string[];
}): Map<string, string> {
  const byHolder = new Map<string, string>();
  const holders = new Set(input.holderEntityIds);
  const attributeFields = input.profileFields.filter(
    (field) => field.is_enabled && field.storage_path === `attributes.${field.key}`,
  );

  for (const entity of input.entities) {
    if (!holders.has(entity.id) || entity.status !== 'active') {
      continue;
    }

    const attributes = decodeJson<Record<string, JsonValue>>(entity.attributes_json);
    const visibilityMap = normalizeStoryAttributeVisibilityMap(
      decodeJson<JsonValue>(entity.attribute_visibility_json),
    );
    const privateValues = attributeFields
      .filter((field) => isProfileFieldApplicableToAttributes(field, entity.kind_id, attributes))
      .filter(
        (field) =>
          resolveAttributeVisibility(
            { key: field.key, defaultVisibility: field.default_visibility },
            { attributeVisibility: visibilityMap },
          ) === 'private',
      )
      .map((field) => formatAttributeValue(attributes[field.key]))
      .filter((value) => value.length > 0);

    if (privateValues.length > 0) {
      byHolder.set(entity.id, privateValues.join('\n'));
    }
  }

  return byHolder;
}

function toPromptField(field: StoryEntityProfileFieldRow) {
  return {
    description: field.description,
    fieldType: field.field_type,
    genderScope: field.gender_scope,
    isRequired: field.is_required,
    key: field.key,
    label: field.label,
    promptHint: field.prompt_hint,
    settings: decodeJson<StoryProfilePromptJsonValue>(field.settings_json),
    sortOrder: field.sort_order,
    valueFormat: field.value_format,
  };
}

function formatEntityProfileValues(
  entity: StoryEntityRow,
  fields: readonly StoryEntityProfileFieldRow[],
  options: {
    readonly includePrivate: boolean;
    readonly excludeVisualTags?: boolean;
    readonly maxValueLength?: number;
    readonly readable?: boolean;
    readonly singleLine?: boolean;
    readonly maxLineLength?: number;
  },
): string | null {
  const attributes = decodeJson<Record<string, JsonValue>>(entity.attributes_json);
  const visibilityMap = options.includePrivate
    ? null
    : normalizeStoryAttributeVisibilityMap(
        decodeJson<JsonValue>(entity.attribute_visibility_json),
      );
  const visibleFields = fields
    .filter((field) => isProfileFieldApplicableToAttributes(field, entity.kind_id, attributes))
    .filter((field) => options.excludeVisualTags !== true || field.value_format !== 'sd_visual_tags')
    .filter(
      (field) =>
        options.includePrivate ||
        resolveAttributeVisibility(
          { key: field.key, defaultVisibility: field.default_visibility },
          { attributeVisibility: visibilityMap },
        ) === 'public',
    )
    .map((field) => {
      const value = truncateProfileValue(
        formatAttributeValue(attributes[field.key]),
        options.maxValueLength,
      );

      return value.length === 0 ? null : { field, value };
    })
    .filter((entry): entry is { field: StoryEntityProfileFieldRow; value: string } => entry !== null);

  if (visibleFields.length === 0) {
    return null;
  }

  // № 9 п.4: чужой present — одна компактная строка значений (через «; », общий кап), без
  // многострочной стены полей. Лейблы полей опускаем: для краткого «кто это» хватает значений
  // (роль/гист), свой профиль остаётся полным с лейблами ниже.
  if (options.singleLine === true) {
    const joined = visibleFields.map(({ value }) => value).join('; ');

    return `- ${entity.label}: ${truncateProfileValue(joined, options.maxLineLength)}`;
  }

  // Per-NPC: читаемая раскладка — заголовок-персонаж и по строке на поле с человеческим лейблом, без
  // служебных `(slug) [kind]` и без неоднозначного `key=value; key=value` (где `; ` внутри значения
  // сливался с разделителем полей). Лейбл поля свой → внутренний `; ` тегов уже не двусмысленен.
  if (options.readable === true) {
    const lines = visibleFields.map(
      ({ field, value }) => `  ${field.label.trim() || field.key}: ${value}`,
    );

    return [`- ${entity.label}:`, ...lines].join('\n');
  }

  return `- ${entity.label} (${entity.ref_slug}) [${entity.kind_id}]: ${visibleFields
    .map(({ field, value }) => `${field.key}=${value}`)
    .join('; ')}`;
}

function isProfileFieldApplicableToEntity(
  field: StoryEntityProfileFieldRow,
  entity: StoryEntityRow,
): boolean {
  const attributes = decodeJson<Record<string, JsonValue>>(entity.attributes_json);

  return isProfileFieldApplicableToAttributes(field, entity.kind_id, attributes);
}

function isProfileFieldApplicableToAttributes(
  field: StoryEntityProfileFieldRow,
  entityKindId: StoryEntityRow['kind_id'],
  attributes: Record<string, JsonValue>,
): boolean {
  return (
    field.kind_id === entityKindId &&
    isStoryProfileFieldGenderScopeApplicable(field.gender_scope, attributes.gender)
  );
}

function formatAttributeValue(value: JsonValue | undefined): string {
  if (typeof value === 'string') {
    return normalizeInlineText(value);
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (Array.isArray(value)) {
    return value.map(formatAttributeValue).filter(Boolean).join('; ');
  }

  return '';
}

function normalizeInlineText(value: string): string {
  return value.replace(/\s+/gu, ' ').trim();
}

// Обрезка значения профиля до краткой длины (только для L1 чужих). Без maxLength или для коротких
// значений — без изменений; длинные сворачиваются с многоточием. Режем по ГРАНИЦЕ тега/слова
// (последний `; `, `, ` или пробел), а не посреди символа — иначе последний тег превращался в
// бессмыслицу («…непредска…», «…защи…»). Если внятной границы у конца нет — жёсткий срез как фолбэк.
function truncateProfileValue(value: string, maxLength: number | undefined): string {
  if (maxLength === undefined || value.length <= maxLength) {
    return value;
  }

  const slice = value.slice(0, maxLength - 1);
  const minKeep = Math.floor((maxLength - 1) / 2);
  // Предпочитаем границу СПИСКА тегов (`; ` / `, `) — режем ровно между тегами, без огрызка и без
  // висящего разделителя. Только если внятного разделителя у конца нет (сплошной free-text абзац) —
  // падаем на границу слова. Пробел из самого `; ` сюда не годится (дал бы «скрытный;»), поэтому
  // разделитель тегов проверяем первым. Если и слова нет — жёсткий срез как фолбэк.
  const tagBoundary = Math.max(slice.lastIndexOf('; '), slice.lastIndexOf(', '));
  const wordBoundary = slice.lastIndexOf(' ');
  const boundary =
    tagBoundary >= minKeep ? tagBoundary : wordBoundary >= minKeep ? wordBoundary : -1;
  const kept = boundary >= 0 ? slice.slice(0, boundary) : slice;

  return `${kept.trimEnd()}…`;
}
