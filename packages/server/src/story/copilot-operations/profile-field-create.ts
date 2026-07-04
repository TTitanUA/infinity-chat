import { z } from 'zod';
import { copilotProfileFieldCreatePayloadSchema } from '@shared/story-copilot';
import type { StoryEntityKindId } from '@shared/story-codex';
import {
  storyProfileFieldGenderScopeSchema,
  storyProfileFieldTypeSchema,
  storyProfileFieldValueFormatSchema,
} from '@shared/story-profile-fields';
import {
  completeCopilotStageJson,
  fixCopilotJsonSemicolons,
  type CopilotOperationContext,
  type CopilotOperationResult,
} from './types';

/**
 * Операция «предложить новое поле профиля» (Ф7c): единственная JSON-стадия, унаследованная ПО СУТИ
 * от клиентского ассистента поля (снесённый StoryProfileFieldAssistantDrawer.tsx
 * buildProfileFieldAssistantPrompt / story-profile-field-assistant-tools.ts) — та же роль (поля
 * профиля вида сущности: label/key/fieldType/valueFormat/settings/genderScope/defaultVisibility),
 * но как серверный исполнитель операции соавтора, а не отдельный чат-дровер.
 *
 * Метазадача (не персонажная правка) — recall НЕ вызывается: список ЗАНЯТЫХ ключей в промпте уже
 * достаточен для нормальной генерации, семантического контекста истории поле профиля не требует.
 * Уникальность key НЕ проверяется здесь (только предупреждение в промпте) — финальную проверку
 * делает аппликатор (storyCodex.createProfileField сам бросает RangeError на дубль, см.
 * copilot-service.ts), поэтому повторная попытка модели не нужна на этом основании.
 */

const COPILOT_PROFILE_FIELD_CREATE_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON по схеме без markdown и пояснений.';

const copilotProfileFieldSettingsDraftSchema = z
  .object({
    min: z.number().optional(),
    max: z.number().optional(),
    options: z.array(z.string().trim().max(160)).max(60).optional(),
    separator: z.string().trim().max(12).optional(),
    step: z.number().optional(),
    unit: z.string().trim().max(80).optional(),
    // Категория вики (key существующей story_profile_field_groups, НЕ label) — модель выбирает из
    // списка в промпте (buildProfileFieldCreateSystemPrompt). Галлюцинированный key, не входящий в
    // справочник вида на момент генерации, вычищается ПОСЛЕ completeCopilotStageJson, ДО финального
    // payload-parse (см. runProfileFieldCreateOperation) — само поле останется без категории (вики
    // покажет его в «Прочее»), а не уронит всю операцию.
    group: z.string().trim().max(120).optional(),
  })
  .strict();

// Локальная Zod-схема выхода стадии — то же множество полей, что copilotProfileFieldCreatePayloadSchema
// (переиспользующая серверную storyProfileFieldCreateSchema), но БЕЗ дефолтов схемы: черновик модели
// должен различать «поле не упомянуто» от «поле явно задано» ДО финального parse (иначе санитайзер
// не смог бы отличить одно от другого при отбраковке невалидных enum-значений).
const copilotProfileFieldCreateDraftSchema = z
  .object({
    key: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(/^[a-z][a-z0-9_]*$/u),
    label: z.string().trim().min(1).max(160),
    description: z.string().trim().max(2000).optional(),
    fieldType: storyProfileFieldTypeSchema.optional(),
    valueFormat: storyProfileFieldValueFormatSchema.optional(),
    isRequired: z.boolean().optional(),
    includeInContext: z.boolean().optional(),
    genderScope: storyProfileFieldGenderScopeSchema.optional(),
    defaultVisibility: z.enum(['public', 'private']).optional(),
    promptHint: z.string().trim().max(4000).optional(),
    settings: copilotProfileFieldSettingsDraftSchema.optional(),
  })
  .strict();

export type CopilotProfileFieldCreateDraft = z.output<typeof copilotProfileFieldCreateDraftSchema>;

