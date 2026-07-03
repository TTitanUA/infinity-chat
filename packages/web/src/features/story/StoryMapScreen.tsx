import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import {
  Background,
  Controls,
  ReactFlow,
  ViewportPortal,
  type ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/base.css';
import { ArrowLeft } from 'lucide-react';
import { EmptyState, IconButton } from '@shared/ui';
import type { IpcResponse } from '@shared/ipc';
import { createStoryProjectHubNodesChangeHandler } from './story-project-hub-canvas-interactions';
import {
  computeStoryFlowCanvasSize,
  createFlowEdgeLabels,
  createInitialStoryFlowNodes,
  createStoryCanvasLayoutFromFlowNodes,
  createStoryMapEdges,
  createStoryMapGroupLayouts,
  createStoryMapNodes,
  createStoryMapSignature,
  updateStoryFlowNodeData,
  type StoryCodexEntity,
  type StoryFlowEdge,
  type StoryFlowLayoutState,
  type StoryFlowNode,
} from './story-project-hub-map-model';
import {
  getStoryHubFlowEdgeClassName,
  storyFlowEdgeTypes,
  storyFlowNodeTypes,
} from './story-project-hub-flow-renderers';
import styles from './StoryMapScreen.module.css';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type StoryMapLoadState =
  | { readonly status: 'loading' }
  | {
      readonly status: 'loaded';
      readonly entities: readonly StoryCodexEntity[];
      readonly relations: readonly IpcResponse<'storyCodex:listRelations'>[number][];
      readonly storySetup: StoryProject['storySetup'];
    }
  | { readonly status: 'error' };

type StoryMapScreenProps = {
  readonly onBackToProject: () => void;
  readonly onOpenEntity: (entityId: string, kindId: string) => void;
  readonly onOpenRelation: (relationId: string) => void;
  readonly projectId: string;
};

/**
 * «Просто карта» (фидбек 2026-07-03): чистый граф сущностей character/faction/location и связей
 * между ними, без слоёв/тулбаров/сайдбаров/диалогов извлечения — те жили в StoryProjectHubCanvas
 * (снесён), а создание/извлечение сущностей теперь идёт через соавтора или StoryCodexDrawer (кнопка
 * «+ Создать» в TOC вики, Ф0-снос классики). Единственный элемент управления поверх полотна —
 * кнопка «Назад к пульту».
 */
export function StoryMapScreen({
  onBackToProject,
  onOpenEntity,
  onOpenRelation,
  projectId,
}: StoryMapScreenProps): JSX.Element {
  const [loadState, setLoadState] = useState<StoryMapLoadState>({ status: 'loading' });
  const flowInstanceRef = useRef<ReactFlowInstance<StoryFlowNode, StoryFlowEdge> | null>(null);
  const layoutSaveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadStoryMap(): Promise<void> {
      setLoadState({ status: 'loading' });

      try {
        const [project, entities, relations] = await Promise.all([
          window.infinity.projects.get({ id: projectId }),
          window.infinity.storyCodex.listEntities({ projectId }),
          window.infinity.storyCodex.listRelations({ projectId }),
        ]);

        if (cancelled) {
          return;
        }

        if (!project) {
          setLoadState({ status: 'error' });
          return;
        }

        setLoadState({ entities, relations, status: 'loaded', storySetup: project.storySetup });
      } catch {
        if (!cancelled) {
          setLoadState({ status: 'error' });
        }
      }
    }

    void loadStoryMap();

    return () => {
      cancelled = true;
    };
  }, [projectId]);
  useEffect(
    () => () => {
      if (layoutSaveTimeoutRef.current !== null) {
        clearTimeout(layoutSaveTimeoutRef.current);
      }
    },
    [],
  );

  const entities = useMemo(
    () => (loadState.status === 'loaded' ? loadState.entities : []),
    [loadState],
  );
  const relations = useMemo(
    () => (loadState.status === 'loaded' ? loadState.relations : []),
    [loadState],
  );
  const canvasLayout =
    loadState.status === 'loaded' ? loadState.storySetup?.canvasLayout : undefined;
  const storyMapNodes = useMemo(() => createStoryMapNodes({ entities }), [entities]);
  const storyMapEdges = useMemo(
    () => createStoryMapEdges({ nodes: storyMapNodes, relations }),
    [relations, storyMapNodes],
  );
  const storyMapSignature = useMemo(() => createStoryMapSignature(storyMapNodes), [storyMapNodes]);
  const initialLayoutNodes = useMemo(
    () => createInitialStoryFlowNodes(storyMapNodes, canvasLayout),
    [canvasLayout, storyMapNodes],
  );
  const [layoutState, setLayoutState] = useState<StoryFlowLayoutState>(() => ({
    nodes: initialLayoutNodes,
    signature: storyMapSignature,
  }));
  const layoutNodes =
    layoutState.signature === storyMapSignature ? layoutState.nodes : initialLayoutNodes;
  const entityKindById = useMemo(
    () => new Map(entities.map((entity) => [entity.id, entity.kindId])),
    [entities],
  );
  const handleNodeSelect = useCallback(
    (nodeId: string): void => {
      const kindId = entityKindById.get(nodeId);

      if (kindId === undefined) {
        return;
      }

      onOpenEntity(nodeId, kindId);
    },
    [entityKindById, onOpenEntity],
  );
  const scheduleLayoutSave = useCallback(
    (nodes: readonly StoryFlowNode[]): void => {
      if (layoutSaveTimeoutRef.current !== null) {
        clearTimeout(layoutSaveTimeoutRef.current);
      }

      const nextCanvasLayout = createStoryCanvasLayoutFromFlowNodes(nodes);

      layoutSaveTimeoutRef.current = setTimeout(() => {
        layoutSaveTimeoutRef.current = null;
        void window.infinity.projects
          .updateStoryCanvasLayout({ projectId, canvasLayout: nextCanvasLayout })
          .catch(() => undefined);
      }, 500);
    },
    [projectId],
  );
  const handleNodesChange = useCallback(
    (changes: Parameters<ReturnType<typeof createStoryProjectHubNodesChangeHandler>>[0]): void => {
      createStoryProjectHubNodesChangeHandler({
        initialLayoutNodes,
        scheduleLayoutSave,
        setLayoutState,
        storyMapSignature,
      })(changes);
    },
    [initialLayoutNodes, scheduleLayoutSave, storyMapSignature],
  );
  const flowNodes = useMemo(
    () => updateStoryFlowNodeData({ handleNodeSelect, nodes: layoutNodes }),
    [handleNodeSelect, layoutNodes],
  );
  const flowEdges = useMemo(
    () =>
      storyMapEdges.map(
        (edge): StoryFlowEdge => ({
          id: edge.id,
          source: edge.from,
          target: edge.to,
          data: { label: edge.label, tone: edge.tone },
          className: getStoryHubFlowEdgeClassName(edge.tone),
          type: 'storyEdge',
        }),
      ),
    [storyMapEdges],
  );
  const flowEdgeLabels = useMemo(
    () => createFlowEdgeLabels({ edges: storyMapEdges, nodes: flowNodes }),
    [flowNodes, storyMapEdges],
  );
  const canvasSize = useMemo(
    () => computeStoryFlowCanvasSize(createStoryMapGroupLayouts(storyMapNodes)),
    [storyMapNodes],
  );
  const isEmptyCodex = loadState.status === 'loaded' && entities.length === 0;

  return (
    <section aria-label="Карта истории" className={styles.mapScreen} role="region">
      <IconButton
        className={styles.backButton}
        label="Назад к пульту"
        onClick={onBackToProject}
      >
        <ArrowLeft size={17} aria-hidden="true" />
      </IconButton>
      <div className={styles.mapStage} data-testid="story-hub-flow-canvas">
        <ReactFlow
          className={styles.reactFlow}
          edgeTypes={storyFlowEdgeTypes}
          edges={flowEdges}
          fitView
          fitViewOptions={{ padding: 0.26 }}
          height={canvasSize.height}
          maxZoom={1.5}
          minZoom={0.45}
          nodes={flowNodes}
          nodeTypes={storyFlowNodeTypes}
          nodesConnectable={false}
          onInit={(instance) => {
            flowInstanceRef.current = instance;
          }}
          onNodesChange={handleNodesChange}
          panOnScroll
          proOptions={{ hideAttribution: true }}
          width={canvasSize.width}
        >
          <Background className={styles.flowBackground ?? ''} gap={32} />
          <Controls className={styles.flowControls ?? ''} showInteractive={false} />
          <ViewportPortal>
            {flowEdgeLabels.map((edgeLabel) => (
              <button
                aria-label={edgeLabel.openLabel}
                className={styles.flowEdgeLabel}
                data-tone={edgeLabel.tone}
                key={edgeLabel.id}
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenRelation(edgeLabel.id);
                }}
                style={{
                  transform: `translate(-50%, -50%) translate(${edgeLabel.x}px, ${edgeLabel.y}px)`,
                }}
                title={edgeLabel.openLabel}
                type="button"
              >
                {edgeLabel.label}
              </button>
            ))}
          </ViewportPortal>
        </ReactFlow>
      </div>
      {isEmptyCodex ? (
        <EmptyState
          className={styles.emptyState}
          description="Добавьте персонажей, группы или локации через соавтора."
          title="На карте пока пусто"
        />
      ) : null}
      {loadState.status === 'error' ? (
        <EmptyState
          className={styles.emptyState}
          description="Проверьте, что сервер запущен, и вернитесь на пульт."
          title="Не удалось загрузить карту"
        />
      ) : null}
    </section>
  );
}
