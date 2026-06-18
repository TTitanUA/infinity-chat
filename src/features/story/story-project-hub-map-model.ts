import type { IpcResponse, JsonValue } from '@shared/ipc';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;

export type StorySetup = NonNullable<StoryProject['storySetup']>;
export type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];
export type StoryCodexRelation = IpcResponse<'storyCodex:listRelations'>[number];
export type StoryHubSession = IpcResponse<'sessions:list'>[number];
export type StoryHubMemoryItem = IpcResponse<'memory:listProjectMemory'>[number];

export type StoryHubLayerId =
  | 'canon'
  | 'characters'
  | 'groups'
  | 'locations'
  | 'memory'
  | 'scenes'
  | 'storylines';
export type StoryLayerProfileKindId = Extract<
  StoryCodexEntity['kindId'],
  'character' | 'faction' | 'location' | 'quest' | 'rule'
>;

export type StoryMapNode = {
  readonly detail: string;
  readonly id: string;
  readonly layerId: StoryHubLayerId;
  readonly openLabel: string;
  readonly position: {
    readonly x: number;
    readonly y: number;
  };
  readonly summary: string;
  readonly title: string;
  readonly tone:
    | 'canon'
    | 'character'
    | 'draft'
    | 'group'
    | 'location'
    | 'memory'
    | 'scene'
    | 'storyline';
  readonly typeLabel: string;
};

export type StoryMapGroup = {
  readonly id: string;
  readonly layerId: StoryHubLayerId;
  readonly position: {
    readonly x: number;
    readonly y: number;
  };
  readonly size: {
    readonly height: number;
    readonly width: number;
  };
  readonly summary: string;
  readonly title: string;
};

export type StoryMapEdge = {
  readonly from: string;
  readonly id: string;
  readonly label: string;
  readonly to: string;
  readonly tone: 'accent' | 'muted' | 'warning';
};

export {
  applyStoryCanvasLayoutToFlowNodes,
  createFlowEdgeLabels,
  createInitialStoryFlowNodes,
  createStoryCanvasLayoutFromFlowNodes,
  createStoryLayerFocusViewport,
  createStoryMapGroupLayouts,
  enforceStoryFlowGroupMinSizes,
  isStoryFlowGroupNode,
  isStoryFlowMapNode,
  shouldPersistStoryFlowNodeChanges,
  storyFlowCanvasSize,
  updateStoryFlowNodeData,
} from './story-project-hub-flow-layout-model';
export type {
  StoryFlowEdge,
  StoryFlowEdgeLabel,
  StoryFlowGroupData,
  StoryFlowGroupNode,
  StoryFlowLayoutState,
  StoryFlowMapNode,
  StoryFlowNode,
  StoryFlowNodeData,
} from './story-project-hub-flow-layout-model';

export function createStoryMapNodes({
  entities,
  memoryItems = [],
  sessions,
  storySetup,
}: {
  readonly entities: readonly StoryCodexEntity[];
  readonly memoryItems?: readonly StoryHubMemoryItem[];
  readonly sessions: readonly StoryHubSession[];
  readonly storySetup: StorySetup;
}): readonly StoryMapNode[] {
  const layerIndexes = new Map<StoryHubLayerId, number>();
  const draftNode = createDraftStoryMapNode({ layerIndexes, storySetup });
  const entityNodes = entities.map((entity) => createEntityStoryMapNode(entity, layerIndexes));
  const memoryNodes = memoryItems.map((item) => createMemoryStoryMapNode(item, layerIndexes));
  const sceneNodes = sessions
    .filter(isStorySceneSession)
    .map((session) => createSceneStoryMapNode(session, layerIndexes));

  return [
    ...(draftNode ? [draftNode] : []),
    ...entityNodes,
    ...memoryNodes,
    ...sceneNodes,
  ];
}

function createDraftStoryMapNode({
  layerIndexes,
  storySetup,
}: {
  readonly layerIndexes: Map<StoryHubLayerId, number>;
  readonly storySetup: StorySetup;
}): StoryMapNode | null {
  const draftText = normalizeInlineText(storySetup.draftMarkdown);

  if (draftText.length === 0) {
    return null;
  }

  return {
    detail: 'Источник текущей карты. Полное редактирование живет в отдельном экране черновика.',
    id: 'story-draft',
    layerId: 'memory',
    openLabel: 'Открыть источник',
    position: takeStoryMapNodePosition('memory', layerIndexes),
    summary: 'Исходный черновик мира. Полное редактирование в отдельном экране.',
    title: 'Источник',
    tone: 'draft',
    typeLabel: 'источник',
  };
}

