import { z } from 'zod';
import { copilotAttributeTemplatePayloadSchema } from '@shared/story-copilot';
import { storyEntityKindIdSchema } from '@shared/story-codex';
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
 * Операция «предложить новый шаблон в библиотеку атрибутов» (Ф7c): единственная JSON-стадия,
 * унаследованная ПО СУТИ от клиентского ассистента библиотеки (снесённый
 * StoryAttributeLibraryAssistantDrawer.tsx buildLibraryAssistantPrompt /
 * story-profile-field-assistant-tools.ts) — та же роль (глобальный, project-agnostic шаблон
 * атрибута, переиспользуемый как поле профиля в любом проекте), но как серверный исполнитель
 * операции соавтора, а не отдельный чат-дровер. Только режим создания — редактирование существующих
 * шаблонов остаётся на экране библиотеки (StoryAttributeLibraryScreen), не в скоупе соавтора.
 *
 * Метазадача (не персонажная правка) — recall НЕ вызывается, как и у profile-field-create.ts.
 * Уникальность key НЕ проверяется здесь — финальную проверку делает аппликатор
 * (storyLibrary.createTemplate сам бросает RangeError на дубль, см. copilot-service.ts).
 */

const COPILOT_ATTRIBUTE_TEMPLATE_CREATE_RETRY_HINT =
  'Прошлый ответ не распарсился. Верни строго валидный JSON по схеме без markdown и пояснений.';

const copilotAttributeTemplateSettingsDraftSchema = z
  .object({
    min: z.number().optional(),
    max: z.number().optional(),
    options: z.array(z.string().trim().max(160)).max(60).optional(),
    separator: z.string().trim().max(12).optional(),
    step: z.number().optional(),
    unit: z.string().trim().max(80).optional(),
    // Категория вики (key глобального справочника story_attribute_library_groups, НЕ label) —
    // модель выбирает из списка в промпте; галлюцинированный/чужой ключ вычищается после стадии.
    group: z.string().trim().max(120).optional(),
  })
  .strict();

// Локальная Zod-схема выхода стадии — то же множество полей, что storyAttributeLibraryCreateSchema
// (через copilotAttributeTemplatePayloadSchema), но БЕЗ дефолтов схемы (та же причина, что у
// profile-field-create.ts: санитайзер должен различать «не упомянуто» от «явно задано»).
const copilotAttributeTemplateCreateDraftSchema = z
  .object({
    kindId: storyEntityKindIdSchema.optional(),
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
    genderScope: storyProfileFieldGenderScopeSchema.optional(),
    defaultVisibility: z.enum(['public', 'private']).optional(),
    includeInContext: z.boolean().optional(),
    isRequired: z.boolean().optional(),
    isNsfw: z.boolean().optional(),
    promptHint: z.string().trim().max(4000).optional(),
    settings: copilotAttributeTemplateSettingsDraftSchema.optional(),
  })
  .strict();

export type CopilotAttributeTemplateCreateDraft = z.output<
  typeof copilotAttributeTemplateCreateDraftSchema
>;

