import type { IpcResponse, JsonValue } from '@shared/ipc';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;

export type StorySetup = NonNullable<StoryProject['storySetup']>;
export type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];
export type StoryCodexRelation = IpcResponse<'storyCodex:listRelations'>[number];
export type StoryHubSession = IpcResponse<'sessions:list'>[number];

// Дашборд (счётчики карточки «Мир», чек-лист) по-прежнему считает по всем 6 доменным категориям
// кодекса, включая предметы/канон/линии/сцены — только карта (StoryMapScreen) сузилась до
// character/faction/location (виды, между которыми бывают relations).
export type StoryHubLayerId =
  | 'canon'
  | 'characters'
  | 'groups'
  | 'items'
  | 'locations'
  | 'scenes'
  | 'storylines';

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
  readonly tone: 'canon' | 'character' | 'group' | 'item' | 'location' | 'scene' | 'storyline';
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
  computeStoryFlowCanvasSize,
  createFlowEdgeLabels,
  createInitialStoryFlowNodes,
  createStoryCanvasLayoutFromFlowNodes,
  createStoryLayerFocusViewport,
  createStoryMapGroupLayouts,
  enforceStoryFlowGroupMinSizes,
  isStoryFlowGroupNode,
  isStoryFlowMapNode,
  shouldPersistStoryFlowNodeChanges,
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

// Виды сущностей, между которыми на карте бывают relations (фидбек 2026-07-03: карта — «просто
// карта для сущностей, у которых могут быть связи», без канона/линий/сцен). item — тоже
// «объективный слой» со связями (владение, поиск, происхождение), с вики-экраном как у остальных.
const STORY_MAP_ENTITY_KIND_IDS: ReadonlySet<StoryCodexEntity['kindId']> = new Set([
  'character',
  'faction',
  'item',
  'location',
]);

export function createStoryMapNodes({
  entities,
}: {
  readonly entities: readonly StoryCodexEntity[];
}): readonly StoryMapNode[] {
  const mapEntities = entities.filter((entity) => STORY_MAP_ENTITY_KIND_IDS.has(entity.kindId));
  // Число колонок зоны зависит от итогового количества нод в ней, поэтому сначала считаем размер
  // каждой зоны по всем сущностям, а уже потом раздаём позиции по индексу внутри зоны.
  const layerSizes = new Map<StoryHubLayerId, number>();

  for (const entity of mapEntities) {
    const layerId = getStoryEntityLayerId(entity.kindId);

    layerSizes.set(layerId, (layerSizes.get(layerId) ?? 0) + 1);
  }

  const layerIndexes = new Map<StoryHubLayerId, number>();

  return mapEntities.map((entity) =>
    createEntityStoryMapNode(entity, layerIndexes, layerSizes),
  );
}

function createEntityStoryMapNode(
  entity: StoryCodexEntity,
  layerIndexes: Map<StoryHubLayerId, number>,
  layerSizes: ReadonlyMap<StoryHubLayerId, number>,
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
    position: takeStoryMapNodePosition(layerId, layerIndexes, layerSizes),
    summary: truncateStoryMapText(summary, 120),
    title: entity.label,
    tone: getStoryEntityTone(entity.kindId),
    typeLabel: getStoryEntityTypeLabel(entity.kindId),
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
      tone: getStoryRelationTone(),
    }));
}

function takeStoryMapNodePosition(
  layerId: StoryHubLayerId,
  layerIndexes: Map<StoryHubLayerId, number>,
  layerSizes: ReadonlyMap<StoryHubLayerId, number>,
): StoryMapNode['position'] {
  const index = layerIndexes.get(layerId) ?? 0;
  layerIndexes.set(layerId, index + 1);

  return createStoryMapNodePosition(index, getStoryMapZoneColumnCount(layerSizes.get(layerId) ?? 1));
}

// Раскладка v2: число колонок растёт со скоплением нод в зоне, чтобы зона не тянулась вниз
// бесконечной узкой полосой. Пороги согласованы с getStoryMapZoneSize (та же лестница колонок).
export function getStoryMapZoneColumnCount(nodeCount: number): number {
  if (nodeCount <= 4) {
    return 2;
  }

  if (nodeCount <= 12) {
    return 3;
  }

  return 4;
}

function createStoryMapNodePosition(index: number, columns: number): StoryMapNode['position'] {
  const column = index % columns;
  const row = Math.floor(index / columns);

  return {
    x: 70 + column * 320,
    y: 82 + row * 146,
  };
}

// Экспортируется для дашборда: layerStats карточки «Мир» считает сущности по тем же 6 доменным
// категориям без прогона через StoryMapNode (карта теперь строит ноды только для 4 из них).
export function getStoryEntityLayerId(kindId: StoryCodexEntity['kindId']): StoryHubLayerId {
  if (kindId === 'character') {
    return 'characters';
  }

  if (kindId === 'faction') {
    return 'groups';
  }

  if (kindId === 'location') {
    return 'locations';
  }

  if (kindId === 'item') {
    return 'items';
  }

  if (kindId === 'rule') {
    return 'canon';
  }

  if (kindId === 'quest') {
    return 'storylines';
  }

  // species/magic-system (и будущие виды без своего слоя) — осознанно в каноне: это утверждения
  // об устройстве мира, а не отдельные фишки дашборда.
  return 'canon';
}

function getStoryEntityTone(kindId: StoryCodexEntity['kindId']): StoryMapNode['tone'] {
  if (kindId === 'character') {
    return 'character';
  }

  if (kindId === 'faction') {
    return 'group';
  }

  if (kindId === 'item') {
    return 'item';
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

  return 'canon';
}

function getStoryEntityOpenLabel(kindId: StoryCodexEntity['kindId']): string {
  if (kindId === 'character') {
    return 'Открыть экран персонажа';
  }

  if (kindId === 'faction') {
    return 'Открыть экран группы';
  }

  if (kindId === 'item') {
    return 'Открыть экран предмета';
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

function getStoryRelationTone(): StoryMapEdge['tone'] {
  return 'accent';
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
