import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';
import { StoryEntityWikiScreen } from '@features/story/StoryEntityWikiScreen';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];
type StoryProfileField = IpcResponse<'storyCodex:listProfileFields'>[number];

/**
 * Интеграционный тест ЭКРАНА (не только DocumentView): рендерит StoryEntityWikiScreen с полным
 * моком window.infinity (паттерн Object.defineProperty(window, 'infinity', ...) — см.
 * tests/app/project-screen.test.tsx) и проверяет реальный round-trip инлайн-редактирования
 * (Ф3c) — включая готчу канала storyCodex:updateEntity: attributes уходит ПОЛНЫМ клоном.
 */

function project(overrides: Partial<StoryProject> = {}): StoryProject {
  return {
    chatModelId: 'model-chat',
    createdAt: '2026-07-02T10:00:00.000Z',
    embeddingModelId: null,
    id: 'project-1',
    language: 'ru',
    lastOpenedAt: '2026-07-02T10:00:00.000Z',
    nsfw: false,
    providerId: 'provider-local',
    status: 'active',
    tags: [],
    title: 'Летняя история',
    type: 'interactive-story',
    storySetup: {
      draftMarkdown: '',
      setupPhase: 'drafting',
      templateId: 'slice-of-life',
    },
    updatedAt: '2026-07-02T10:00:00.000Z',
    ...overrides,
  } as StoryProject;
}

function storyCodexEntity(overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity {
  return {
    attributes: {},
    attributeVisibility: {},
    createdAt: '2026-07-02T10:00:00.000Z',
    id: 'character-tobias',
    kindId: 'character',
    label: 'Тобиас',
    projectId: 'project-1',
    refSlug: 'CH_TOBIAS_1',
    status: 'active',
    summary: 'Городской писарь.',
    updatedAt: '2026-07-02T10:00:00.000Z',
    visibility: 'assistant-visible',
    ...overrides,
  } as StoryCodexEntity;
}

function storyProfileField(overrides: Partial<StoryProfileField> = {}): StoryProfileField {
  return {
    createdAt: '2026-07-02T10:00:00.000Z',
    defaultVisibility: 'public',
    description: '',
    fieldType: 'short_text',
    genderScope: 'all',
    id: `field-${overrides.key ?? 'x'}`,
    includeInContext: true,
    isEnabled: true,
    isRequired: false,
    isSystem: false,
    key: 'goals',
    kindId: 'character',
    label: 'Цели',
    projectId: 'project-1',
    promptHint: '',
    settings: {},
    sortOrder: 100,
    storagePath: 'attributes.goals',
    updatedAt: '2026-07-02T10:00:00.000Z',
    valueFormat: 'free_text',
    ...overrides,
  } as StoryProfileField;
}

function setupInfinityMock(overrides: {
  readonly entity: StoryCodexEntity;
  readonly profileFields: readonly StoryProfileField[];
  readonly updateEntity?: (
    input: IpcRequest<'storyCodex:updateEntity'>,
  ) => Promise<IpcResponse<'storyCodex:updateEntity'>>;
}): {
  readonly listProfileFields: ReturnType<typeof vi.fn>;
  readonly storyCharacterAgentsList: ReturnType<typeof vi.fn>;
  readonly updateEntity: ReturnType<typeof vi.fn>;
} {
  const { entity, profileFields, updateEntity: updateEntityOverride } = overrides;
  const storyCharacterAgentsList = vi.fn(async () => []);
  const listProfileFields = vi.fn(async () => profileFields);
  const updateEntity = vi.fn(
    updateEntityOverride ??
      (async (input: IpcRequest<'storyCodex:updateEntity'>) => ({
        ...entity,
        attributes: input.attributes ?? entity.attributes,
        attributeVisibility: input.attributeVisibility ?? entity.attributeVisibility,
      })),
  );

  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      projects: {
        get: vi.fn(async () => project()),
      },
      storyCodex: {
        listEntities: vi.fn(async () => [entity]),
        listEntityPerspectives: vi.fn(async () => []),
        listProfileFields,
        listRelations: vi.fn(async () => []),
        updateEntity,
      },
      storyCharacterAgents: {
        list: storyCharacterAgentsList,
      },
    } satisfies Partial<ElectronBridge>,
  });

  return { listProfileFields, storyCharacterAgentsList, updateEntity };
}

describe('StoryEntityWikiScreen inline edit (Ф3c)', () => {
  it('saves a segment via storyCodex.updateEntity with a FULL attributes clone, then shows the new text', async () => {
    const entity = storyCodexEntity({
      attributes: {
        name: 'Тобиас',
        importance: 3, // числовое поле — не должно потеряться/строкифицироваться при клоне
        goals: 'найти смелость',
      },
    });
    const { updateEntity } = setupInfinityMock({
      entity,
      profileFields: [
        storyProfileField({ key: 'goals', label: 'Цели', storagePath: 'attributes.goals' }),
      ],
    });

    render(
      <StoryEntityWikiScreen
        entityId="character-tobias"
        kindId="character"
        onBackToProject={vi.fn()}
        onOpenClassic={vi.fn()}
        onOpenEntity={vi.fn()}
        projectId="project-1"
      />,
    );

    const segmentButton = await screen.findByRole('button', { name: 'Изменить «Цели»' });
    fireEvent.click(segmentButton);

    const textarea = await screen.findByRole('textbox', { name: 'Цели' });
    fireEvent.change(textarea, { target: { value: 'найти смелость и признаться' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(updateEntity).toHaveBeenCalledWith({
        projectId: 'project-1',
        id: 'character-tobias',
        attributes: {
          name: 'Тобиас',
          importance: 3,
          goals: 'найти смелость и признаться',
        },
        attributeVisibility: { goals: 'public' },
      });
    });

    // После resolve мок вернул обновлённый DTO — сегмент показывает новый текст, редактор закрыт.
    expect(await screen.findByText('найти смелость и признаться')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Цели' })).not.toBeInTheDocument();
  });

  it('renders sections grouped by the location dictionary and does not call storyCharacterAgents.list', async () => {
    const entity = storyCodexEntity({
      attributes: { name: 'Тихий Брод', visual: 'старый дом', type: 'дом' },
      id: 'location-house',
      kindId: 'location',
      label: 'Тихий Брод',
    });
    const { storyCharacterAgentsList } = setupInfinityMock({
      entity,
      profileFields: [
        storyProfileField({
          key: 'visual',
          kindId: 'location',
          label: 'Визуал',
          storagePath: 'attributes.visual',
        }),
        storyProfileField({
          key: 'type',
          kindId: 'location',
          label: 'Тип',
          storagePath: 'attributes.type',
        }),
      ],
    });

    render(
      <StoryEntityWikiScreen
        entityId="location-house"
        kindId="location"
        onBackToProject={vi.fn()}
        onOpenClassic={vi.fn()}
        onOpenEntity={vi.fn()}
        projectId="project-1"
      />,
    );

    expect(await screen.findByText('Образ')).toBeInTheDocument();
    expect(screen.getByText('Устройство')).toBeInTheDocument();
    expect(storyCharacterAgentsList).not.toHaveBeenCalled();
  });
});