// Runtime-память (Ф6.3): промоушены/рефлексии из memory_items в слое «Память». View-only —
// открытие отдельным экраном не предусмотрено (кнопка в инспекторе будет неактивна).
function createMemoryStoryMapNode(
  item: StoryHubMemoryItem,
  layerIndexes: Map<StoryHubLayerId, number>,
): StoryMapNode {
  const content = normalizeInlineText(item.content);
  const pinnedMark = item.pinned ? '📌 закреплено\n' : '';

  return {
    detail: `${pinnedMark}${item.content}`,
    id: `memory-${item.id}`,
    layerId: 'memory',
    openLabel: 'Только просмотр',
    position: takeStoryMapNodePosition('memory', layerIndexes),
    summary: truncateStoryMapText(content || 'Память без содержимого.', 120),
    title: truncateStoryMapText(content || 'Память', 60),
    tone: 'memory',
    typeLabel: getStoryMemoryTypeLabel(item.type),
  };
}

const STORY_MEMORY_NODE_PREFIX = 'memory-';

// Map a memory map-node id (`memory-<id>`) back to its memory_item id, or null for non-memory nodes.
// Used by the hub inspector to look up the raw item for edit/pin/delete (Ф6.3 follow-up).
export function parseStoryHubMemoryNodeId(nodeId: string): string | null {
  return nodeId.startsWith(STORY_MEMORY_NODE_PREFIX)
    ? nodeId.slice(STORY_MEMORY_NODE_PREFIX.length)
    : null;
}

function getStoryMemoryTypeLabel(type: StoryHubMemoryItem['type']): string {
  switch (type) {
    case 'fact':
      return 'факт';
    case 'preference':
      return 'предпочтение';
    case 'rule':
      return 'правило';
    case 'project-state':
      return 'состояние проекта';
    case 'session-state':
      return 'состояние сессии';
    default:
      return 'заметка';
  }
}

function createEntityStoryMapNode(
  entity: StoryCodexEntity,
  layerIndexes: Map<StoryHubLayerId, number>,
): StoryMapNode {
  const layerId = getStoryEntityLayerId(entity.kindId);
  const attributes = toRecord(entity.attributes);
  const summary =
    normalizeInlineText(entity.summary) ||
    getFirstRecordText(attributes, [
      'description',
      'fact',
      'publicDescription',
      'dramatic_question',
      'engine',
      'role',
      'conflict',
      'stakes',
      'beats',
      'progression',
      'members_summary',
      'dynamics',
      'notes',
    ]) ||
    'Сводка пока не заполнена.';
  const detail =
    getFirstRecordText(attributes, [
      'description',
      'fact',
      'extras',
      'implications',
      'members_summary',
      'dynamics',
      'rules',
      'conflicts',
      'dramatic_question',
      'engine',
      'stakes',
      'beats',
      'progression',
      'entry_point',
      'resolution_options',
      'relations_summary',
      'notes',
      'role',
    ]) || summary;

  return {
    detail,
    id: entity.id,
    layerId,
    openLabel: getStoryEntityOpenLabel(entity.kindId),
    position: takeStoryMapNodePosition(layerId, layerIndexes),
    summary: truncateStoryMapText(summary, 120),
    title: entity.label,
    tone: getStoryEntityTone(entity.kindId),
    typeLabel: getStoryEntityTypeLabel(entity.kindId),
  };
}

function createSceneStoryMapNode(
  session: StoryHubSession,
  layerIndexes: Map<StoryHubLayerId, number>,
): StoryMapNode {
  const storySettings = toRecord(toRecord(session.settings).story);
  const sceneSetup = toRecord(storySettings.sceneSetup);
  const openingSituation = getRecordString(sceneSetup, 'openingSituation');
  const location = getRecordString(sceneSetup, 'location');
  const phase = getRecordString(storySettings, 'phase') || 'draft';
  const summary =
    normalizeInlineText(openingSituation) ||
    (phase === 'draft' ? 'Подготовка сцены еще не заполнена.' : 'Сцена готова к игре.');
  const details = [
    location ? `Место: ${location}.` : '',
    openingSituation || 'Стартовая ситуация пока не задана.',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    detail: details,
    id: session.id,
    layerId: 'scenes',
    openLabel: 'Открыть сцену',
    position: takeStoryMapNodePosition('scenes', layerIndexes),
    summary: truncateStoryMapText(summary, 120),
    title: session.title,
    tone: 'scene',
    typeLabel: 'сцена',
  };
}