export async function runProfileFieldCreateOperation(
  ctx: CopilotOperationContext,
): Promise<CopilotOperationResult> {
  const kindId: StoryEntityKindId = ctx.kindId ?? 'character';
  const existingFields = await ctx.repositories.storyProfileFields.listFields({
    projectId: ctx.project.id,
    kindId,
    includeDisabled: true,
  });
  const occupiedKeys = new Set(existingFields.map((field) => field.key));
  // Справочник категорий вида (вторая итерация категорий полей профиля) — модель выбирает
  // существующий key вместо изобретения своей категории; список групп идёт и в промпт, и в
  // валидацию галлюцинированного ключа ниже.
  const groups = await ctx.repositories.storyProfileFieldGroups.listGroups({
    projectId: ctx.project.id,
    kindId,
  });
  const knownGroupKeys = new Set(groups.map((group) => group.key));

  const messages = [
    {
      role: 'system' as const,
      content: buildProfileFieldCreateSystemPrompt(kindId, occupiedKeys, groups),
    },
    { role: 'user' as const, content: `[Инструкция]\n${ctx.instruction}` },
  ];

  ctx.emitProgress?.('Стадия 1/1: новое поле профиля');

  const draft = await completeCopilotStageJson({
    call: ctx.call,
    messages,
    schema: copilotProfileFieldCreateDraftSchema,
    sanitize: sanitizeCopilotProfileFieldCreateDraft,
    preprocessRaw: fixCopilotJsonSemicolons,
    ...(ctx.captureTrace === undefined ? {} : { captureTrace: ctx.captureTrace }),
    ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
    retryHint: COPILOT_PROFILE_FIELD_CREATE_RETRY_HINT,
  });

  // Галлюцинированный ключ категории (не входит в справочник вида НА МОМЕНТ генерации) не должен
  // ехать в данные — поле просто останется без категории (вики покажет его в «Прочее»), а не
  // уронит всю операцию ошибкой валидации.
  const draftGroup = draft.settings?.group;
  const sanitizedDraft =
    draftGroup !== undefined && !knownGroupKeys.has(draftGroup)
      ? { ...draft, settings: omitGroupSetting(draft.settings) }
      : draft;

  const payload = copilotProfileFieldCreatePayloadSchema.parse({
    kindId,
    ...sanitizedDraft,
  });

  return {
    kind: 'profile-field.create',
    payload,
    summaryText: `Предлагаю новое поле «${draft.label}» (${draft.key}) для ${kindId}`,
  };
}

function buildProfileFieldCreateSystemPrompt(
  kindId: StoryEntityKindId,
  occupiedKeys: ReadonlySet<string>,
  groups: readonly ProfileFieldCreatePromptGroup[],
): string {
  return [
    'Ты исполнитель операции «предложить новое поле профиля» интерактивной истории.',
    `Поле создаётся для вида сущности: ${kindId}.`,
    'Верни строго один JSON-объект без markdown и пояснений — черновик нового поля.',
    'Пример: {"label":"Боевой стиль","key":"combat_style","fieldType":"select","valueFormat":"enum_one","genderScope":"all","defaultVisibility":"public","description":"...","promptHint":"...","settings":{"options":["Фехтование","Магия"]},"includeInContext":true,"isRequired":false}',
    'fieldType: short_text, tag_list, number, select.',
    'valueFormat для short_text: free_text; для tag_list: compact_tags или sd_visual_tags; для number: number или range; для select: enum_one или enum_many.',
    kindId === 'character'
      ? 'genderScope для персонажей: all для всех, male только для мужских персонажей, female только для женских персонажей.'
      : 'genderScope доступен только для персонажей; для этого типа сущности всегда используй all.',
    'settings для select содержит options; для tag_list содержит separator; для number содержит min, max, step, unit.',
    'defaultVisibility — стартовая видимость поля у сущности: public (виден другим персонажам) или private (скрыт, пока не раскроется по сюжету; используй для тайн, секретов, скрытых мотивов). По умолчанию public.',
    'key — ЛАТИНИЦА, snake_case, начинается с буквы, без кириллицы. НЕ используй ключ из списка уже занятых ниже.',
    `Уже занятые ключи для ${kindId}: ${occupiedKeys.size > 0 ? [...occupiedKeys].join(', ') : '(нет)'}.`,
    // Категории вики (вторая итерация): промпт упоминает список категорий, только если он непуст —
    // пустой справочник вида (только что созданный проект без category-сидов на этом виде) не должен
    // засорять промпт пустой инструкцией.
    ...(groups.length > 0
      ? [
          `Категории вики для ${kindId}: ${groups.map((group) => `${group.key} — ${group.label}`).join('; ')}.`,
          'В settings.group укажи key подходящей категории из списка (не label!). Если не подходит ни одна — не указывай group вовсе.',
        ]
      : []),
  ].join('\n');
}

