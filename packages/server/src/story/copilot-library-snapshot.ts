import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { JsonValue } from '@main/db/schema';

/**
 * Снапшот-блок для промпта диспетчера соавтора в LIBRARY-РЕЖИМЕ (снос пикера проектов на /library*
 * — см. copilot-service.ts sendTurn/isLibraryScope). Аналог buildCopilotProjectSnapshot +
 * formatCopilotProjectSnapshot (copilot-project-snapshot.ts), но описывает не проект, а глобальную
 * библиотеку атрибутов: список уже существующих шаблонов (чтобы диспетчер не предлагал дублирующий
 * ключ и мог сослаться на категорию) и список категорий вики. Тот же формат маркированных строк
 * `key | ...`, что и остальные copilot-снапшоты, — единообразие промптов важнее для локальной модели,
 * чем для человека.
 */

export type CopilotLibraryTemplateSnapshotEntry = {
  readonly key: string;
  readonly label: string;
  readonly kindId: string;
  readonly fieldType: string;
  readonly categoryLabel: string | null;
  readonly isNsfw: boolean;
};

export type CopilotLibraryGroupSnapshotEntry = {
  readonly key: string;
  readonly label: string;
  readonly kindId: string;
  readonly isSystem: boolean;
};

export type CopilotLibrarySnapshot = {
  readonly templates: readonly CopilotLibraryTemplateSnapshotEntry[];
  readonly groups: readonly CopilotLibraryGroupSnapshotEntry[];
};

export async function buildCopilotLibrarySnapshot(
  repositories: Repositories,
): Promise<CopilotLibrarySnapshot> {
  const [templateRows, groupRows] = await Promise.all([
    repositories.storyAttributeLibrary.listTemplates({ includeNsfw: true }),
    repositories.storyAttributeLibraryGroups.listGroups({}),
  ]);

  const groupLabelByKey = new Map(groupRows.map((group) => [group.key, group.label] as const));

  return {
    templates: templateRows.map((template) => ({
      key: template.key,
      label: template.label,
      kindId: template.kind_id,
      fieldType: template.field_type,
      categoryLabel: resolveTemplateGroupLabel(template.settings_json, groupLabelByKey),
      isNsfw: isDbTrue(template.is_nsfw),
    })),
    groups: groupRows.map((group) => ({
      key: group.key,
      label: group.label,
      kindId: group.kind_id,
      isSystem: isDbTrue(group.is_system),
    })),
  };
}

export function formatCopilotLibrarySnapshotBlock(snapshot: CopilotLibrarySnapshot): string {
  const sections = [
    '[Глобальная библиотека атрибутов]',
    '[Шаблоны]',
    ...formatCopilotLibraryTemplates(snapshot.templates),
    '',
    '[Категории]',
    ...formatCopilotLibraryGroups(snapshot.groups),
  ];

  return sections.join('\n');
}

function formatCopilotLibraryTemplates(
  templates: readonly CopilotLibraryTemplateSnapshotEntry[],
): string[] {
  if (templates.length === 0) {
    return ['Шаблонов пока нет.'];
  }

  return templates.map((template) => {
    const category = template.categoryLabel ?? 'без категории';
    const nsfw = template.isNsfw ? ', 18+' : '';

    return `${template.key} | ${template.label} | ${template.fieldType} | ${category}${nsfw}`;
  });
}

function formatCopilotLibraryGroups(groups: readonly CopilotLibraryGroupSnapshotEntry[]): string[] {
  if (groups.length === 0) {
    return ['Категорий пока нет.'];
  }

  return groups.map(
    (group) => `${group.key} | ${group.label} | ${group.isSystem ? 'системная' : 'пользовательская'}`,
  );
}

function resolveTemplateGroupLabel(
  settingsJson: JsonValue,
  groupLabelByKey: ReadonlyMap<string, string>,
): string | null {
  const settings = decodeJson<unknown>(settingsJson);
  const groupKey = isRecord(settings) && typeof settings.group === 'string' ? settings.group : null;

  return groupKey === null ? null : (groupLabelByKey.get(groupKey) ?? null);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isDbTrue(value: unknown): boolean {
  return value === true || value === 1;
}