export function createStoryMapEdges({
  nodes,
  relations,
}: {
  readonly nodes: readonly StoryMapNode[];
  readonly relations: readonly StoryCodexRelation[];
}): readonly StoryMapEdge[] {
  const nodeIds = new Set(nodes.map((node) => node.id));

  return relations
    .filter(
      (relation) =>
        relation.status === 'active' &&
        nodeIds.has(relation.sourceEntityId) &&
        nodeIds.has(relation.targetEntityId),
    )
    .map((relation) => ({
      from: relation.sourceEntityId,
      id: relation.id,
      label: relation.relationType,
      to: relation.targetEntityId,
      tone: getStoryRelationTone(relation),
    }));
}

function takeStoryMapNodePosition(
  layerId: StoryHubLayerId,
  layerIndexes: Map<StoryHubLayerId, number>,
): StoryMapNode['position'] {
  const index = layerIndexes.get(layerId) ?? 0;
  layerIndexes.set(layerId, index + 1);

  return createStoryMapNodePosition(layerId, index);
}

function createStoryMapNodePosition(
  layerId: StoryHubLayerId,
  index: number,
): StoryMapNode['position'] {
  const columns = layerId === 'memory' ? 3 : 2;
  const column = index % columns;
  const row = Math.floor(index / columns);
  const columnGap = layerId === 'memory' ? 380 : 320;
  const rowGap = layerId === 'memory' ? 126 : 146;

  return {
    x: 70 + column * columnGap,
    y: 82 + row * rowGap,
  };
}

function getStoryEntityLayerId(kindId: StoryCodexEntity['kindId']): StoryHubLayerId {
  if (kindId === 'character') {
    return 'characters';
  }

  if (kindId === 'faction') {
    return 'groups';
  }

  if (kindId === 'location') {
    return 'locations';
  }

  if (kindId === 'rule') {
    return 'canon';
  }

  if (kindId === 'quest') {
    return 'storylines';
  }

  return 'memory';
}

export function getStoryLayerProfileKindId(
  layerId: StoryHubLayerId,
): StoryLayerProfileKindId | null {
  if (layerId === 'characters') {
    return 'character';
  }

  if (layerId === 'groups') {
    return 'faction';
  }

  if (layerId === 'locations') {
    return 'location';
  }

  if (layerId === 'canon') {
    return 'rule';
  }

  if (layerId === 'storylines') {
    return 'quest';
  }

  return null;
}

export function getStoryLayerProfileFieldsLabel(layerId: StoryHubLayerId): string {
  switch (layerId) {
    case 'characters':
      return 'Настроить поля персонажей';
    case 'groups':
      return 'Настроить поля групп';
    case 'locations':
      return 'Настроить поля локаций';
    case 'canon':
      return 'Настроить поля канона';
    case 'storylines':
      return 'Настроить поля линий истории';
    default:
      return 'Настроить поля слоя';
  }
}

export function getStoryLayerCreateEntityLabel(layerId: StoryHubLayerId): string {
  switch (layerId) {
    case 'characters':
      return 'Создать персонажа';
    case 'groups':
      return 'Создать группу';
    case 'locations':
      return 'Создать локацию';
    case 'canon':
      return 'Создать факт канона';
    case 'storylines':
      return 'Создать линию истории';
    case 'scenes':
      return 'Создать сцену';
    default:
      return 'Создать сущность';
  }
}

export function createDefaultStorySceneTitle(sessions: readonly StoryHubSession[]): string {
  const sceneCount = sessions.filter(isStorySceneSession).length;

  return `Сцена ${sceneCount + 1}`;
}

function isStorySceneSession(session: StoryHubSession): boolean {
  const settings = toRecord(session.settings);
  const storySettings = toRecord(settings.story);

  return getRecordString(storySettings, 'sessionKind') === 'scene';
}

