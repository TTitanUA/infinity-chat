import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { StoryMapScreen } from '@features/story/StoryMapScreen';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';

type Project = NonNullable<IpcResponse<'projects:get'>>;
type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];
type StoryCodexRelation = IpcResponse<'storyCodex:listRelations'>[number];

beforeAll(() => {
  // ReactFlow измеряет viewport через ResizeObserver/DOMMatrixReadOnly/getBoundingClientRect —
  // jsdom их не предоставляет, без полифиллов ReactFlow падает при монтировании.
  class MockDOMMatrixReadOnly {
    readonly m22: number;

    constructor(transform?: string) {
      const matrixMatch = transform?.match(/matrix\(([^)]+)\)/);
      const values = matrixMatch?.[1]?.split(',').map((value) => Number(value.trim()));

      this.m22 = values?.[3] ?? 1;
    }
  }

  class MockResizeObserver {
    readonly #callback: ResizeObserverCallback;

    constructor(callback: ResizeObserverCallback) {
      this.#callback = callback;
    }

    disconnect(): void {}

    observe(target: Element): void {
      const contentRect = {
        bottom: 820,
        height: 820,
        left: 0,
        right: 1280,
        toJSON: () => ({}),
        top: 0,
        width: 1280,
        x: 0,
        y: 0,
      } satisfies DOMRectReadOnly;
      const observedSize = { blockSize: 820, inlineSize: 1280 } satisfies ResizeObserverSize;

      this.#callback(
        [
          {
            borderBoxSize: [observedSize],
            contentBoxSize: [observedSize],
            contentRect,
            devicePixelContentBoxSize: [observedSize],
            target,
          },
        ],
        this as unknown as ResizeObserver,
      );
    }

    unobserve(): void {}
  }

  Object.defineProperty(globalThis, 'ResizeObserver', {
    configurable: true,
    value: MockResizeObserver,
  });
  Object.defineProperty(globalThis, 'DOMMatrixReadOnly', {
    configurable: true,
    value: MockDOMMatrixReadOnly,
  });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 820,
  });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => 1280,
  });
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({
      bottom: 820,
      height: 820,
      left: 0,
      right: 1280,
      toJSON: () => ({}),
      top: 0,
      width: 1280,
      x: 0,
      y: 0,
    }) satisfies DOMRect;
});

function project(overrides: Partial<Project> = {}): Project {
  return {
    chatModelId: 'model-chat',
    createdAt: '2026-05-18T07:20:00.000Z',
    embeddingModelId: null,
    id: 'project-1',
    language: 'ru',
    lastOpenedAt: '2026-05-18T07:22:00.000Z',
    nsfw: false,
    providerId: 'provider-local',
    status: 'active',
    tags: [],
    title: 'Тихий город',
    type: 'interactive-story',
    updatedAt: '2026-05-18T07:22:00.000Z',
    storySetup: {
      draftMarkdown: '# Завязка\nНика приезжает в дом у маяка.',
      setupPhase: 'drafting',
      templateId: 'slice-of-life',
    },
    ...overrides,
  };
}

function storyEntity(overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity {
  return {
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
  };
}

function storyRelation(overrides: Partial<StoryCodexRelation> = {}): StoryCodexRelation {
  return {
    attributes: {},
    createdAt: '2026-05-18T07:52:00.000Z',
    id: 'relation-1',
    projectId: 'project-1',
    relationType: 'ключевая локация',
    reachJson: { all: true, holders: [] },
    sourceEntityId: 'character-nika',
    status: 'active',
    strength: 60,
    targetEntityId: 'location-lighthouse-house',
    updatedAt: '2026-05-18T07:52:00.000Z',
    visibility: 'assistant-visible',
    ...overrides,
  };
}

function mockInfinityBridge({
  entities = [],
  projectValue = project(),
  relations = [],
  updateStoryCanvasLayout,
}: {
  readonly entities?: readonly StoryCodexEntity[];
  readonly projectValue?: Project | null;
  readonly relations?: readonly StoryCodexRelation[];
  readonly updateStoryCanvasLayout?: (
    input: IpcRequest<'projects:updateStoryCanvasLayout'>,
  ) => Promise<IpcResponse<'projects:updateStoryCanvasLayout'>>;
} = {}): {
  readonly updateStoryCanvasLayoutMock: ReturnType<typeof vi.fn>;
} {
  const updateStoryCanvasLayoutMock = vi.fn(
    updateStoryCanvasLayout ??
      (async (input: IpcRequest<'projects:updateStoryCanvasLayout'>) => ({
        ...projectValue!,
        storySetup: {
          ...(projectValue?.storySetup ?? {
            draftMarkdown: '',
            setupPhase: 'drafting',
            templateId: 'slice-of-life',
          }),
          canvasLayout: input.canvasLayout,
        },
      })),
  );

  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      projects: {
        get: vi.fn(async () => projectValue),
        updateStoryCanvasLayout: updateStoryCanvasLayoutMock,
      },
      storyCodex: {
        listEntities: vi.fn(async () => [...entities]),
        listRelations: vi.fn(async () => [...relations]),
      },
    } satisfies Partial<ElectronBridge>,
  });

  return { updateStoryCanvasLayoutMock };
}