export async function runAttributeTemplateCreateOperation(
  ctx: CopilotOperationContext,
): Promise<CopilotOperationResult> {
  const [existingTemplates, libraryGroups] = await Promise.all([
    ctx.repositories.storyAttributeLibrary.listTemplates({
      includeNsfw: true,
    }),
    // Глобальный справочник категорий (0041) — сейчас он character-only (как и вся библиотека),
    // поэтому и промпт-подсказка, и вычистка ниже сверяются с character-ключами.
    ctx.repositories.storyAttributeLibraryGroups.listGroups({ kindId: 'character' }),
  ]);
  const knownGroupKeys = new Set(libraryGroups.map((group) => group.key));

  const messages = [
    {
      role: 'system' as const,
      content: buildAttributeTemplateCreateSystemPrompt(existingTemplates, libraryGroups),
    },
    { role: 'user' as const, content: `[Инструкция]\n${ctx.instruction}` },
  ];

  ctx.emitProgress?.('Стадия 1/1: новый шаблон атрибута');

  const draft = await completeCopilotStageJson({
    call: ctx.call,
    messages,
    schema: copilotAttributeTemplateCreateDraftSchema,
    sanitize: sanitizeCopilotAttributeTemplateCreateDraft,
    preprocessRaw: fixCopilotJsonSemicolons,
    ...(ctx.captureTrace === undefined ? {} : { captureTrace: ctx.captureTrace }),
    ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
    retryHint: COPILOT_ATTRIBUTE_TEMPLATE_CREATE_RETRY_HINT,
  });

  // Галлюцинированный ключ категории не должен ехать в данные — шаблон просто останется без
  // категории. Проверка на kindId здесь больше не нужна: библиотека character-only, и kindId ниже
  // ВСЕГДА принудительно character, что бы модель ни вернула (см. payload.template.kindId ниже).
  const draftGroup = draft.settings?.group;
  const groupIsValid = draftGroup !== undefined && knownGroupKeys.has(draftGroup);
  const sanitizedDraft =
    draftGroup !== undefined && !groupIsValid
      ? { ...draft, settings: omitGroupSetting(draft.settings) }
      : draft;

  // Библиотека атрибутов сейчас character-only (LIBRARY_TEMPLATE_KIND) — какой бы kindId модель ни
  // предложила (species/item/…), реальный шаблон должен уехать в видимый character-бакет, иначе он
  // осядет в невидимом для UI бакете (живой прогон: модель выбрала kindId:"species").
  const payload = copilotAttributeTemplatePayloadSchema.parse({
    template: { ...sanitizedDraft, kindId: 'character' },
  });

  return {
    kind: 'attribute-template.create',
    payload,
    summaryText: `Предлагаю новый шаблон атрибута «${sanitizedDraft.label}» (${sanitizedDraft.key})`,
  };
}

function buildAttributeTemplateCreateSystemPrompt(
  existingTemplates: readonly { readonly key: string; readonly label: string; readonly field_type: string; readonly value_format: string; readonly is_nsfw: boolean }[],
  libraryGroups: readonly { readonly key: string; readonly label: string }[],
): string {
  return [
    'Ты исполнитель операции «предложить новый шаблон атрибута» глобальной библиотеки для интерактивных историй.',
    'Шаблоны библиотеки переиспользуются в проектах как готовые поля профиля персонажа/сущности.',
    'Верни строго один JSON-объект без markdown и пояснений — черновик нового шаблона.',
    'Пример: {"kindId":"character","label":"Боевой стиль","key":"combat_style","fieldType":"select","valueFormat":"enum_one","genderScope":"all","defaultVisibility":"public","description":"...","promptHint":"...","settings":{"options":["Фехтование","Магия"]},"includeInContext":true,"isRequired":false,"isNsfw":false}',
    'Библиотека — только для персонажей: kindId всегда character (другие виды сущностей не поддерживаются).',
    'fieldType: short_text, tag_list, number, select.',
    'valueFormat для short_text: free_text; для tag_list: compact_tags или sd_visual_tags; для number: number или range; для select: enum_one или enum_many.',
    'genderScope: all для всех персонажей, male только для мужских, female только для женских.',
    'settings для select содержит options; для tag_list содержит separator; для number содержит min, max, step, unit.',
    ...(libraryGroups.length > 0
      ? [
          `Категории вики для character-шаблонов: ${libraryGroups.map((group) => `${group.key} — ${group.label}`).join('; ')}.`,
          'В settings.group укажи key подходящей категории из списка (не label!). Если шаблон не для character или не подходит ни одна — не указывай group вовсе.',
        ]
      : []),
    'defaultVisibility — стартовая видимость атрибута у сущности: public (виден другим) или private (скрыт, пока не раскроется по сюжету; используй для тайн, секретов, скрытых мотивов). По умолчанию public.',
    'isNsfw — пометь true, если шаблон уместен только в проектах для взрослых (18+); иначе false.',
    'Ключ всегда latin_snake_case, начинается с буквы, без кириллицы. НЕ используй ключ из списка уже существующих ниже.',
    'Уже существующие шаблоны (ключи не повторять):',
    formatExistingTemplates(existingTemplates),
  ].join('\n');
}

