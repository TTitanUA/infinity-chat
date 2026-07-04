import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';
import { StoryEntityWikiScreen } from '@features/story/StoryEntityWikiScreen';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];
type StoryCharacterAgent = IpcResponse<'storyCharacterAgents:list'>[number];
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

function storyProfileFieldGroup(
  overrides: Partial<IpcResponse<'storyCodex:listProfileFieldGroups'>[number]> = {},
): IpcResponse<'storyCodex:listProfileFieldGroups'>[number] {
  return {
    createdAt: '2026-07-02T10:00:00.000Z',
    id: `group-${overrides.key ?? 'x'}`,
    isSystem: false,
    key: 'notes',
    kindId: 'character',
    label: 'Заметки',
    projectId: 'project-1',
    sortOrder: 40,
    updatedAt: '2026-07-02T10:00:00.000Z',
    ...overrides,
  };
}

function storyCharacterAgent(overrides: Partial<StoryCharacterAgent> = {}): StoryCharacterAgent {
  return {
    boundaries: [],
    characterName: 'Тобиас',
    characterSummary: 'Городской писарь.',
    createdAt: '2026-07-02T10:00:00.000Z',
    displayName: 'Тобиас',
    enabled: false,
    entityId: 'character-tobias',
    goals: [],
    id: 'agent-1',
    initiative: 'med',
    projectId: 'project-1',
    refSlug: 'CH_TOBIAS_1',
    updatedAt: '2026-07-02T10:00:00.000Z',
    voice: 'natural',
    ...overrides,
  } as StoryCharacterAgent;
}

function setupInfinityMock(overrides: {
  readonly agent?: IpcResponse<'storyCharacterAgents:list'>[number] | null;
  readonly archiveEntity?: (
    input: IpcRequest<'storyCodex:archiveEntity'>,
  ) => Promise<IpcResponse<'storyCodex:archiveEntity'>>;
  readonly entity: StoryCodexEntity;
  readonly groups?: IpcResponse<'storyCodex:listProfileFieldGroups'>;
  readonly profileFields: readonly StoryProfileField[];
  readonly updateAgent?: (
    input: IpcRequest<'storyCharacterAgents:update'>,
  ) => Promise<IpcResponse<'storyCharacterAgents:update'>>;
  readonly updateEntity?: (
    input: IpcRequest<'storyCodex:updateEntity'>,
  ) => Promise<IpcResponse<'storyCodex:updateEntity'>>;
}): {
  readonly archiveEntity: ReturnType<typeof vi.fn>;
  readonly listProfileFields: ReturnType<typeof vi.fn>;
  readonly storyCharacterAgentsList: ReturnType<typeof vi.fn>;
  readonly updateAgent: ReturnType<typeof vi.fn>;
  readonly updateEntity: ReturnType<typeof vi.fn>;
} {
  const {
    agent = null,
    archiveEntity: archiveEntityOverride,
    entity,
    groups = [],
    profileFields,
    updateAgent: updateAgentOverride,
    updateEntity: updateEntityOverride,
  } = overrides;
  const storyCharacterAgentsList = vi.fn(async () => (agent === null ? [] : [agent]));
  const listProfileFields = vi.fn(async () => profileFields);
  // Ф3c: attributes.name синхронизируется в entity.name сервером при отдаче DTO — тот же контракт,
  // что и в story-entity-wiki-model.test.ts (см. комментарий у locationEntity-кейса), иначе после
  // переименования лид-заголовок вики показывал бы старое имя.
  const updateEntity = vi.fn(
    updateEntityOverride ??
      (async (input: IpcRequest<'storyCodex:updateEntity'>) => {
        const attributes = input.attributes ?? entity.attributes;
        const nameAttribute =
          typeof attributes === 'object' && attributes !== null && !Array.isArray(attributes)
            ? (attributes as Record<string, unknown>).name
            : undefined;

        return {
          ...entity,
          attributes,
          attributeVisibility: input.attributeVisibility ?? entity.attributeVisibility,
          name: typeof nameAttribute === 'string' ? nameAttribute : entity.name,
          summary: input.summary ?? entity.summary,
        };
      }),
  );
  const updateAgent = vi.fn(
    updateAgentOverride ??
      (async (input: IpcRequest<'storyCharacterAgents:update'>) => ({
        ...input.config,
        characterName: entity.label,
        characterSummary: entity.summary,
        createdAt: '2026-07-02T10:00:00.000Z',
        entityId: input.entityId,
        id: 'agent-1',
        projectId: input.projectId,
        refSlug: entity.refSlug,
        updatedAt: '2026-07-02T10:00:00.000Z',
      })),
  );
  const archiveEntity = vi.fn(
    archiveEntityOverride ??
      (async (input: IpcRequest<'storyCodex:archiveEntity'>) => ({
        ...entity,
        id: input.id,
        status: 'archived' as const,
      })),
  );

  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      projects: {
        get: vi.fn(async () => project()),
      },
      storyCodex: {
        archiveEntity,
        listEntities: vi.fn(async () => [entity]),
        listEntityPerspectives: vi.fn(async () => []),
        listProfileFields,
        // Категории вики — по умолчанию пустой список (сегменты без известной группы падают в
        // общую секцию «Прочее», сборка документа не падает); тест группировки передаёт свой
        // список через overrides.groups.
        listProfileFieldGroups: vi.fn(async () => groups),
        listRelations: vi.fn(async () => []),
        updateEntity,
      },
      storyCharacterAgents: {
        list: storyCharacterAgentsList,
        update: updateAgent,
      },
    } satisfies Partial<ElectronBridge>,
  });

  return { archiveEntity, listProfileFields, storyCharacterAgentsList, updateAgent, updateEntity };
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
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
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

  it('renders sections grouped by the location category catalog and does not call storyCharacterAgents.list', async () => {
    const entity = storyCodexEntity({
      attributes: { name: 'Тихий Брод', visual: 'старый дом', type: 'дом' },
      id: 'location-house',
      kindId: 'location',
      label: 'Тихий Брод',
    });
    const { storyCharacterAgentsList } = setupInfinityMock({
      entity,
      groups: [
        storyProfileFieldGroup({ key: 'appearance', label: 'Образ', sortOrder: 10 }),
        storyProfileFieldGroup({ key: 'structure', label: 'Устройство', sortOrder: 20 }),
      ],
      profileFields: [
        storyProfileField({
          key: 'visual',
          kindId: 'location',
          label: 'Визуал',
          storagePath: 'attributes.visual',
          settings: { group: 'appearance' },
        }),
        storyProfileField({
          key: 'type',
          kindId: 'location',
          label: 'Тип',
          storagePath: 'attributes.type',
          settings: { group: 'structure' },
        }),
      ],
    });

    render(
      <StoryEntityWikiScreen
        entityId="location-house"
        kindId="location"
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
        projectId="project-1"
      />,
    );

    expect(await screen.findByText('Образ')).toBeInTheDocument();
    expect(screen.getByText('Устройство')).toBeInTheDocument();
    expect(storyCharacterAgentsList).not.toHaveBeenCalled();
  });
});