describe('StoryMapScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders only character/faction/location nodes (no scene/canon/storyline cards)', async () => {
    mockInfinityBridge({
      entities: [
        storyEntity(),
        storyEntity({
          id: 'location-lighthouse-house',
          kindId: 'location',
          label: 'Дом у маяка',
        }),
        storyEntity({ id: 'rule-memory', kindId: 'rule', label: 'Правило памяти' }),
        storyEntity({
          id: 'storyline-siblings',
          kindId: 'quest',
          label: 'Примирение брата и сестры',
        }),
      ],
      relations: [storyRelation()],
    });

    render(
      <StoryMapScreen
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenRelation={vi.fn()}
        projectId="project-1"
      />,
    );

    expect(await screen.findByRole('button', { name: 'Ника' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Дом у маяка' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Правило памяти' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Примирение брата и сестры' }),
    ).not.toBeInTheDocument();
  });

  it('calls onOpenEntity with the entity kindId when a node is clicked', async () => {
    const onOpenEntity = vi.fn();

    mockInfinityBridge({
      entities: [
        storyEntity({ id: 'location-house', kindId: 'location', label: 'Дом бабушки' }),
      ],
    });

    render(
      <StoryMapScreen
        onBackToProject={vi.fn()}
        onOpenEntity={onOpenEntity}
        onOpenRelation={vi.fn()}
        projectId="project-1"
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Дом бабушки' }));

    expect(onOpenEntity).toHaveBeenCalledWith('location-house', 'location');
  });

  it('calls onOpenRelation when an edge label is clicked', async () => {
    const onOpenRelation = vi.fn();

    mockInfinityBridge({
      entities: [
        storyEntity(),
        storyEntity({
          id: 'location-lighthouse-house',
          kindId: 'location',
          label: 'Дом у маяка',
        }),
      ],
      relations: [storyRelation()],
    });

    render(
      <StoryMapScreen
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenRelation={onOpenRelation}
        projectId="project-1"
      />,
    );

    await screen.findByRole('button', { name: 'Ника' });
    fireEvent.click(await screen.findByRole('button', { name: 'Открыть связь ключевая локация' }));

    expect(onOpenRelation).toHaveBeenCalledWith('relation-1');
  });

  it('shows an empty-state placeholder when the codex has no entities', async () => {
    mockInfinityBridge({ entities: [] });

    render(
      <StoryMapScreen
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenRelation={vi.fn()}
        projectId="project-1"
      />,
    );

    expect(await screen.findByText('На карте пока пусто')).toBeInTheDocument();
    expect(
      screen.getByText('Добавьте персонажей, группы или локации через соавтора.'),
    ).toBeInTheDocument();
  });

  it('shows an error placeholder when the map data fails to load', async () => {
    mockInfinityBridge({ projectValue: null });

    render(
      <StoryMapScreen
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenRelation={vi.fn()}
        projectId="project-1"
      />,
    );

    expect(await screen.findByText('Не удалось загрузить карту')).toBeInTheDocument();
  });

  it('renders a floating back-to-hub button that calls onBackToProject', async () => {
    const onBackToProject = vi.fn();

    mockInfinityBridge({ entities: [storyEntity()] });

    render(
      <StoryMapScreen
        onBackToProject={onBackToProject}
        onOpenEntity={vi.fn()}
        onOpenRelation={vi.fn()}
        projectId="project-1"
      />,
    );

    await screen.findByRole('button', { name: 'Ника' });
    fireEvent.click(screen.getByRole('button', { name: 'Назад к пульту' }));

    expect(onBackToProject).toHaveBeenCalledTimes(1);
  });
});
