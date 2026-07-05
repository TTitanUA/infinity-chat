import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';
import { StoryEntityWikiScreen } from '@features/story/StoryEntityWikiScreen';
import { useCopilotPanelController } from '@features/story/copilot/copilot-panel-controller';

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
  readonly authorCharacterBelief?: (
    input: IpcRequest<'storyCodex:authorCharacterBelief'>,
  ) => Promise<IpcResponse<'storyCodex:authorCharacterBelief'>>;
  readonly authorRelationPerspective?: (
    input: IpcRequest<'storyCodex:authorRelationPerspective'>,
  ) => Promise<IpcResponse<'storyCodex:authorRelationPerspective'>>;
  readonly createRelation?: (
    input: IpcRequest<'storyCodex:createRelation'>,
  ) => Promise<IpcResponse<'storyCodex:createRelation'>>;
  readonly deleteEntityPerspective?: (
    input: IpcRequest<'storyCodex:deleteEntityPerspective'>,
  ) => Promise<IpcResponse<'storyCodex:deleteEntityPerspective'>>;
  readonly entity: StoryCodexEntity;
  readonly groups?: IpcResponse<'storyCodex:listProfileFieldGroups'>;
  readonly otherEntities?: readonly StoryCodexEntity[];
  readonly perspectiveStates?: IpcResponse<'storyCodex:listEntityPerspectives'>;
  readonly profileFields: readonly StoryProfileField[];
  readonly updateAgent?: (
    input: IpcRequest<'storyCharacterAgents:update'>,
  ) => Promise<IpcResponse<'storyCharacterAgents:update'>>;
  readonly updateEntity?: (
    input: IpcRequest<'storyCodex:updateEntity'>,
  ) => Promise<IpcResponse<'storyCodex:updateEntity'>>;
  readonly updateEntityPerspective?: (
    input: IpcRequest<'storyCodex:updateEntityPerspective'>,
  ) => Promise<IpcResponse<'storyCodex:updateEntityPerspective'>>;
}): {
  readonly archiveEntity: ReturnType<typeof vi.fn>;
  readonly authorCharacterBelief: ReturnType<typeof vi.fn>;
  readonly authorRelationPerspective: ReturnType<typeof vi.fn>;
  readonly createRelation: ReturnType<typeof vi.fn>;
  readonly deleteEntityPerspective: ReturnType<typeof vi.fn>;
  readonly listEntityPerspectives: ReturnType<typeof vi.fn>;
  readonly listProfileFields: ReturnType<typeof vi.fn>;
  readonly listRelations: ReturnType<typeof vi.fn>;
  readonly storyCharacterAgentsList: ReturnType<typeof vi.fn>;
  readonly updateAgent: ReturnType<typeof vi.fn>;
  readonly updateEntity: ReturnType<typeof vi.fn>;
  readonly updateEntityPerspective: ReturnType<typeof vi.fn>;
} {
  const {
    agent = null,
    archiveEntity: archiveEntityOverride,
    authorCharacterBelief: authorCharacterBeliefOverride,
    authorRelationPerspective: authorRelationPerspectiveOverride,
    createRelation: createRelationOverride,
    deleteEntityPerspective: deleteEntityPerspectiveOverride,
    entity,
    groups = [],
    otherEntities = [],
    perspectiveStates = [],
    profileFields,
    updateAgent: updateAgentOverride,
    updateEntity: updateEntityOverride,
    updateEntityPerspective: updateEntityPerspectiveOverride,
  } = overrides;
  const storyCharacterAgentsList = vi.fn(async () => (agent === null ? [] : [agent]));
  const listProfileFields = vi.fn(async () => profileFields);
  // Мутируемый бэкинг-массив (не const []) — createRelation ниже дописывает в него, а listRelations
  // читает его на каждый вызов: перезагрузка после создания связи (StoryEntityWikiScreen зовёт
  // listRelations заново — см. handleRelationDraftSubmit) должна увидеть новую связь без ручного
  // пересоздания мока.
  //
  // ГОТЧА (поймана здесь): listRelations ОБЯЗАН вернуть НОВЫЙ массив (spread-копию), а не саму
  // relationsBacking-ссылку. Настоящий window.infinity ходит по HTTP и каждый ответ — свежий JSON-
  // массив; если мок возвращает ту же ссылку, что уже лежит в relations state (после первой
  // подгрузки при монтировании), setRelations(reloadedRelations) получает Object.is-равный текущему
  // state массив — React 19 бэйлаутит ререндер целиком (даже до useMemo), и «Связи · N» никогда не
  // обновится, хотя данные в моке правильные.
  const relationsBacking: IpcResponse<'storyCodex:listRelations'> = [];
  const listRelations = vi.fn(async () => [...relationsBacking]);
  const createRelation = vi.fn(
    createRelationOverride ??
      (async (input: IpcRequest<'storyCodex:createRelation'>) => {
        const created: IpcResponse<'storyCodex:createRelation'> = {
          id: `relation-${relationsBacking.length + 1}`,
          projectId: input.projectId,
          sourceEntityId: input.sourceEntityId,
          targetEntityId: input.targetEntityId,
          relationType: input.relationType,
          status: 'active',
          reachJson: input.reachJson,
          attributes: {},
          createdAt: '2026-07-04T10:00:00.000Z',
          updatedAt: '2026-07-04T10:00:00.000Z',
        };

        relationsBacking.push(created);

        return created;
      }),
  );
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

  // Мутируемый бэкинг-массив (тот же паттерн, что relationsBacking выше): update/deleteEntityPerspective
  // ниже мутируют его, listEntityPerspectives всегда возвращает СВЕЖУЮ spread-копию — тот же
  // Object.is-готча, что и у listRelations (см. комментарий там), иначе React 19 бэйлаутит ререндер.
  const perspectivesBacking: IpcResponse<'storyCodex:listEntityPerspectives'> = [
    ...perspectiveStates,
  ];
  const listEntityPerspectives = vi.fn(async () => [...perspectivesBacking]);
  const updateEntityPerspective = vi.fn(
    updateEntityPerspectiveOverride ??
      (async (input: IpcRequest<'storyCodex:updateEntityPerspective'>) => {
        const index = perspectivesBacking.findIndex((state) => state.id === input.stateId);

        if (index === -1) {
          throw new Error('Перспектива не найдена.');
        }

        const current = perspectivesBacking[index]!;
        const updated: IpcResponse<'storyCodex:listEntityPerspectives'>[number] = {
          ...current,
          value: {
            ...current.value,
            summary: input.summary,
            ...(input.confidence === undefined ? {} : { confidence: input.confidence }),
            ...(input.band === undefined ? {} : { band: input.band }),
          },
          updatedAt: '2026-07-04T11:00:00.000Z',
        };

        perspectivesBacking[index] = updated;

        return updated;
      }),
  );
  const deleteEntityPerspective = vi.fn(
    deleteEntityPerspectiveOverride ??
      (async (input: IpcRequest<'storyCodex:deleteEntityPerspective'>) => {
        const index = perspectivesBacking.findIndex((state) => state.id === input.stateId);

        if (index !== -1) {
          perspectivesBacking.splice(index, 1);
        }

        return { id: input.stateId };
      }),
  );
  const authorRelationPerspective = vi.fn(
    authorRelationPerspectiveOverride ??
      (async (input: IpcRequest<'storyCodex:authorRelationPerspective'>) => {
        const created: IpcResponse<'storyCodex:listEntityPerspectives'>[number] = {
          id: `perspective-${perspectivesBacking.length + 1}`,
          projectId: input.projectId,
          sessionId: 'session-1',
          holderEntityId: input.holderEntityId,
          targetEntityId: input.targetEntityId,
          kind: 'sentiment',
          stateKey: 'baseline',
          value: {
            summary: input.summary,
            evidence: ['Задано автором'],
            confidence: 0.9,
            polarity: 0,
            band: input.band,
            details: {},
            aboutAttribute: null,
          },
          sourceMessageId: null,
          source: 'manual',
          createdAt: '2026-07-04T11:00:00.000Z',
          updatedAt: '2026-07-04T11:00:00.000Z',
        };

        perspectivesBacking.push(created);

        return created;
      }),
  );
  const authorCharacterBelief = vi.fn(
    authorCharacterBeliefOverride ??
      (async (input: IpcRequest<'storyCodex:authorCharacterBelief'>) => {
        const created: IpcResponse<'storyCodex:listEntityPerspectives'>[number] = {
          id: `perspective-${perspectivesBacking.length + 1}`,
          projectId: input.projectId,
          sessionId: 'session-1',
          holderEntityId: input.holderEntityId,
          targetEntityId: input.targetEntityId,
          kind: 'belief',
          stateKey: 'authored-belief',
          value: {
            summary: input.summary,
            evidence: ['Задано ассистентом карточки персонажа'],
            confidence: input.confidence,
            polarity: 0,
            band: null,
            details: {},
            aboutAttribute: input.aboutAttribute,
          },
          sourceMessageId: null,
          source: 'manual',
          createdAt: '2026-07-04T11:00:00.000Z',
          updatedAt: '2026-07-04T11:00:00.000Z',
        };

        perspectivesBacking.push(created);

        return created;
      }),
  );

  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      projects: {
        get: vi.fn(async () => project()),
      },
      storyCodex: {
        archiveEntity,
        authorCharacterBelief,
        authorRelationPerspective,
        createRelation,
        deleteEntityPerspective,
        listEntities: vi.fn(async () => [entity, ...otherEntities]),
        listEntityPerspectives,
        listProfileFields,
        // Категории вики — по умолчанию пустой список (сегменты без известной группы падают в
        // общую секцию «Прочее», сборка документа не падает); тест группировки передаёт свой
        // список через overrides.groups.
        listProfileFieldGroups: vi.fn(async () => groups),
        listRelations,
        updateEntity,
        updateEntityPerspective,
      },
      storyCharacterAgents: {
        list: storyCharacterAgentsList,
        update: updateAgent,
      },
    } satisfies Partial<ElectronBridge>,
  });

  return {
    archiveEntity,
    authorCharacterBelief,
    authorRelationPerspective,
    createRelation,
    deleteEntityPerspective,
    listEntityPerspectives,
    listProfileFields,
    listRelations,
    storyCharacterAgentsList,
    updateAgent,
    updateEntity,
    updateEntityPerspective,
  };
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
        onOpenRelation={vi.fn()}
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

  // Атрибуты-сироты (чип task_6658d1ed): вольный ключ извлечения без поля профиля — приватный
  // сегмент в «Прочем» с редактором, где есть инпут «Ключ» и кнопка «Удалить».
  it('удаляет атрибут-сироту кнопкой «Удалить» (полный клон без ключа сироты)', async () => {
    const entity = storyCodexEntity({
      attributes: { name: 'Тобиас', goals: 'найти смелость', mood: 'встревожен' },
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
        onOpenRelation={vi.fn()}
        projectId="project-1"
      />,
    );

    // Сирота видна в «Прочем» и приватна по умолчанию.
    const orphanButton = await screen.findByRole('button', { name: 'Изменить «mood»' });
    expect(orphanButton).toHaveAttribute('title', 'mood · приватно');
    fireEvent.click(orphanButton);

    await screen.findByRole('textbox', { name: 'Ключ атрибута «mood»' });
    fireEvent.click(screen.getByRole('button', { name: 'Удалить' }));

    await waitFor(() => {
      expect(updateEntity).toHaveBeenCalledWith({
        projectId: 'project-1',
        id: 'character-tobias',
        attributes: { name: 'Тобиас', goals: 'найти смелость' },
        attributeVisibility: {},
      });
    });
  });

  it('легализует сироту переименованием ключа в существующее поле, перенося приватность', async () => {
    const entity = storyCodexEntity({
      attributes: { name: 'Тобиас', goal: 'найти смелость' },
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
        onOpenRelation={vi.fn()}
        projectId="project-1"
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Изменить «goal»' }));

    const keyInput = await screen.findByRole('textbox', { name: 'Ключ атрибута «goal»' });
    fireEvent.change(keyInput, { target: { value: 'goals' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(updateEntity).toHaveBeenCalledWith({
        projectId: 'project-1',
        id: 'character-tobias',
        attributes: { name: 'Тобиас', goals: 'найти смелость' },
        // Приватность сироты переезжает явной записью — легализация в публичное по дефолту поле
        // не открывает значение молча.
        attributeVisibility: { goals: 'private' },
      });
    });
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
        onOpenRelation={vi.fn()}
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
        onOpenRelation={vi.fn()}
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
        onOpenRelation={vi.fn()}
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
        onOpenRelation={vi.fn()}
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
        onOpenRelation={vi.fn()}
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
        onOpenRelation={vi.fn()}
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
        onOpenRelation={vi.fn()}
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
        onOpenRelation={vi.fn()}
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
        onOpenRelation={vi.fn()}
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
        onOpenRelation={vi.fn()}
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
        onOpenRelation={vi.fn()}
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
        onOpenRelation={vi.fn()}
        projectId="project-1"
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Поля профиля' }));
    expect(onOpenProfileFields).toHaveBeenCalled();
  });
});

describe('StoryEntityWikiScreen relation management (Ф-relations-wiki 2a/2b)', () => {
  it('clicking a relation row calls onOpenRelation with the relation id', async () => {
    const entity = storyCodexEntity({ attributes: { name: 'Тобиас' } });
    const fenwick = storyCodexEntity({
      attributes: { name: 'Фенвик' },
      id: 'character-fenwick',
      label: 'Фенвик',
      refSlug: 'CH_FENWICK_1',
    });
    const { listRelations } = setupInfinityMock({
      entity,
      otherEntities: [fenwick],
      profileFields: [],
    });
    // Связь уже существует до монтирования экрана — перегружаем дефолтный (пустой) мок listRelations
    // из setupInfinityMock прямо здесь, до первого рендера.
    listRelations.mockResolvedValue([
      {
        id: 'relation-existing',
        projectId: 'project-1',
        sourceEntityId: 'character-tobias',
        targetEntityId: 'character-fenwick',
        relationType: 'соперничает',
        status: 'active',
        reachJson: { all: true, holders: [] },
        attributes: {},
        createdAt: '2026-07-04T09:00:00.000Z',
        updatedAt: '2026-07-04T09:00:00.000Z',
      },
    ]);
    const onOpenRelation = vi.fn();

    render(
      <StoryEntityWikiScreen
        entityId="character-tobias"
        kindId="character"
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
        onOpenRelation={onOpenRelation}
        projectId="project-1"
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Открыть связь с «Фенвик»' }));
    expect(onOpenRelation).toHaveBeenCalledWith('relation-existing');
  });

  it('creates a relation via the "Добавить связь" dialog, prefilled with the current entity as source, and shows it in the section without a manual reload', async () => {
    const entity = storyCodexEntity({ attributes: { name: 'Тобиас' } });
    const fenwick = storyCodexEntity({
      attributes: { name: 'Фенвик' },
      id: 'character-fenwick',
      label: 'Фенвик',
      refSlug: 'CH_FENWICK_1',
    });
    const { createRelation } = setupInfinityMock({
      entity,
      otherEntities: [fenwick],
      profileFields: [],
    });

    render(
      <StoryEntityWikiScreen
        entityId="character-tobias"
        kindId="character"
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
        onOpenRelation={vi.fn()}
        projectId="project-1"
      />,
    );

    expect(await screen.findByText('Связи · 0')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Добавить связь' }));

    const dialog = await screen.findByRole('dialog', { name: 'Новая связь' });
    // source предзаполнен текущей сущностью страницы (Тобиас) — форма не заставляет выбирать её
    // заново из списка (ТЗ 2b).
    expect(within(dialog).getByRole('combobox', { name: 'Источник' })).toHaveValue(
      'character-tobias',
    );
    expect(within(dialog).getByRole('combobox', { name: 'Цель' })).toHaveValue(
      'character-fenwick',
    );

    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Тип связи' }), {
      target: { value: 'наставник' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(createRelation).toHaveBeenCalledWith({
        projectId: 'project-1',
        sourceEntityId: 'character-tobias',
        targetEntityId: 'character-fenwick',
        relationType: 'наставник',
        reachJson: { all: true, holders: [] },
      });
    });

    // Связь появилась в секции без ручного F5 — тот же экран перезагрузил listRelations сам.
    expect(await screen.findByText('Связи · 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Открыть связь с «Фенвик»' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Новая связь' })).not.toBeInTheDocument();
  });

  it('shows a validation error and keeps the dialog open when relationType is blank', async () => {
    const entity = storyCodexEntity({ attributes: { name: 'Тобиас' } });
    const fenwick = storyCodexEntity({
      attributes: { name: 'Фенвик' },
      id: 'character-fenwick',
      label: 'Фенвик',
      refSlug: 'CH_FENWICK_1',
    });
    const { createRelation } = setupInfinityMock({
      entity,
      otherEntities: [fenwick],
      profileFields: [],
    });

    render(
      <StoryEntityWikiScreen
        entityId="character-tobias"
        kindId="character"
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
        onOpenRelation={vi.fn()}
        projectId="project-1"
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Добавить связь' }));
    const dialog = await screen.findByRole('dialog', { name: 'Новая связь' });

    // relationType остаётся пустым (дефолт createStoryCodexRelationDraft) — SaveFooter диалога
    // сам блокирует кнопку при пустом типе (disabled), сеть вообще не должна быть вызвана.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Сохранить' }));

    expect(createRelation).not.toHaveBeenCalled();
  });
});

function perspectiveState(
  overrides: Partial<IpcResponse<'storyCodex:listEntityPerspectives'>[number]> & { readonly id: string },
): IpcResponse<'storyCodex:listEntityPerspectives'>[number] {
  return {
    projectId: 'project-1',
    sessionId: 'session-1',
    holderEntityId: 'character-lira',
    targetEntityId: 'character-tobias',
    kind: 'belief',
    stateKey: 'authored-belief',
    sourceMessageId: null,
    source: 'manual',
    createdAt: '2026-07-04T09:00:00.000Z',
    updatedAt: '2026-07-04T09:00:00.000Z',
    ...overrides,
    value: {
      summary: 'он капитан корабля',
      evidence: ['Задано ассистентом карточки персонажа'],
      confidence: 0.8,
      polarity: 0,
      band: null,
      details: {},
      aboutAttribute: null,
      ...overrides.value,
    },
  };
}

describe('StoryEntityWikiScreen perspective inline edit/delete (Ф-perspectives-crud)', () => {
  it('clicking a belief card opens the inline editor, saves confidence via storyCodex.updateEntityPerspective, and shows the new text', async () => {
    const entity = storyCodexEntity({ attributes: { name: 'Тобиас' } });
    const lira = storyCodexEntity({
      attributes: { name: 'Лира' },
      id: 'character-lira',
      label: 'Лира',
      refSlug: 'CH_LIRA_1',
    });
    const { updateEntityPerspective } = setupInfinityMock({
      entity,
      otherEntities: [lira],
      perspectiveStates: [
        perspectiveState({
          id: 'perspective-1',
          holderEntityId: 'character-lira',
          targetEntityId: 'character-tobias',
          value: { summary: 'он капитан корабля', confidence: 0.8 },
        }),
      ],
      profileFields: [],
    });

    render(
      <StoryEntityWikiScreen
        entityId="character-tobias"
        kindId="character"
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
        onOpenRelation={vi.fn()}
        projectId="project-1"
      />,
    );

    expect(await screen.findByText('он капитан корабля')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Изменить перспективу…' }));

    const textarea = await screen.findByRole('textbox', { name: 'Описание перспективы' });
    fireEvent.change(textarea, { target: { value: 'он уверенно управляет кораблём' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(updateEntityPerspective).toHaveBeenCalledWith({
        projectId: 'project-1',
        stateId: 'perspective-1',
        summary: 'он уверенно управляет кораблём',
        confidence: 0.8,
      });
    });

    expect(await screen.findByText('он уверенно управляет кораблём')).toBeInTheDocument();
    expect(
      screen.queryByRole('textbox', { name: 'Описание перспективы' }),
    ).not.toBeInTheDocument();
  });

  it('edits a sentiment card via the band select, sending band (not confidence)', async () => {
    const entity = storyCodexEntity({ attributes: { name: 'Тобиас' } });
    const lira = storyCodexEntity({
      attributes: { name: 'Лира' },
      id: 'character-lira',
      label: 'Лира',
      refSlug: 'CH_LIRA_1',
    });
    const { updateEntityPerspective } = setupInfinityMock({
      entity,
      otherEntities: [lira],
      perspectiveStates: [
        perspectiveState({
          id: 'perspective-1',
          holderEntityId: 'character-lira',
          targetEntityId: 'character-tobias',
          kind: 'sentiment',
          stateKey: 'baseline',
          value: { summary: 'тепло относится', band: 1, confidence: 0.9 },
        }),
      ],
      profileFields: [],
    });

    render(
      <StoryEntityWikiScreen
        entityId="character-tobias"
        kindId="character"
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
        onOpenRelation={vi.fn()}
        projectId="project-1"
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Изменить перспективу…' }));

    fireEvent.change(screen.getByRole('combobox', { name: 'Тепло перспективы' }), {
      target: { value: '-2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(updateEntityPerspective).toHaveBeenCalledWith({
        projectId: 'project-1',
        stateId: 'perspective-1',
        summary: 'тепло относится',
        band: -2,
      });
    });
  });

  it('deletes a perspective card via the confirm dialog', async () => {
    const entity = storyCodexEntity({ attributes: { name: 'Тобиас' } });
    const lira = storyCodexEntity({
      attributes: { name: 'Лира' },
      id: 'character-lira',
      label: 'Лира',
      refSlug: 'CH_LIRA_1',
    });
    const { deleteEntityPerspective } = setupInfinityMock({
      entity,
      otherEntities: [lira],
      perspectiveStates: [
        perspectiveState({
          id: 'perspective-1',
          holderEntityId: 'character-lira',
          targetEntityId: 'character-tobias',
        }),
      ],
      profileFields: [],
    });

    render(
      <StoryEntityWikiScreen
        entityId="character-tobias"
        kindId="character"
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
        onOpenRelation={vi.fn()}
        projectId="project-1"
      />,
    );

    expect(await screen.findByText('он капитан корабля')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Удалить перспективу' }));

    const dialog = await screen.findByRole('dialog', { name: 'Удалить перспективу?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Удалить' }));

    await waitFor(() => {
      expect(deleteEntityPerspective).toHaveBeenCalledWith({
        projectId: 'project-1',
        stateId: 'perspective-1',
      });
    });
    expect(screen.queryByText('он капитан корабля')).not.toBeInTheDocument();
  });

  it('cancels the confirm-delete dialog without calling the channel', async () => {
    const entity = storyCodexEntity({ attributes: { name: 'Тобиас' } });
    const lira = storyCodexEntity({
      attributes: { name: 'Лира' },
      id: 'character-lira',
      label: 'Лира',
      refSlug: 'CH_LIRA_1',
    });
    const { deleteEntityPerspective } = setupInfinityMock({
      entity,
      otherEntities: [lira],
      perspectiveStates: [
        perspectiveState({
          id: 'perspective-1',
          holderEntityId: 'character-lira',
          targetEntityId: 'character-tobias',
        }),
      ],
      profileFields: [],
    });

    render(
      <StoryEntityWikiScreen
        entityId="character-tobias"
        kindId="character"
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
        onOpenRelation={vi.fn()}
        projectId="project-1"
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Удалить перспективу' }));
    const dialog = await screen.findByRole('dialog', { name: 'Удалить перспективу?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Отмена' }));

    expect(screen.queryByRole('dialog', { name: 'Удалить перспективу?' })).not.toBeInTheDocument();
    expect(deleteEntityPerspective).not.toHaveBeenCalled();
    expect(screen.getByText('он капитан корабля')).toBeInTheDocument();
  });

  it('cancels the inline editor on Escape without saving', async () => {
    const entity = storyCodexEntity({ attributes: { name: 'Тобиас' } });
    const lira = storyCodexEntity({
      attributes: { name: 'Лира' },
      id: 'character-lira',
      label: 'Лира',
      refSlug: 'CH_LIRA_1',
    });
    const { updateEntityPerspective } = setupInfinityMock({
      entity,
      otherEntities: [lira],
      perspectiveStates: [
        perspectiveState({
          id: 'perspective-1',
          holderEntityId: 'character-lira',
          targetEntityId: 'character-tobias',
        }),
      ],
      profileFields: [],
    });

    render(
      <StoryEntityWikiScreen
        entityId="character-tobias"
        kindId="character"
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
        onOpenRelation={vi.fn()}
        projectId="project-1"
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Изменить перспективу…' }));
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Описание перспективы' }), {
      key: 'Escape',
    });

    expect(
      screen.queryByRole('textbox', { name: 'Описание перспективы' }),
    ).not.toBeInTheDocument();
    expect(updateEntityPerspective).not.toHaveBeenCalled();
  });
});

describe('StoryEntityWikiScreen "+ Перспектива" create dialog (Ф-perspectives-crud)', () => {
  it('creates a belief perspective, sending confidence and aboutAttribute, holder=current by default', async () => {
    const entity = storyCodexEntity({ attributes: { name: 'Тобиас' } });
    const lira = storyCodexEntity({
      attributes: { name: 'Лира' },
      id: 'character-lira',
      label: 'Лира',
      refSlug: 'CH_LIRA_1',
    });
    const { authorCharacterBelief } = setupInfinityMock({
      entity,
      otherEntities: [lira],
      profileFields: [],
    });

    render(
      <StoryEntityWikiScreen
        entityId="character-tobias"
        kindId="character"
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
        onOpenRelation={vi.fn()}
        projectId="project-1"
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Добавить перспективу' }));
    const dialog = await screen.findByRole('dialog', { name: 'Новая перспектива' });

    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Вид' }), {
      target: { value: 'belief' },
    });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Описание' }), {
      target: { value: 'он капитан корабля' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(authorCharacterBelief).toHaveBeenCalledWith({
        projectId: 'project-1',
        holderEntityId: 'character-tobias',
        targetEntityId: 'character-lira',
        summary: 'он капитан корабля',
        confidence: 0.6,
        aboutAttribute: null,
      });
    });
    expect(screen.queryByRole('dialog', { name: 'Новая перспектива' })).not.toBeInTheDocument();
  });

  it('creates a sentiment perspective with the reversed direction (other party sees the current entity)', async () => {
    const entity = storyCodexEntity({ attributes: { name: 'Тобиас' } });
    const lira = storyCodexEntity({
      attributes: { name: 'Лира' },
      id: 'character-lira',
      label: 'Лира',
      refSlug: 'CH_LIRA_1',
    });
    const { authorRelationPerspective } = setupInfinityMock({
      entity,
      otherEntities: [lira],
      profileFields: [],
    });

    render(
      <StoryEntityWikiScreen
        entityId="character-tobias"
        kindId="character"
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
        onOpenRelation={vi.fn()}
        projectId="project-1"
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Добавить перспективу' }));
    const dialog = await screen.findByRole('dialog', { name: 'Новая перспектива' });

    // Вид остаётся дефолтным (sentiment) — направление переключаем на «…видят текущую сущность».
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Направление' }), {
      target: { value: 'target' },
    });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Описание' }), {
      target: { value: 'Лира тепло относится к Тобиасу' },
    });
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Тепло' }), {
      target: { value: '2' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => {
      expect(authorRelationPerspective).toHaveBeenCalledWith({
        projectId: 'project-1',
        // direction='target' → other party (Лира) is the HOLDER, current entity (Тобиас) is the target.
        holderEntityId: 'character-lira',
        targetEntityId: 'character-tobias',
        summary: 'Лира тепло относится к Тобиасу',
        band: 2,
      });
    });
  });

  it('shows a validation error and keeps the dialog open when summary is blank', async () => {
    const entity = storyCodexEntity({ attributes: { name: 'Тобиас' } });
    const lira = storyCodexEntity({
      attributes: { name: 'Лира' },
      id: 'character-lira',
      label: 'Лира',
      refSlug: 'CH_LIRA_1',
    });
    const { authorRelationPerspective } = setupInfinityMock({
      entity,
      otherEntities: [lira],
      profileFields: [],
    });

    render(
      <StoryEntityWikiScreen
        entityId="character-tobias"
        kindId="character"
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
        onOpenRelation={vi.fn()}
        projectId="project-1"
      />,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Добавить перспективу' }));
    const dialog = await screen.findByRole('dialog', { name: 'Новая перспектива' });

    // summary остаётся пустым — SaveFooter диалога сам блокирует кнопку (disabled), сеть вообще не
    // должна быть вызвана (тот же паттерн, что и у RelationDraftDialog).
    expect(within(dialog).getByRole('button', { name: 'Сохранить' })).toBeDisabled();
    expect(authorRelationPerspective).not.toHaveBeenCalled();
  });
});

// Фикс «нажал Принять и ничего» (193a932f) для вики: экран подписан на applied-предложения
// соавтора, влияющие на его данные, и тихо перезагружает документ — без лоадера и без сброса
// открытых инлайн-редакторов.
describe('StoryEntityWikiScreen: тихая перезагрузка после apply соавтора', () => {
  beforeEach(() => {
    useCopilotPanelController.setState({ isOpen: false, prefill: null, appliedSeqByKind: {} });
  });

  function renderWiki(): void {
    render(
      <StoryEntityWikiScreen
        entityId="character-tobias"
        kindId="character"
        onBackToProject={vi.fn()}
        onOpenEntity={vi.fn()}
        onOpenProfileFields={vi.fn()}
        onOpenRelation={vi.fn()}
      />,
    );
  }

  it('обновляет документ после notify entity.patch, не мигая лоадером', async () => {
    const entity = storyCodexEntity({
      attributes: { name: 'Тобиас', goals: 'найти смелость' },
    });
    setupInfinityMock({
      entity,
      profileFields: [
        storyProfileField({ key: 'goals', label: 'Цели', storagePath: 'attributes.goals' }),
      ],
    });

    renderWiki();
    expect(await screen.findByText('найти смелость')).toBeInTheDocument();

    // Соавтор применил entity.patch: сервер уже хранит новое значение — мок отдаёт его со
    // ВТОРОГО вызова (новый массив, не мутация — готча React 19 setState-бэйлаута).
    const updated = storyCodexEntity({
      attributes: { name: 'Тобиас', goals: 'обрести уверенность' },
    });
    (
      window.infinity.storyCodex.listEntities as ReturnType<typeof vi.fn>
    ).mockResolvedValue([updated]);
    useCopilotPanelController.getState().notifyProposalApplied('entity.patch');

    expect(await screen.findByText('обрести уверенность')).toBeInTheDocument();
    // Экран не уходил в состояние загрузки — заголовок сущности оставался на месте.
    expect(screen.getByRole('heading', { level: 1, name: 'Тобиас' })).toBeInTheDocument();
  });

  it('не закрывает открытый инлайн-редактор при тихой перезагрузке', async () => {
    const entity = storyCodexEntity({
      attributes: { name: 'Тобиас', goals: 'найти смелость' },
    });
    setupInfinityMock({
      entity,
      profileFields: [
        storyProfileField({ key: 'goals', label: 'Цели', storagePath: 'attributes.goals' }),
      ],
    });

    renderWiki();
    fireEvent.click(await screen.findByRole('button', { name: 'Изменить «Цели»' }));
    const textarea = await screen.findByRole('textbox', { name: 'Цели' });
    fireEvent.change(textarea, { target: { value: 'черновик автора — не трогать' } });

    const listEntities = window.infinity.storyCodex.listEntities as ReturnType<typeof vi.fn>;
    useCopilotPanelController.getState().notifyProposalApplied('belief.author');

    await waitFor(() => {
      expect(listEntities).toHaveBeenCalledTimes(2);
    });
    // Редактор жив, черновик автора не затёрт тихой перезагрузкой.
    expect(screen.getByRole('textbox', { name: 'Цели' })).toHaveValue(
      'черновик автора — не трогать',
    );
  });

  it('не перезагружает документ после применения предложения чужого вида', async () => {
    const entity = storyCodexEntity({
      attributes: { name: 'Тобиас', goals: 'найти смелость' },
    });
    setupInfinityMock({
      entity,
      profileFields: [
        storyProfileField({ key: 'goals', label: 'Цели', storagePath: 'attributes.goals' }),
      ],
    });

    renderWiki();
    expect(await screen.findByText('найти смелость')).toBeInTheDocument();

    const listEntities = window.infinity.storyCodex.listEntities as ReturnType<typeof vi.fn>;
    useCopilotPanelController.getState().notifyProposalApplied('scene.patch');

    await waitFor(() => {
      expect(listEntities).toHaveBeenCalledTimes(1);
    });
  });
});
