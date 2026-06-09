import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import { storyHubLayers } from '@features/story/story-project-hub-content';
import {
  createEmptyStoryProjectHubSetup,
  createStoryProjectHubDerivedState,
} from '@features/story/story-project-hub-derived-state';
import type { StoryMapLoadState } from '@features/story/story-project-hub-map-state';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type StorySetup = NonNullable<StoryProject['storySetup']>;
type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];
type StoryCodexRelation = IpcResponse<'storyCodex:listRelations'>[number];
type StoryHubSession = IpcResponse<'sessions:list'>[number];

const storySetup = (overrides: Partial<StorySetup> = {}): StorySetup => ({
  canvasLayout: {
    groups: [],
    nodes: [{ id: 'character-nika', position: { x: 12, y: 24 } }],
    version: 1,
  },
  draftMarkdown: '# Завязка\nНика приезжает в дом у маяка.',
  setupPhase: 'drafting',
  templateId: 'slice-of-life',
  ...overrides,
});

const storyEntity = (overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity => ({
  attributes: {},
  createdAt: '2026-06-09T10:00:00.000Z',
  id: 'character-nika',
  kindId: 'character',
  label: 'Ника',
  projectId: 'project-1',
  refSlug: 'CH_NIKA_1',
  status: 'active',
  summary: 'Ищет тайный ход в старом доме.',
  updatedAt: '2026-06-09T10:00:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const storyRelation = (overrides: Partial<StoryCodexRelation> = {}): StoryCodexRelation => ({
  attributes: {},
  createdAt: '2026-06-09T10:05:00.000Z',
  id: 'relation-1',
  projectId: 'project-1',
  relationType: 'живет рядом',
  sourceEntityId: 'character-nika',
  status: 'active',
  strength: 30,
  targetEntityId: 'location-house',
  updatedAt: '2026-06-09T10:05:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const storySession = (overrides: Partial<StoryHubSession> = {}): StoryHubSession => ({
  archivedAt: null,
  createdAt: '2026-06-09T10:10:00.000Z',
  id: 'scene-1',
  projectId: 'project-1',
  settings: {
    story: {
      phase: 'draft',
      sceneSetup: {
        location: 'Дом у маяка',
        openingSituation: 'Ника слышит стук за стеной.',
      },
      sessionKind: 'scene',
    },
  },
  summary: null,
  title: 'Сцена 1',
  updatedAt: '2026-06-09T10:10:00.000Z',
  ...overrides,
});

const mapLoadState = (overrides: Partial<StoryMapLoadState> = {}): StoryMapLoadState => ({
  entities: [
    storyEntity(),
    storyEntity({
      id: 'location-house',
      kindId: 'location',
      label: 'Дом у маяка',
      refSlug: 'LOC_HOUSE_1',
      summary: 'Старый дом, где начинается история.',
    }),
  ],
  relations: [storyRelation(), storyRelation({ id: 'relation-archived', status: 'archived' })],
  sessions: [storySession()],
  status: 'loaded',
  ...overrides,
});

describe('story-project-hub-derived-state', () => {
  it('derives map, layer, selection and relation-delete data from hub inputs', () => {
    const derived = createStoryProjectHubDerivedState({
      activeLayerId: 'characters',
      fallbackLayer: storyHubLayers[0]!,
      layerDefinitions: storyHubLayers,
      mapLoadState: mapLoadState(),
      projectStorySetup: storySetup(),
      relationDeleteTargetId: 'relation-1',
      selectedNodeId: 'character-nika',
    });

    expect(derived.templatePending).toBe(false);
    expect(derived.storyMapNodes.map((node) => [node.id, node.layerId])).toEqual([
      ['story-draft', 'memory'],
      ['character-nika', 'characters'],
      ['location-house', 'locations'],
      ['scene-1', 'scenes'],
    ]);
    expect(derived.storyMapEdges).toEqual([
      {
        from: 'character-nika',
        id: 'relation-1',
        label: 'живет рядом',
        to: 'location-house',
        tone: 'accent',
      },
    ]);
    expect(derived.activeLayer.id).toBe('characters');
    expect(derived.layerStats.find(({ layer }) => layer.id === 'characters')?.count).toBe(1);
    expect(derived.activeRelations.map((relation) => relation.id)).toEqual(['relation-1']);
    expect(derived.selectedNode?.id).toBe('character-nika');
    expect(derived.relationDeleteTarget).toEqual({
      details: 'Ника (CH_NIKA_1) -> Дом у маяка (LOC_HOUSE_1)',
      id: 'relation-1',
      title: 'живет рядом',
    });
    expect(derived.storyMapSignature).toContain('character-nika:characters:Ника');
    expect(derived.storyCanvasLayout).toEqual(storySetup().canvasLayout);
    expect(derived.initialLayoutNodes.some((node) => node.id === 'character-nika')).toBe(true);
  });

  it('falls back to template-pending setup and caller-provided layer fallback', () => {
    const fallbackLayer = storyHubLayers[0]!;
    const derived = createStoryProjectHubDerivedState({
      activeLayerId: 'locations',
      fallbackLayer,
      layerDefinitions: [fallbackLayer],
      mapLoadState: mapLoadState({ entities: [], relations: [], sessions: [] }),
      projectStorySetup: null,
      relationDeleteTargetId: 'missing-relation',
      selectedNodeId: 'missing-node',
    });

    expect(derived.storySetup).toEqual(createEmptyStoryProjectHubSetup());
    expect(derived.templatePending).toBe(true);
    expect(derived.storyMapNodes).toEqual([]);
    expect(derived.activeLayer).toBe(fallbackLayer);
    expect(derived.layerStats).toEqual([{ count: 0, layer: fallbackLayer }]);
    expect(derived.activeRelations).toEqual([]);
    expect(derived.selectedNode).toBeNull();
    expect(derived.relationDeleteTarget).toBeNull();
  });
});
