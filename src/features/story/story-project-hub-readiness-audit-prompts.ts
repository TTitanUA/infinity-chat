import type { IpcResponse } from '@shared/ipc';
import { formatStoryEntityRef, readStoryEntityNameAttribute } from '@shared/story-entity-refs';
import {
  getRecordString,
  normalizeInlineText,
  toRecord,
  type StoryCodexEntity,
  type StoryCodexRelation,
  type StorySetup,
} from './story-project-hub-map-model';

type StoryProject = Pick<NonNullable<IpcResponse<'projects:get'>>, 'title'>;

export function createStoryReadinessAuditSystemPrompt({
  project,
}: {
  readonly project: StoryProject;
}): string {
  return [
    'Ты аудитор готовности интерактивной истории к переходу от подготовки к первым сценам.',
    'Твоя задача - найти сильные стороны, критичные пробелы и ближайшие действия перед созданием сцен.',
    'Работай строго по текущему снимку проекта. Не используй память прошлых запусков и не делай вид, что знаешь данные вне запроса.',
    'Учитывай жанровую динамику: это не фиксированный жанр, а интерактивная рамка переходов между базовым режимом и скрытым жанровым слоем.',
    'Не считай скрытый жанровый слой противоречием сам по себе. Пробелом является отсутствие понятных триггеров эскалации, деэскалации, верхней границы или правила рассказчика.',
    'Если скрытый слой может стать хоррором, не требуй объявлять всю историю хоррором: оцени, достаточно ли описаны условия, при которых тон имеет право темнеть.',
    '',
    'Ответь коротко, но предметно:',
    '- Готовность к сценам: низкая / средняя / высокая.',
    '- Сильные стороны.',
    '- Пробелы.',
    '- Что сделать перед первой сценой.',
    '- Что можно отложить.',
    '',
    `Проект: ${project.title}`,
  ].join('\n');
}

export function createStoryReadinessAuditUserPrompt({
  entities,
  project,
  relations,
  storySetup,
}: {
  readonly entities: readonly StoryCodexEntity[];
  readonly project: StoryProject;
  readonly relations: readonly StoryCodexRelation[];
  readonly storySetup: StorySetup;
}): string {
  return [
    `Проект: ${project.title}`,
    '',
    'Проверь, готова ли эта интерактивная история к созданию первых сцен.',
    '',
    'Черновик:',
    storySetup.draftMarkdown.trim() || 'Черновик пуст.',
    '',
    'Параметры истории:',
    formatStoryParametersForAudit(storySetup),
    '',
    'Персонажи:',
    formatStoryEntitiesForAudit(entities, 'character'),
    '',
    'Группы:',
    formatStoryEntitiesForAudit(entities, 'faction'),
    '',
    'Локации:',
    formatStoryEntitiesForAudit(entities, 'location'),
    '',
    'Канон:',
    formatStoryEntitiesForAudit(entities, 'rule'),
    '',
    'Линии истории:',
    formatStoryEntitiesForAudit(entities, 'quest'),
    '',
    'Связи:',
    formatStoryRelationsForAudit(entities, relations),
  ].join('\n');
}

function formatStoryParametersForAudit(storySetup: StorySetup): string {
  const parameters = storySetup.parameters;

  if (parameters === undefined || parameters === null) {
    return 'Параметры еще не заполнены.';
  }

  const parameterRecord = toRecord(parameters);
  const genreDynamics = toRecord(parameterRecord.genreDynamics);

  return [
    `Жанры: ${getRecordString(parameterRecord, 'genres') || 'не заданы'}`,
    `Тон: ${getRecordString(parameterRecord, 'toneTags') || 'не задан'}`,
    `Темп: ${getRecordString(parameterRecord, 'pace') || 'не задан'}`,
    `Камера: ${getRecordString(parameterRecord, 'perspective') || 'не задана'}`,
    `Плотность прозы: ${getRecordString(parameterRecord, 'detailLevel') || 'не задана'}`,
    `Свобода игрока: ${getRecordString(parameterRecord, 'agencyMode') || 'не задана'}`,
    `Возрастная рамка: ${getRecordString(parameterRecord, 'rating') || 'не задана'}`,
    '',
    'Жанровая динамика:',
    `- Базовый режим: ${getRecordString(genreDynamics, 'baseline') || 'не задан'}`,
    `- Скрытый жанровый слой: ${getRecordString(genreDynamics, 'latentLayer') || 'не задан'}`,
    `- Пороги эскалации: ${getRecordString(genreDynamics, 'escalationTriggers') || 'не заданы'}`,
    `- Пути деэскалации: ${getRecordString(genreDynamics, 'deescalationTriggers') || 'не заданы'}`,
    `- Верхняя граница: ${getRecordString(genreDynamics, 'upperBound') || 'не задана'}`,
    `- Правило рассказчика: ${getRecordString(genreDynamics, 'narratorRule') || 'не задано'}`,
    '',
    `Заметки: ${getRecordString(parameterRecord, 'notes') || 'нет'}`,
  ].join('\n');
}

function formatStoryEntitiesForAudit(
  entities: readonly StoryCodexEntity[],
  kindId: StoryCodexEntity['kindId'],
): string {
  const lines = entities
    .filter((entity) => entity.status === 'active' && entity.kindId === kindId)
    .map((entity) => {
      const attributes = toRecord(entity.attributes);
      const name = getRecordString(attributes, 'name');
      const details = [
        name && name !== entity.label ? `name=${name}` : '',
        normalizeInlineText(entity.summary),
      ]
        .filter(Boolean)
        .join(' | ');

      return `- ${formatStoryCodexEntityRef(entity)}${details.length > 0 ? `: ${details}` : ''}`;
    });

  return lines.length > 0 ? lines.join('\n') : '- нет';
}

function formatStoryRelationsForAudit(
  entities: readonly StoryCodexEntity[],
  relations: readonly StoryCodexRelation[],
): string {
  const entityLabelById = new Map(
    entities.map((entity) => [entity.id, formatStoryCodexEntityRef(entity)] as const),
  );
  const lines = relations
    .filter((relation) => relation.status === 'active')
    .flatMap((relation) => {
      const source = entityLabelById.get(relation.sourceEntityId);
      const target = entityLabelById.get(relation.targetEntityId);

      return source !== undefined && target !== undefined
        ? [`- ${source} -> ${target}: ${relation.relationType}`]
        : [];
    });

  return lines.length > 0 ? lines.join('\n') : '- нет';
}

function formatStoryCodexEntityRef(entity: StoryCodexEntity): string {
  const name = readStoryEntityNameAttribute(entity.attributes);

  return formatStoryEntityRef({
    id: entity.id,
    kindId: entity.kindId,
    label: entity.label,
    ...(name === undefined ? {} : { name }),
    refSlug: entity.refSlug,
  });
}
