import { createRef, type ReactNode } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { StoryProjectHubCanvas } from '@features/story/story-project-hub-canvas';
import { storyHubLayers } from '@features/story/story-project-hub-content';

vi.mock('@xyflow/react', () => ({
  Background: ({ className, gap }: { readonly className?: string; readonly gap?: number }) => (
    <div className={className} data-gap={gap} data-testid="flow-background" />
  ),
  Controls: ({
    className,
    showInteractive,
  }: {
    readonly className?: string;
    readonly showInteractive?: boolean;
  }) => (
    <div
      className={className}
      data-show-interactive={String(showInteractive)}
      data-testid="flow-controls"
    />
  ),
  ReactFlow: ({
    children,
    edges,
    nodes,
    onPaneClick,
  }: {
    readonly children?: ReactNode;
    readonly edges?: readonly unknown[];
    readonly nodes?: readonly unknown[];
    readonly onPaneClick?: () => void;
  }) => (
    <div
      data-edge-count={edges?.length ?? 0}
      data-node-count={nodes?.length ?? 0}
      data-testid="react-flow"
    >
      <button
        aria-label="Mock pane"
        onClick={(event) => {
          event.stopPropagation();
          onPaneClick?.();
        }}
        type="button"
      />
      {children}
    </div>
  ),
  ViewportPortal: ({ children }: { readonly children?: ReactNode }) => (
    <div data-testid="viewport-portal">{children}</div>
  ),
}));

describe('StoryProjectHubCanvas', () => {
  it('renders canvas controls and forwards user actions without pane deselect leaks', () => {
    const onDraftOpen = vi.fn();
    const onLayerSelect = vi.fn();
    const onLayerSidebarOpen = vi.fn();
    const onNodeDeselect = vi.fn();
    const onParametersOpen = vi.fn();
    const onProjectSettingsOpen = vi.fn();
    const onRelationOpen = vi.fn();
    const onRelationsSidebarOpen = vi.fn();

    render(
      <StoryProjectHubCanvas
        activeLayer={storyHubLayers[0]!}
        activeLayerId="characters"
        activeRelationsCount={2}
        flowEdgeLabels={[
          {
            id: 'relation-1',
            label: 'друг',
            openLabel: 'Открыть связь друг',
            tone: 'accent',
            x: 120,
            y: 80,
          },
        ]}
        flowEdges={[]}
        flowNodes={[]}
        isLayerAssistantOpen={false}
        isLayerToolsOpen={false}
        isRelationsSidebarOpen={false}
        layerStats={[{ count: 2, layer: storyHubLayers[0]! }]}
        mapStageRef={createRef<HTMLDivElement>()}
        onDraftOpen={onDraftOpen}
        onFlowInit={() => undefined}
        onLayerSelect={onLayerSelect}
        onLayerSidebarOpen={onLayerSidebarOpen}
        onNodeDeselect={onNodeDeselect}
        onNodesChange={() => undefined}
        onParametersOpen={onParametersOpen}
        onProjectSettingsOpen={onProjectSettingsOpen}
        onRelationOpen={onRelationOpen}
        onRelationsSidebarOpen={onRelationsSidebarOpen}
        projectTitle="Дом у станции"
      />,
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Пульт истории' })).toBeInTheDocument();
    expect(screen.getByText('Дом у станции')).toBeInTheDocument();
    expect(screen.getByTestId('react-flow')).toHaveAttribute('data-node-count', '0');
    expect(screen.getByTestId('react-flow')).toHaveAttribute('data-edge-count', '0');

    fireEvent.click(screen.getByRole('button', { name: 'Открыть черновик' }));
    fireEvent.click(screen.getByRole('button', { name: 'Открыть параметры истории' }));
    fireEvent.click(screen.getByRole('button', { name: 'Показать слой персонажей' }));
    fireEvent.click(screen.getByRole('button', { name: 'Открыть связи' }));
    fireEvent.click(screen.getByRole('button', { name: 'Настройки проекта' }));
    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы связей' }));
    fireEvent.click(screen.getByRole('button', { name: 'Открыть AI слоя' }));
    fireEvent.click(screen.getByRole('button', { name: 'Открыть тулы слоя' }));
    fireEvent.click(screen.getByRole('button', { name: 'Открыть связь друг' }));

    expect(onDraftOpen).toHaveBeenCalledTimes(1);
    expect(onParametersOpen).toHaveBeenCalledTimes(1);
    expect(onLayerSelect).toHaveBeenCalledWith('characters');
    expect(onRelationsSidebarOpen).toHaveBeenCalledTimes(2);
    expect(onProjectSettingsOpen).toHaveBeenCalledTimes(1);
    expect(onLayerSidebarOpen).toHaveBeenCalledWith('assistant');
    expect(onLayerSidebarOpen).toHaveBeenCalledWith('tools');
    expect(onRelationOpen).toHaveBeenCalledWith('relation-1');
    expect(onNodeDeselect).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('region', { name: 'Карта истории' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mock pane' }));

    expect(onNodeDeselect).toHaveBeenCalledTimes(2);
  });
});