export function createDefaultStoryEntityLabel(
  kindId: StoryLayerProfileKindId,
  entities: readonly StoryCodexEntity[],
): string {
  if (kindId === 'faction') {
    const existingLabels = new Set(
      entities
        .filter((entity) => entity.kindId === kindId)
        .map((entity) => normalizeComparableText(entity.label)),
    );
    let nextIndex = 1;

    while (existingLabels.has(normalizeComparableText(`Группа ${nextIndex}`))) {
      nextIndex += 1;
    }

    return `Группа ${nextIndex}`;
  }

  const baseLabel =
    kindId === 'character'
      ? 'Новый персонаж'
      : kindId === 'rule'
        ? 'Новый факт'
        : kindId === 'quest'
          ? 'Новая линия'
          : 'Новая локация';
  const existingLabels = new Set(
    entities
      .filter((entity) => entity.kindId === kindId)
      .map((entity) => normalizeComparableText(entity.label)),
  );

  if (!existingLabels.has(normalizeComparableText(baseLabel))) {
    return baseLabel;
  }

  let nextIndex = 2;

  while (existingLabels.has(normalizeComparableText(`${baseLabel} ${nextIndex}`))) {
    nextIndex += 1;
  }

  return `${baseLabel} ${nextIndex}`;
}

function getStoryEntityTone(kindId: StoryCodexEntity['kindId']): StoryMapNode['tone'] {
  if (kindId === 'character') {
    return 'character';
  }

  if (kindId === 'faction') {
    return 'group';
  }

  if (kindId === 'location') {
    return 'location';
  }

  if (kindId === 'rule') {
    return 'canon';
  }

  if (kindId === 'quest') {
    return 'storyline';
  }

  return 'memory';
}

function getStoryEntityOpenLabel(kindId: StoryCodexEntity['kindId']): string {
  if (kindId === 'character') {
    return 'Открыть экран персонажа';
  }

  if (kindId === 'faction') {
    return 'Открыть экран группы';
  }

  if (kindId === 'location') {
    return 'Открыть экран локации';
  }

  if (kindId === 'rule') {
    return 'Открыть экран факта канона';
  }

  if (kindId === 'quest') {
    return 'Открыть экран линии истории';
  }

  return 'Открыть экран сущности';
}

function getStoryEntityTypeLabel(kindId: StoryCodexEntity['kindId']): string {
  switch (kindId) {
    case 'character':
      return 'персонаж';
    case 'faction':
      return 'группа';
    case 'item':
      return 'предмет';
    case 'location':
      return 'локация';
    case 'magic-system':
      return 'магия';
    case 'quest':
      return 'линия';
    case 'rule':
      return 'канон';
    case 'species':
      return 'вид';
    default:
      return 'сущность';
  }
}

function getStoryRelationTone(relation: StoryCodexRelation): StoryMapEdge['tone'] {
  if (relation.strength < 0) {
    return 'warning';
  }

  return relation.strength === 0 ? 'muted' : 'accent';
}

export function createStoryMapSignature(nodes: readonly StoryMapNode[]): string {
  return nodes.map((node) => `${node.id}:${node.layerId}:${node.title}:${node.summary}`).join('|');
}

function getFirstRecordText(record: Record<string, JsonValue>, keys: readonly string[]): string {
  return keys.map((key) => normalizeInlineText(getRecordString(record, key))).find(Boolean) ?? '';
}

export function truncateStoryMapText(value: string, maxLength: number): string {
  return value.length > maxLength ? `${value.slice(0, maxLength - 1).trimEnd()}…` : value;
}

export function normalizeInlineText(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export function normalizeComparableText(value: string): string {
  return normalizeInlineText(value).toLocaleLowerCase('ru-RU');
}

export function getRecordString(record: Record<string, JsonValue>, key: string): string {
  const value = record[key];

  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (Array.isArray(value)) {
    return value
      .map((item) =>
        typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean'
          ? String(item)
          : '',
      )
      .filter(Boolean)
      .join('; ');
  }

  return '';
}

export function toRecord(value: JsonValue | undefined): Record<string, JsonValue> {
  if (!isJsonRecord(value)) {
    return {};
  }

  return { ...value };
}

function isJsonRecord(value: JsonValue | undefined): value is Record<string, JsonValue> {
  return (
    value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value)
  );
}

export function countStoryNodesByLayer(
  layerId: StoryHubLayerId,
  mapNodes: readonly StoryMapNode[],
): number {
  return mapNodes.filter((node) => node.layerId === layerId).length;
}