describe('StoryEntityWikiScreen lead editor (Ф0-снос классики)', () => {
  it('opens via the pencil button, saves via storyCodex.updateEntity with a FULL attributes clone and numeric importance', async () => {
    const entity = storyCodexEntity({
      attributes: {
        age: '20',
        gender: 'Мужчина',
        importance: 2,
        name: 'Тобиас',
        profileStatus: 'candidate',
        role: 'писарь',
      },
    });
    const { updateEntity } = setupInfinityMock({
      entity,
      profileFields: [
        storyProfileField({ key: 'role', label: 'Роль', storagePath: 'attributes.role' }),
      ],
    });

    render(
      <StoryEntityWikiScreen
        entityId="character-tobias"
        kindId="character"
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
        projectId="project-1"
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Изменить шапку' }));

    fireEvent.change(screen.getByRole('textbox', { name: 'Имя' }), {
      target: { value: 'Лира' },
    });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Важность' }), {
      target: { value: '4' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(updateEntity).toHaveBeenCalledWith({
        projectId: 'project-1',
        id: 'character-tobias',
        attributes: {
          age: '20',
          gender: 'Мужчина',
          importance: 4,
          name: 'Лира',
          role: 'писарь',
        },
        // Дефолт фикстуры storyCodexEntity — форма стартует с текущего summary сущности, не пустой
        // строкой.
        summary: 'Городской писарь.',
      });
    });

    // Легаси-ключ (profileStatus) вырезан из клона — та же чистка, что классика делала раньше.
    expect(updateEntity.mock.calls.at(-1)?.[0].attributes).not.toHaveProperty('profileStatus');
    // importance ушла ЧИСЛОМ, не строкой.
    expect(updateEntity.mock.calls.at(-1)?.[0].attributes.importance).toBe(4);

    // После resolve свежий DTO обновил заголовок вики и закрыл редактор.
    expect(await screen.findByRole('heading', { name: 'Лира' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Имя' })).not.toBeInTheDocument();
  });

  it('cancels via the "Отмена" button without saving', async () => {
    const entity = storyCodexEntity({ attributes: { name: 'Тобиас' } });
    const { updateEntity } = setupInfinityMock({ entity, profileFields: [] });

    render(
      <StoryEntityWikiScreen
        entityId="character-tobias"
        kindId="character"
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
        projectId="project-1"
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Изменить шапку' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Имя' }), {
      target: { value: 'черновик, который не сохранится' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));

    expect(screen.queryByRole('textbox', { name: 'Имя' })).not.toBeInTheDocument();
    expect(updateEntity).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'Тобиас' })).toBeInTheDocument();
  });

  it('cancels on Escape without saving', async () => {
    const entity = storyCodexEntity({ attributes: { name: 'Тобиас' } });
    const { updateEntity } = setupInfinityMock({ entity, profileFields: [] });

    render(
      <StoryEntityWikiScreen
        entityId="character-tobias"
        kindId="character"
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
        projectId="project-1"
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Изменить шапку' }));
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Имя' }), { key: 'Escape' });

    expect(screen.queryByRole('textbox', { name: 'Имя' })).not.toBeInTheDocument();
    expect(updateEntity).not.toHaveBeenCalled();
  });

  it('omits age/gender/importance for a location — only name/summary are editable', async () => {
    const entity = storyCodexEntity({
      attributes: { name: 'Тихий Брод', visual: 'старый дом' },
      id: 'location-house',
      kindId: 'location',
      label: 'Тихий Брод',
    });
    const { updateEntity } = setupInfinityMock({
      entity,
      profileFields: [
        storyProfileField({
          key: 'visual',
          kindId: 'location',
          label: 'Визуал',
          storagePath: 'attributes.visual',
        }),
      ],
    });

    render(
      <StoryEntityWikiScreen
        entityId="location-house"
        kindId="location"
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
        projectId="project-1"
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Изменить шапку' }));

    expect(screen.getByRole('textbox', { name: 'Имя' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Возраст' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Пол' })).not.toBeInTheDocument();
    expect(screen.queryByRole('spinbutton', { name: 'Важность' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(updateEntity).toHaveBeenCalledWith({
        projectId: 'project-1',
        id: 'location-house',
        attributes: { name: 'Тихий Брод', visual: 'старый дом' },
        // Дефолт фикстуры storyCodexEntity — см. комментарий в предыдущем тесте.
        summary: 'Городской писарь.',
      });
    });
  });

  it('mutually excludes the segment editor and the lead editor', async () => {
    const entity = storyCodexEntity({
      attributes: { name: 'Тобиас', goals: 'найти смелость' },
    });
    setupInfinityMock({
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
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
        projectId="project-1"
      />,
    );

    // Открываем сегмент-редактор, затем лид — сегмент должен закрыться.
    fireEvent.click(await screen.findByRole('button', { name: 'Изменить «Цели»' }));
    expect(screen.getByRole('textbox', { name: 'Цели' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Изменить шапку' }));
    expect(screen.queryByRole('textbox', { name: 'Цели' })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Имя' })).toBeInTheDocument();

    // И обратно: открытие сегмента закрывает лид.
    fireEvent.click(screen.getByRole('button', { name: 'Изменить «Цели»' }));
    expect(screen.queryByRole('textbox', { name: 'Имя' })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Цели' })).toBeInTheDocument();
  });
});

describe('StoryEntityWikiScreen agent editor (Ф0-снос классики)', () => {
  it('turns on a brand-new agent (agent null -> "Настроить агента" -> enabled+goals -> storyCharacterAgents.update with a goals array)', async () => {
    const entity = storyCodexEntity({ attributes: { name: 'Тобиас' } });
    const { updateAgent } = setupInfinityMock({ agent: null, entity, profileFields: [] });

    render(
      <StoryEntityWikiScreen
        entityId="character-tobias"
        kindId="character"
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
        projectId="project-1"
      />,
    );

    expect(await screen.findByText('Агент выключен.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Настроить агента' }));

    fireEvent.click(screen.getByRole('checkbox', { name: 'Агент активен' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Цели агента' }), {
      target: { value: 'набраться смелости\nпризнаться Лире\nнабраться смелости' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(updateAgent).toHaveBeenCalledWith({
        projectId: 'project-1',
        entityId: 'character-tobias',
        config: {
          boundaries: [],
          displayName: '',
          enabled: true,
          goals: ['набраться смелости', 'признаться Лире'],
          initiative: 'med',
          voice: 'natural',
        },
      });
    });

    expect(await screen.findByText('Агент в сцене')).toBeInTheDocument();
    expect(screen.queryByText('Агент выключен.')).not.toBeInTheDocument();
  });

  it('edits an existing enabled agent via the pencil button', async () => {
    const entity = storyCodexEntity({ attributes: { name: 'Тобиас' } });
    const { updateAgent } = setupInfinityMock({
      agent: storyCharacterAgent({
        boundaries: ['не грубить'],
        displayName: 'Тобиас-агент',
        enabled: true,
        goals: ['набраться смелости'],
        initiative: 'low',
        voice: 'terse',
      }),
      entity,
      profileFields: [],
    });

    render(
      <StoryEntityWikiScreen
        entityId="character-tobias"
        kindId="character"
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
        projectId="project-1"
      />,
    );

    expect(await screen.findByText('Агент в сцене')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Изменить агента' }));

    expect(screen.getByRole('checkbox', { name: 'Агент активен' })).toBeChecked();
    expect(screen.getByRole('textbox', { name: 'Отображаемое имя агента' })).toHaveValue(
      'Тобиас-агент',
    );

    fireEvent.change(screen.getByRole('combobox', { name: 'Инициатива агента в сцене' }), {
      target: { value: 'high' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(updateAgent).toHaveBeenCalledWith({
        projectId: 'project-1',
        entityId: 'character-tobias',
        config: {
          boundaries: ['не грубить'],
          displayName: 'Тобиас-агент',
          enabled: true,
          goals: ['набраться смелости'],
          initiative: 'high',
          voice: 'terse',
        },
      });
    });
  });

  it('shows the error message and keeps the editor open when storyCharacterAgents.update rejects', async () => {
    const entity = storyCodexEntity({ attributes: { name: 'Тобиас' } });
    setupInfinityMock({
      agent: null,
      entity,
      profileFields: [],
      updateAgent: vi.fn(async () => {
        throw new Error('Сеть недоступна');
      }),
    });

    render(
      <StoryEntityWikiScreen
        entityId="character-tobias"
        kindId="character"
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
        projectId="project-1"
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Настроить агента' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(await screen.findByText('Сеть недоступна')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Агент активен' })).toBeInTheDocument();
  });
});

describe('StoryEntityWikiScreen archive (Ф0-снос классики)', () => {
  it('archives via the same channel the classic form used, then navigates back to the project', async () => {
    const entity = storyCodexEntity({ attributes: { name: 'Тобиас' } });
    const onBackToProject = vi.fn();
    const { archiveEntity } = setupInfinityMock({ entity, profileFields: [] });

    render(
      <StoryEntityWikiScreen
        entityId="character-tobias"
        kindId="character"
        onBackToProject={onBackToProject}
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
        projectId="project-1"
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Архивировать' }));

    const dialog = await screen.findByRole('dialog', { name: 'Архивировать сущность?' });
    expect(within(dialog).getByText('Тобиас')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Архивировать' }));

    await waitFor(() => {
      expect(archiveEntity).toHaveBeenCalledWith({ projectId: 'project-1', id: 'character-tobias' });
    });
    await waitFor(() => {
      expect(onBackToProject).toHaveBeenCalled();
    });
  });

  it('does not call the archive channel when the confirm dialog is cancelled', async () => {
    const entity = storyCodexEntity({ attributes: { name: 'Тобиас' } });
    const { archiveEntity } = setupInfinityMock({ entity, profileFields: [] });

    render(
      <StoryEntityWikiScreen
        entityId="character-tobias"
        kindId="character"
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
        projectId="project-1"
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Архивировать' }));

    const dialog = await screen.findByRole('dialog', { name: 'Архивировать сущность?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Отмена' }));

    expect(screen.queryByRole('dialog', { name: 'Архивировать сущность?' })).not.toBeInTheDocument();
    expect(archiveEntity).not.toHaveBeenCalled();
  });
});

describe('StoryEntityWikiScreen profile fields entry point', () => {
  it('calls onOpenProfileFields when the "Поля профиля" button is clicked', async () => {
    const entity = storyCodexEntity({ attributes: { name: 'Тобиас' } });
    setupInfinityMock({ entity, profileFields: [] });
    const onOpenProfileFields = vi.fn();

    render(
      <StoryEntityWikiScreen
        entityId="character-tobias"
        kindId="character"
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenProfileFields={onOpenProfileFields}
        projectId="project-1"
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Поля профиля' }));
    expect(onOpenProfileFields).toHaveBeenCalled();
  });
});