function formatExistingTemplates(
  templates: readonly { readonly key: string; readonly label: string; readonly field_type: string; readonly value_format: string; readonly is_nsfw: boolean }[],
): string {
  if (templates.length === 0) {
    return 'Шаблонов пока нет.';
  }

  return templates
    .map((template) => {
      const nsfw = template.is_nsfw ? ', 18+' : '';

      return `- ${template.key}: ${template.label} (${template.field_type}, ${template.value_format}${nsfw})`;
    })
    .join('\n');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Best-effort санитайзер ДО Zod: не-record вход → return raw (retry, урок Ф7a); enum-невалидные
// значения ОТДЕЛЬНОГО поля отбрасываются (поле пропускается — валидная схема применит дефолт при
// финальном parse), а не роняют весь черновик.
function sanitizeCopilotAttributeTemplateCreateDraft(raw: unknown): unknown {
  if (!isRecord(raw)) {
    return raw;
  }

  const kindId = sanitizeEnumValue(raw.kindId, storyEntityKindIdSchema.options);
  const fieldType = sanitizeEnumValue(raw.fieldType, storyProfileFieldTypeSchema.options);
  const valueFormat = sanitizeEnumValue(raw.valueFormat, storyProfileFieldValueFormatSchema.options);
  const genderScope = sanitizeEnumValue(raw.genderScope, storyProfileFieldGenderScopeSchema.options);
  const defaultVisibility = sanitizeEnumValue(raw.defaultVisibility, ['public', 'private']);
  const settingsRecord = isRecord(raw.settings) ? raw.settings : undefined;
  // Локальная модель предсказуемо кладёт категорию на верхний уровень черновика вместо
  // settings.group (та же болезнь, что у profile-field-create, подтверждена live-трассой) —
  // перекладываем, а не теряем: ключ всё равно валидируется против справочника после стадии.
  const topLevelGroup =
    typeof raw.group === 'string' && raw.group.trim().length > 0 ? raw.group.trim() : undefined;
  const settings =
    topLevelGroup !== undefined && settingsRecord?.group === undefined
      ? { ...(settingsRecord ?? {}), group: topLevelGroup }
      : settingsRecord;

  return {
    ...(kindId === undefined ? {} : { kindId }),
    ...(typeof raw.key === 'string' ? { key: raw.key } : {}),
    ...(typeof raw.label === 'string' ? { label: raw.label } : {}),
    ...(typeof raw.description === 'string' ? { description: raw.description } : {}),
    ...(fieldType === undefined ? {} : { fieldType }),
    ...(valueFormat === undefined ? {} : { valueFormat }),
    ...(genderScope === undefined ? {} : { genderScope }),
    ...(defaultVisibility === undefined ? {} : { defaultVisibility }),
    ...(typeof raw.includeInContext === 'boolean' ? { includeInContext: raw.includeInContext } : {}),
    ...(typeof raw.isRequired === 'boolean' ? { isRequired: raw.isRequired } : {}),
    ...(typeof raw.isNsfw === 'boolean' ? { isNsfw: raw.isNsfw } : {}),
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

/** Убирает settings.group из черновика (галлюцинированный ключ категории / не-character шаблон) —
 * остаток settings (options/separator/min/max/step/unit) сохраняется как есть. */
function omitGroupSetting(
  settings: CopilotAttributeTemplateCreateDraft['settings'],
): CopilotAttributeTemplateCreateDraft['settings'] {
  if (settings === undefined) {
    return settings;
  }

  const rest = { ...settings };

  delete rest.group;

  return rest;
}
