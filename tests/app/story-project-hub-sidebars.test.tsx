import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { StoryNodeInspector } from '@features/story/story-project-hub-sidebars';
import type {
  StoryHubMemoryItem,
  StoryMapNode,
} from '@features/story/story-project-hub-map-model';

function inspectorHandlers() {
  return {
    onCanonOpen: vi.fn(),
    onCharacterOpen: vi.fn(),
    onClose: vi.fn(),
    onDraftOpen: vi.fn(),
    onGroupOpen: vi.fn(),
    onLocationOpen: vi.fn(),
    onSceneOpen: vi.fn(),
    onStorylineOpen: vi.fn(),
  };
}

function storyMapNode(overrides: Partial<StoryMapNode> = {}): StoryMapNode {
  return {
    detail: 'Принятый факт истории.',
    id: 'node-1',
    layerId: 'canon',
    openLabel: 'Открыть экран факта канона',
    position: { x: 0, y: 0 },
    summary: 'Цель обряда — привязать Алину к деревне.',
    title: 'Цель обряда',
    tone: 'canon',
    typeLabel: 'канон',
    ...overrides,
  };
}

describe('StoryNodeInspector', () => {
  it('opens the canon fact screen for canon nodes', () => {
    const handlers = inspectorHandlers();

    render(<StoryNodeInspector node={storyMapNode({ id: 'canon-1' })} {...handlers} />);

    const openButton = screen.getByRole('button', { name: 'Открыть экран факта канона' });

    expect(openButton).not.toBeDisabled();
    fireEvent.click(openButton);

    expect(handlers.onCanonOpen).toHaveBeenCalledWith('canon-1');
    expect(handlers.onCharacterOpen).not.toHaveBeenCalled();
  });

  it('opens the storyline screen for storyline nodes', () => {
    const handlers = inspectorHandlers();

    render(
      <StoryNodeInspector
        node={storyMapNode({
          id: 'storyline-1',
          layerId: 'storylines',
          openLabel: 'Открыть экран линии истории',
          tone: 'storyline',
          typeLabel: 'линия',
        })}
        {...handlers}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Открыть экран линии истории' }));

    expect(handlers.onStorylineOpen).toHaveBeenCalledWith('storyline-1');
    expect(handlers.onCanonOpen).not.toHaveBeenCalled();
  });

  it('edits, pins, and deletes a memory node', () => {
    const handlers = inspectorHandlers();
    const onMemoryUpdate = vi.fn();
    const onMemoryDelete = vi.fn();
    const memoryItem = {
      id: 'mem-1',
      type: 'note',
      content: 'Анна не доверяет Максу.',
      pinned: false,
    } as StoryHubMemoryItem;

    render(
      <StoryNodeInspector
        memoryItem={memoryItem}
        node={storyMapNode({
          id: 'memory-mem-1',
          layerId: 'memory',
          openLabel: 'Только просмотр',
          tone: 'memory',
          typeLabel: 'заметка',
        })}
        onMemoryDelete={onMemoryDelete}
        onMemoryUpdate={onMemoryUpdate}
        {...handlers}
      />,
    );

    const textarea = screen.getByRole('textbox', { name: 'Содержимое памяти' });

    fireEvent.change(textarea, { target: { value: 'Анна больше не доверяет Максу.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    expect(onMemoryUpdate).toHaveBeenCalledWith('mem-1', {
      content: 'Анна больше не доверяет Максу.',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Закрепить' }));
    expect(onMemoryUpdate).toHaveBeenCalledWith('mem-1', { pinned: true });

    fireEvent.click(screen.getByRole('button', { name: 'Удалить' }));
    expect(onMemoryDelete).toHaveBeenCalledWith('mem-1');

    // The generic entity open path is not used for memory nodes.
    expect(handlers.onCanonOpen).not.toHaveBeenCalled();
  });
});