type ProfileFieldCreatePromptGroup = {
  readonly key: string;
  readonly label: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Best-effort санитайзер ДО Zod (как sanitizeCopilotParametersPatchDraft в parameters-patch.ts):
// не-record вход → return raw (retry, урок Ф7a); enum-невалидные значения ОТДЕЛЬНОГО поля
// отбрасываются (поле пропускается — валидная схема применит дефолт при финальном parse), а не
// роняют весь черновик.
function sanitizeCopilotProfileFieldCreateDraft(raw: unknown): unknown {
  if (!isRecord(raw)) {
    return raw;
  }

  const fieldType = sanitizeEnumValue(raw.fieldType, storyProfileFieldTypeSchema.options);
  const valueFormat = sanitizeEnumValue(raw.valueFormat, storyProfileFieldValueFormatSchema.options);
  const genderScope = sanitizeEnumValue(raw.genderScope, storyProfileFieldGenderScopeSchema.options);
  const defaultVisibility = sanitizeEnumValue(raw.defaultVisibility, ['public', 'private']);
  const settingsRecord = isRecord(raw.settings) ? raw.settings : undefined;
  // Локальная модель предсказуемо кладёт категорию на верхний уровень черновика вместо
  // settings.group (подтверждено live-трассой) — перекладываем, а не теряем: ключ всё равно
  // валидируется против справочника вида после стадии.
  const topLevelGroup =
    typeof raw.group === 'string' && raw.group.trim().length > 0 ? raw.group.trim() : undefined;
  const settings =
    topLevelGroup !== undefined && settingsRecord?.group === undefined
      ? { ...(settingsRecord ?? {}), group: topLevelGroup }
      : settingsRecord;

  return {
    ...(typeof raw.key === 'string' ? { key: raw.key } : {}),
    ...(typeof raw.label === 'string' ? { label: raw.label } : {}),
    ...(typeof raw.description === 'string' ? { description: raw.description } : {}),
    ...(fieldType === undefined ? {} : { fieldType }),
    ...(valueFormat === undefined ? {} : { valueFormat }),
    ...(typeof raw.isRequired === 'boolean' ? { isRequired: raw.isRequired } : {}),
    ...(typeof raw.includeInContext === 'boolean' ? { includeInContext: raw.includeInContext } : {}),
    ...(genderScope === undefined ? {} : { genderScope }),
    ...(defaultVisibility === undefined ? {} : { defaultVisibility }),
    ...(typeof raw.promptHint === 'string' ? { promptHint: raw.promptHint } : {}),
    ...(settings === undefined ? {} : { settings }),
  };
}

function sanitizeEnumValue(value: unknown, allowedValues: readonly string[]): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const normalized = value.trim();

  return allowedValues.includes(normalized) ? normalized : undefined;
}

/** Убирает settings.group из черновика (галлюцинированный ключ категории) — остаток settings
 * (options/separator/min/max/step/unit) сохраняется как есть. */
function omitGroupSetting(
  settings: CopilotProfileFieldCreateDraft['settings'],
): CopilotProfileFieldCreateDraft['settings'] {
  if (settings === undefined) {
    return settings;
  }

  const rest = { ...settings };

  delete rest.group;

  return rest;
}
