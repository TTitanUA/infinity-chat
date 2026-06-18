import { describe, expect, it } from 'vitest';
import type { NodeChange } from '@xyflow/react';
import type { IpcResponse } from '@shared/ipc';
import {
  createDefaultStoryEntityLabel,
  createDefaultStorySceneTitle,
  createInitialStoryFlowNodes,
  createStoryCanvasLayoutFromFlowNodes,
  createStoryLayerFocusViewport,
  createStoryMapEdges,
  createStoryMapNodes,
  shouldPersistStoryFlowNodeChanges,
  updateStoryFlowNodeData,
} from '@features/story/story-project-hub-map-model';

type StorySetup = NonNullable<IpcResponse<'projects:get'>>['storySetup'];
type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];
type StoryCodexRelation = IpcResponse<'storyCodex:listRelations'>[number];
type StoryHubSession = IpcResponse<'sessions:list'>[number];

const storySetup = (overrides: Partial<NonNullable<StorySetup>> = {}): NonNullable<StorySetup> => ({
  draftMarkdown: '# Завязка\nНика приезжает в дом у маяка.',
  setupPhase: 'drafting',
  templateId: 'slice-of-life',
  ...overrides,
});

const storyEntity = (overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity => ({
  attributes: {},
  createdAt: '2026-05-18T07:50:00.000Z',
  id: 'character-nika',
  kindId: 'character',
  label: 'Ника',
  projectId: 'project-1',
  refSlug: 'CH_NIKA_1',
  status: 'active',
  summary: '13 лет, ищет тайный ход в старом доме.',
  updatedAt: '2026-05-18T07:50:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const storyRelation = (overrides: Partial<StoryCodexRelation> = {}): StoryCodexRelation => ({
  attributes: {},
  createdAt: '2026-05-18T07:52:00.000Z',
  id: 'relation-1',
  projectId: 'project-1',
  relationType: 'живет рядом',
  sourceEntityId: 'character-nika',
  status: 'active',
  strength: 30,
  targetEntityId: 'location-lighthouse-house',
  updatedAt: '2026-05-18T07:52:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const storySession = (overrides: Partial<StoryHubSession> = {}): StoryHubSession => ({
  archivedAt: null,
  createdAt: '2026-05-18T08:00:00.000Z',
  id: 'session-1',
  projectId: 'project-1',
  settings: {
    story: {
      sessionKind: 'scene',
      phase: 'draft',
      sceneSetup: {
        location: 'Дом у маяка',
        openingSituation: 'Ника впервые слышит стук за стеной.',
      },
    },
  },
  summary: null,
  title: 'Сцена 1',
  updatedAt: '2026-05-18T08:00:00.000Z',
  ...overrides,
});

describe('story-project-hub-map-model', () => {
  it('creates story map nodes and active relation edges from real Story data', () => {
    const nodes = createStoryMapNodes({
      entities: [
        storyEntity(),
        storyEntity({
          id: 'location-lighthouse-house',
          kindId: 'location',
          label: 'Дом у маяка',
          summary: 'Ключевая локация летних каникул.',
        }),
      ],
      sessions: [storySession()],
      storySetup: storySetup(),
    });
    const edges = createStoryMapEdges({
      nodes,
      relations: [
        storyRelation(),
        storyRelation({
          id: 'archived-relation',
          status: 'archived',
        }),
      ],
    });

    expect(nodes.map((node) => [node.id, node.layerId, node.tone])).toEqual([
      ['story-draft', 'memory', 'draft'],
      ['character-nika', 'characters', 'character'],
      ['location-lighthouse-house', 'locations', 'location'],
      ['session-1', 'scenes', 'scene'],
    ]);
    expect(edges).toEqual([
      {
        from: 'character-nika',
        id: 'relation-1',
        label: 'живет рядом',
        to: 'location-lighthouse-house',
        tone: 'accent',
      },
    ]);
  });

  it('adds runtime memory_items as view-only nodes in the memory layer', () => {
    const nodes = createStoryMapNodes({
      entities: [],
      memoryItems: [
        {
          id: 'mem-1',
          scopeType: 'project',
          projectId: 'project-1',
          sessionId: null,
          type: 'rule',
          status: 'active',
          priority: 1,
          content: 'Ника боится высоты после случая на маяке.',
          sourceType: 'summary',
          sourceMessageId: null,
          sourceFileId: null,
          pinned: true,
          confidence: 0.8,
          metadata: {},
          createdAt: '2026-06-18T10:00:00.000Z',
          updatedAt: '2026-06-18T10:00:00.000Z',
        },
      ],
      sessions: [],
      storySetup: storySetup(),
    });
    const memoryNode = nodes.find((node) => node.id === 'memory-mem-1');

    expect(memoryNode).toMatchObject({
      layerId: 'memory',
      tone: 'memory',
      typeLabel: 'правило',
      openLabel: 'Только просмотр',
    });
    expect(memoryNode?.detail).toContain('📌 закреплено');
    expect(memoryNode?.summary).toContain('Ника боится высоты');
  });

  it('applies saved canvas layout, updates active data, and serializes rounded layout', () => {
    const nodes = createStoryMapNodes({
      entities: [storyEntity()],
      sessions: [],
      storySetup: storySetup(),
    });
    const flowNodes = createInitialStoryFlowNodes(nodes, {
      version: 1,
      groups: [
        {
          id: 'characters-zone',
          position: { x: 420.123, y: 640.456 },
          size: { height: 620.987, width: 860.654 },
        },
      ],
      nodes: [
        {
          id: 'character-nika',
          position: { x: 180.111, y: 140.222 },
        },
      ],
    });
    const updatedNodes = updateStoryFlowNodeData({
      activeLayerId: 'characters',
      handleNodeSelect: () => undefined,
      nodes: flowNodes,
      selectedNodeId: 'character-nika',
    });
    const characterGroup = updatedNodes.find((node) => node.id === 'characters-zone');
    const characterNode = updatedNodes.find((node) => node.id === 'character-nika');
    const serialized = createStoryCanvasLayoutFromFlowNodes(updatedNodes);

    expect(characterGroup?.data).toMatchObject({
      isActiveLayer: true,
      position: { x: 420.123, y: 640.456 },
      size: { height: 620.987, width: 860.654 },
    });
    expect(characterNode?.data).toMatchObject({
      isActiveLayer: true,
      isSelected: true,
      position: { x: 180.111, y: 140.222 },
    });
    expect(serialized.groups.find((group) => group.id === 'characters-zone')).toMatchObject({
      position: { x: 420.12, y: 640.46 },
      size: { height: 620.99, width: 860.65 },
    });
    expect(serialized.nodes.find((node) => node.id === 'character-nika')).toEqual({
      id: 'character-nika',
      position: { x: 180.11, y: 140.22 },
    });
  });

  it('derives layer focus viewport and persistence signals', () => {
    const nodes = createInitialStoryFlowNodes(
      createStoryMapNodes({
        entities: [storyEntity()],
        sessions: [],
        storySetup: storySetup(),
      }),
    );
    const groupNode = nodes.find((node) => node.id === 'characters-zone');

    expect(groupNode?.type).toBe('storyGroup');
    expect(
      createStoryLayerFocusViewport({
        groupNode: groupNode as Extract<(typeof nodes)[number], { type: 'storyGroup' }>,
        viewportSize: { height: 820, width: 1280 },
      }),
    ).toMatchObject({ zoom: expect.any(Number) });
    expect(
      shouldPersistStoryFlowNodeChanges([
        { id: 'character-nika', position: { x: 1, y: 2 }, type: 'position' },
      ] as NodeChange[]),
    ).toBe(true);
    expect(
      shouldPersistStoryFlowNodeChanges([{ id: 'character-nika', selected: true, type: 'select' }]),
    ).toBe(false);
  });

  it('creates stable default labels for scenes and new entities', () => {
    expect(createDefaultStorySceneTitle([storySession()])).toBe('Сцена 2');
    expect(
      createDefaultStoryEntityLabel('faction', [
        storyEntity({ id: 'group-1', kindId: 'faction', label: 'Группа 1' }),
        storyEntity({ id: 'group-2', kindId: 'faction', label: 'Группа 2' }),
      ]),
    ).toBe('Группа 3');
    expect(
      createDefaultStoryEntityLabel('character', [
        storyEntity({ id: 'character-new', label: 'Новый персонаж' }),
      ]),
    ).toBe('Новый персонаж 2');
  });
});
