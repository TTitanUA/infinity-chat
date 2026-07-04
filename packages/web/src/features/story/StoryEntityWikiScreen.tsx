import { useEffect, useMemo, useState, type JSX, type KeyboardEvent } from 'react';
import {
  Archive,
  ArrowLeft,
  Bot,
  BookOpen,
  Eye,
  EyeOff,
  Link2,
  Pencil,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Users,
} from 'lucide-react';
import { useUiStore } from '@app/state';
import type { IpcResponse } from '@shared/ipc';
import type { StoryInitiativeScale, StoryVoiceScale } from '@shared/story-character-agents';
import type { StoryAttributeVisibility } from '@shared/story-codex';
import type { StoryProfileFieldGroupDto } from '@shared/story-profile-field-groups';
import {
  Button,
  IconButton,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  TextInput,
} from '@shared/ui';
import { useCopilotPanelController } from './copilot/copilot-panel-controller';
import { RelationDraftDialog } from './story-codex-drawer-dialogs';
import {
  buildStoryCodexRelationSaveInput,
  createStoryCodexRelationDraft,
  type StoryCodexRelationDraft,
} from './story-codex-drawer-model';
import {
  characterGenderOptions,
  createAgentConfig,
  getProfileFieldSelectOptions,
} from './story-character-profile-model';
import type {
  CharacterAgent,
  CharacterAgentDraft,
  CharacterEntity,
  ProfileFieldSchema,
  StoryRelation,
} from './story-character-profile-model';
import type { PerspectiveState } from './story-character-perspectives-model';
import { describeStoryPerspectiveVerdict } from './story-character-perspectives-model';
import {
  buildEntityAttributePatch,
  buildEntityLeadPatch,
  buildStoryCodexToc,
  buildStoryEntityWikiDocument,
  describeStoryWikiInitiative,
  describeStoryWikiVoice,
  type StoryEntityWikiDocument,
  type StoryEntityWikiFieldSegment,
  type StoryEntityWikiLeadEditInput,
} from './story-entity-wiki-model';
import styles from './StoryEntityWikiScreen.module.css';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type LoadStatus = 'loading' | 'loaded' | 'template-required' | 'not-found' | 'error';
export type StoryWikiEntityKindId = 'character' | 'location' | 'faction' | 'rule' | 'quest';

// rule/quest исключены из связей/перспектив по дизайну (тематические сущности кодекса — это
// утверждения о сюжете, а не акторы; см. selectStoryNonThemeRelationRows,
// story-relation-candidates.ts) — их вики не грузит и не рендерит эти секции, как и агента
// (агент существует только у character).
const RELATIONAL_KIND_IDS: ReadonlySet<StoryWikiEntityKindId> = new Set([
  'character',
  'location',
  'faction',
]);

const NOT_FOUND_MESSAGE_BY_KIND: Record<StoryWikiEntityKindId, string> = {
  character: 'Персонаж не найден.',
  faction: 'Группа не найдена.',
  location: 'Локация не найдена.',
  quest: 'Линия не найдена.',
  rule: 'Факт канона не найден.',
};

const DISCUSS_NOUN_BY_KIND: Record<StoryWikiEntityKindId, string> = {
  character: 'персонажа',
  faction: 'группу',
  location: 'локацию',
  quest: 'линию истории',
  rule: 'факт канона',
};

type StoryEntityWikiScreenProps = {
  readonly entityId: string;
  readonly kindId: StoryWikiEntityKindId;
  readonly onBackToProject: () => Promise<void> | void;
  readonly onOpenEntity: (entityId: string, kindId: string) => Promise<void> | void;
  readonly onOpenProfileFields: () => Promise<void> | void;
  readonly onOpenRelation: (relationId: string) => void;
  readonly projectId: string;
};

/**
 * Wiki page for a codex entity (Ф3a character; Ф3c profile-сегменты; Ф0-снос классики — лид/агент/
 * архивация тоже инлайн; управление связями — клик по строке + «+ Связь»): единственная поверхность
 * редактирования character/location/faction — классические формы (`StoryCharacterScreen`/
 * `StoryGroupScreen`/`StoryLocationScreen`) снесены. Профиль, лид (имя/summary/возраст/пол/важность)
 * и агент персонажа редактируются инлайн на месте; связи кликабельны (ведут на существующий
 * `StoryRelationScreen` через onOpenRelation) и получают кнопку добавления, переиспользующую
 * `RelationDraftDialog` из StoryCodexDrawer; перспективы остаются read-only (управляются через
 * canon-связи и соавтора). TOC слева листает весь кодекс (все виды сущностей) — вики есть только для
 * character/location/faction, выбор прочего вида уходит на классический экран (канон/линии) через
 * onOpenEntity.
 */
export function StoryEntityWikiScreen({
  entityId,
  kindId,
  onBackToProject,
  onOpenEntity,
  onOpenProfileFields,
  onOpenRelation,
  projectId,
}: StoryEntityWikiScreenProps): JSX.Element {
  const [agent, setAgent] = useState<CharacterAgent | null>(null);
  const [agentSaveError, setAgentSaveError] = useState('');
  const [agentSaving, setAgentSaving] = useState(false);
  const [allEntities, setAllEntities] = useState<readonly CharacterEntity[]>([]);
  const [archiveError, setArchiveError] = useState('');
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [editingFieldKey, setEditingFieldKey] = useState<string | null>(null);
  const [entity, setEntity] = useState<CharacterEntity | null>(null);
  const [groups, setGroups] = useState<readonly StoryProfileFieldGroupDto[]>([]);
  const [isAgentEditing, setIsAgentEditing] = useState(false);
  const [isLeadEditing, setIsLeadEditing] = useState(false);
  const [leadSaveError, setLeadSaveError] = useState('');
  const [leadSaving, setLeadSaving] = useState(false);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [perspectiveStates, setPerspectiveStates] = useState<readonly PerspectiveState[]>([]);
  const [profileFields, setProfileFields] = useState<readonly ProfileFieldSchema[]>([]);
  const [project, setProject] = useState<StoryProject | null>(null);
  const [relationDraft, setRelationDraft] = useState<StoryCodexRelationDraft | null>(null);
  const [relationSaveError, setRelationSaveError] = useState('');
  const [relationSaving, setRelationSaving] = useState(false);
  const [relations, setRelations] = useState<readonly StoryRelation[]>([]);
  const [showEmptyFields, setShowEmptyFields] = useState(false);
  const [tocQuery, setTocQuery] = useState('');
  const openCopilotPanel = useCopilotPanelController((state) => state.open);

  useEffect(() => {
    let cancelled = false;

    async function loadWikiScreen(): Promise<void> {
      setLoadStatus('loading');
      setEditingFieldKey(null);
      setIsLeadEditing(false);
      setIsAgentEditing(false);
      setArchiveConfirmOpen(false);
      setArchiveError('');

      try {
        const loadedProject = await window.infinity.projects.get({ id: projectId });

        if (cancelled) {
          return;
        }

        if (!loadedProject || loadedProject.type !== 'interactive-story') {
          setLoadStatus('error');
          return;
        }

        const storySetup = loadedProject.storySetup ?? {
          draftMarkdown: '',
          setupPhase: 'template-pending',
          templateId: null,
        };

        if (storySetup.templateId === null) {
          setProject(loadedProject);
          setLoadStatus('template-required');
          return;
        }

        const isRelationalKind = RELATIONAL_KIND_IDS.has(kindId);
        const [loadedAllEntities, loadedRelations, loadedAgents, loadedProfileFields, loadedGroups] =
          await Promise.all([
            window.infinity.storyCodex.listEntities({ projectId, includeArchived: true }),
            // rule/quest исключены из связей по дизайну (RELATIONAL_KIND_IDS) — их вики не грузит
            // и не рендерит секцию связей.
            isRelationalKind
              ? window.infinity.storyCodex.listRelations({ projectId })
              : Promise.resolve([]),
            kindId === 'character'
              ? window.infinity.storyCharacterAgents.list({ projectId })
              : Promise.resolve([]),
            window.infinity.storyCodex.listProfileFields({ projectId, kindId }),
            // Ошибка канала групп — тот же общий error-путь экрана (единый Promise.all/catch ниже).
            window.infinity.storyCodex.listProfileFieldGroups({ projectId, kindId }),
          ]);

        if (cancelled) {
          return;
        }

        const loadedEntity =
          loadedAllEntities.find((candidate) => candidate.id === entityId) ?? null;

        // URL руками с чужим видом (например /story/locations/<id-персонажа>/wiki) не должен
        // рисовать кашу из полей чужого вида — тот же not-found, что и для несуществующего id.
        if (loadedEntity === null || loadedEntity.kindId !== kindId) {
          setProject(loadedProject);
          setAllEntities(loadedAllEntities);
          setLoadStatus('not-found');
          return;
        }

        // Перспективы имеют смысл только для акторов сцены (rule/quest — тематические сущности,
        // не акторы) — тот же RELATIONAL_KIND_IDS-гард, что и у связей выше.
        const loadedPerspectives = isRelationalKind
          ? await window.infinity.storyCodex.listEntityPerspectives({
              projectId,
              entityId: loadedEntity.id,
            })
          : [];

        if (cancelled) {
          return;
        }

        setAgent(loadedAgents.find((item) => item.entityId === loadedEntity.id) ?? null);
        setAllEntities(loadedAllEntities);
        setEntity(loadedEntity);
        setGroups(loadedGroups);
        setPerspectiveStates(loadedPerspectives);
        setProfileFields(loadedProfileFields);
        setProject(loadedProject);
        setRelations(loadedRelations);
        setShowEmptyFields(false);
        setLoadStatus('loaded');
      } catch {
        if (!cancelled) {
          setLoadStatus('error');
        }
      }
    }

    void loadWikiScreen();

    return () => {
      cancelled = true;
    };
  }, [entityId, kindId, projectId]);

  const document = useMemo(
    () =>
      entity === null
        ? null
        : buildStoryEntityWikiDocument({
            agent,
            entities: allEntities,
            entity,
            groups,
            perspectiveStates,
            profileFields,
            relations,
          }),
    [agent, allEntities, entity, groups, perspectiveStates, profileFields, relations],
  );

  const profileFieldsByKey = useMemo(
    () => new Map(profileFields.map((field) => [field.key, field])),
    [profileFields],
  );

  const toc = useMemo(() => buildStoryCodexToc(allEntities, tocQuery), [allEntities, tocQuery]);

  function handleBack(): void {
    void onBackToProject();
  }

  function handleTocSelect(selectedId: string, selectedKindId: string): void {
    // Маршрут (вики для character/location/faction, классический экран для остальных видов)
    // решает роутер — см. createCodexEntityNavigator в routes.tsx.
    if (selectedId === entityId) {
      return;
    }

    void onOpenEntity(selectedId, selectedKindId);
  }

  function handleDiscussWithCopilot(): void {
    const name = document?.lead.name ?? DISCUSS_NOUN_BY_KIND[kindId];

    openCopilotPanel({
      scope: { type: 'entity', id: entityId },
      threadTitle: `Обсудить: ${name}`,
      prompt: `Обсудим ${DISCUSS_NOUN_BY_KIND[kindId]} «${name}».`,
    });
  }

  function handleSegmentEditStart(fieldKey: string): void {
    // Лид-редактор и сегмент-редактор взаимоисключают друг друга (ТЗ Ф0): открытие одного
    // закрывает другой, иначе документ мог бы показать два редактора разом.
    setIsLeadEditing(false);
    setEditingFieldKey(fieldKey);
  }

  function handleSegmentEditCancel(): void {
    setEditingFieldKey(null);
  }

  async function handleSegmentSave(input: {
    readonly fieldKey: string;
    readonly value: string;
    readonly visibility: StoryAttributeVisibility;
  }): Promise<void> {
    if (entity === null) {
      return;
    }

    const patch = buildEntityAttributePatch({ entity, ...input });
    const updatedEntity = await window.infinity.storyCodex.updateEntity({
      projectId,
      id: entity.id,
      attributes: patch.attributes,
      attributeVisibility: patch.attributeVisibility,
    });

    applyUpdatedEntity(updatedEntity);
    setEditingFieldKey(null);
  }

  function applyUpdatedEntity(updatedEntity: CharacterEntity): void {
    setEntity(updatedEntity);
    setAllEntities((current) =>
      current.map((candidate) => (candidate.id === updatedEntity.id ? updatedEntity : candidate)),
    );
  }

  function handleLeadEditStart(): void {
    // Взаимоисключение с сегмент-редактором — см. комментарий в handleSegmentEditStart.
    setEditingFieldKey(null);
    setLeadSaveError('');
    setIsLeadEditing(true);
  }

  function handleLeadEditCancel(): void {
    setIsLeadEditing(false);
    setLeadSaveError('');
  }

  async function handleLeadSave(lead: StoryEntityWikiLeadEditInput): Promise<void> {
    if (entity === null || leadSaving) {
      return;
    }

    setLeadSaving(true);
    setLeadSaveError('');

    try {
      const patch = buildEntityLeadPatch({ entity, kindId, lead });
      const updatedEntity = await window.infinity.storyCodex.updateEntity({
        projectId,
        id: entity.id,
        attributes: patch.attributes,
        summary: patch.summary,
      });

      applyUpdatedEntity(updatedEntity);
      setIsLeadEditing(false);
    } catch (error) {
      setLeadSaveError(getWikiSaveErrorMessage(error, 'Не удалось сохранить шапку.'));
    } finally {
      setLeadSaving(false);
    }
  }

  function handleAgentEditStart(): void {
    setAgentSaveError('');
    setIsAgentEditing(true);
  }

  function handleAgentEditCancel(): void {
    setIsAgentEditing(false);
    setAgentSaveError('');
  }

  async function handleAgentSave(draft: CharacterAgentDraft): Promise<void> {
    if (entity === null || agentSaving) {
      return;
    }

    setAgentSaving(true);
    setAgentSaveError('');

    try {
      const updatedAgent = await window.infinity.storyCharacterAgents.update({
        projectId,
        entityId: entity.id,
        config: createAgentConfig(draft),
      });

      setAgent(updatedAgent);
      setIsAgentEditing(false);
    } catch (error) {
      setAgentSaveError(getWikiSaveErrorMessage(error, 'Не удалось сохранить агента.'));
    } finally {
      setAgentSaving(false);
    }
  }

  function handleArchiveRequest(): void {
    setArchiveError('');
    setArchiveConfirmOpen(true);
  }

  function handleArchiveCancel(): void {
    if (archiving) {
      return;
    }

    setArchiveConfirmOpen(false);
    setArchiveError('');
  }

  async function handleArchiveConfirm(): Promise<void> {
    if (entity === null || archiving) {
      return;
    }

    setArchiving(true);
    setArchiveError('');

    try {
      // Тот же канал, которым архивировала классика (DeleteCharacterDialog/DeleteLocationDialog/
      // DeleteGroupDialog) — единственный способ архивации сущности в приложении.
      await window.infinity.storyCodex.archiveEntity({ projectId, id: entity.id });

      setArchiveConfirmOpen(false);
      setArchiving(false);
      await onBackToProject();
    } catch (error) {
      setArchiving(false);
      setArchiveError(getWikiSaveErrorMessage(error, 'Не удалось архивировать сущность.'));
    }
  }

  function handleRelationCreateStart(): void {
    // source = текущая сущность страницы (ТЗ 2b) — createStoryCodexRelationDraft подбирает первую
    // ДРУГУЮ сущность из allEntities под target, чтобы форма не открылась с source===target.
    setRelationSaveError('');
    setRelationDraft(createStoryCodexRelationDraft(allEntities, entityId));
  }

  function handleRelationDraftCancel(): void {
    if (relationSaving) {
      return;
    }

    setRelationDraft(null);
    setRelationSaveError('');
  }

  function updateRelationDraft(patch: Partial<StoryCodexRelationDraft>): void {
    setRelationDraft((current) => (current === null ? current : { ...current, ...patch }));
  }

  async function handleRelationDraftSubmit(): Promise<void> {
    if (relationDraft === null || relationSaving) {
      return;
    }

    const saveInput = buildStoryCodexRelationSaveInput(projectId, relationDraft);

    if (saveInput === null) {
      setRelationSaveError('Заполните тип связи и выберите две разные сущности.');
      return;
    }

    setRelationSaving(true);
    setRelationSaveError('');

    try {
      // Диалог из вики создаёт только новые связи (redaction: editDraft приходит только из
      // StoryCodexDrawer) — saveInput.action всегда 'create' здесь, но проверяем явно, а не
      // полагаемся на закрытый список вызовов.
      if (saveInput.action === 'create') {
        await window.infinity.storyCodex.createRelation(saveInput.input);
      } else {
        await window.infinity.storyCodex.updateRelation(saveInput.input);
      }

      // Перезагружаем связи тем же каналом, которым грузит основной эффект экрана — секция «Связи»
      // должна показать новую связь без ручного F5 (ТЗ 2b).
      const reloadedRelations = await window.infinity.storyCodex.listRelations({ projectId });

      setRelations(reloadedRelations);
      setRelationDraft(null);
    } catch (error) {
      setRelationSaveError(getWikiSaveErrorMessage(error, 'Не удалось сохранить связь.'));
    } finally {
      setRelationSaving(false);
    }
  }

  return (
    <section aria-labelledby="story-entity-wiki-title" className={styles.screen}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <BookOpen size={16} aria-hidden="true" />
            Story codex
          </span>
          <h1 id="story-entity-wiki-title">{document?.lead.name ?? 'Вики'}</h1>
          <p>{project?.title ?? 'Вики кодекса'}</p>
        </div>
        <div className={styles.actions}>
          <IconButton label="Назад к пульту" onClick={handleBack}>
            <ArrowLeft size={17} aria-hidden="true" />
          </IconButton>
          <Button onClick={handleDiscussWithCopilot}>
            <Sparkles size={16} aria-hidden="true" />
            Обсудить с соавтором
          </Button>
          <IconButton label="Поля профиля" onClick={() => void onOpenProfileFields()}>
            <SlidersHorizontal size={17} aria-hidden="true" />
          </IconButton>
          <IconButton
            disabled={entity === null || archiving}
            label="Архивировать"
            onClick={handleArchiveRequest}
            tone="danger"
          >
            <Archive size={17} aria-hidden="true" />
          </IconButton>
        </div>
      </header>

      {renderContent()}

      {archiveConfirmOpen ? (
        <ModalBackdrop>
          <ModalDialog labelledBy="story-entity-wiki-archive-title">
            <ModalHeader
              closeLabel="Закрыть"
              onClose={handleArchiveCancel}
              title="Архивировать сущность?"
              titleId="story-entity-wiki-archive-title"
            />
            <ModalBody>
              <p>
                Сущность <strong>{document?.lead.name ?? 'Без имени'}</strong> уедет в архив;
                вернуть можно из архива на пульте.
              </p>
              {archiveError.length > 0 ? (
                <p className={styles.saveError} role="alert">
                  {archiveError}
                </p>
              ) : null}
            </ModalBody>
            <ModalFooter>
              <Button disabled={archiving} onClick={handleArchiveCancel} variant="ghost">
                Отмена
              </Button>
              <Button disabled={archiving} onClick={() => void handleArchiveConfirm()} variant="primary">
                <Archive size={16} aria-hidden="true" />
                {archiving ? 'Архивирую...' : 'Архивировать'}
              </Button>
            </ModalFooter>
          </ModalDialog>
        </ModalBackdrop>
      ) : null}

      {relationDraft !== null ? (
        <>
          <RelationDraftDialog
            characters={allEntities}
            draft={relationDraft}
            isPending={relationSaving}
            onCancel={handleRelationDraftCancel}
            onChange={updateRelationDraft}
            onSubmit={(event) => {
              event.preventDefault();
              void handleRelationDraftSubmit();
            }}
          />
          {relationSaveError.length > 0 ? (
            // RelationDraftDialog (переиспользуемая форма из StoryCodexDrawer) не несёт своего
            // error-слота — там ошибка уходит в общий toolbar-баннер драйвера, которого у вики нет.
            // Показываем поверх модала тем же тревожным стилем, что и остальные ошибки экрана.
            <p className={styles.saveError} role="alert">
              {relationSaveError}
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  );

  function renderContent(): JSX.Element {
    if (loadStatus === 'loading') {
      return <p className={styles.message}>Загружаем вики...</p>;
    }

    if (loadStatus === 'template-required') {
      return <p className={styles.message}>Сначала выберите шаблон истории.</p>;
    }

    if (loadStatus === 'not-found') {
      return <p className={styles.message}>{NOT_FOUND_MESSAGE_BY_KIND[kindId]}</p>;
    }

    if (loadStatus === 'error' || document === null) {
      return <p className={styles.message}>Не удалось открыть вики.</p>;
    }

    return (
      <div className={styles.codex}>
        <StoryCodexTocPanel
          activeEntityId={entityId}
          onQueryChange={setTocQuery}
          onSelect={handleTocSelect}
          query={tocQuery}
          toc={toc}
        />
        <StoryEntityWikiDocumentView
          agent={agent}
          agentSaveError={agentSaveError}
          agentSaving={agentSaving}
          document={document}
          editingFieldKey={editingFieldKey}
          isAgentEditing={isAgentEditing}
          isLeadEditing={isLeadEditing}
          leadSaveError={leadSaveError}
          leadSaving={leadSaving}
          onAgentEditCancel={handleAgentEditCancel}
          onAgentEditStart={handleAgentEditStart}
          onAgentSave={handleAgentSave}
          onLeadEditCancel={handleLeadEditCancel}
          onLeadEditStart={handleLeadEditStart}
          onLeadSave={handleLeadSave}
          onOpenRelation={onOpenRelation}
          onRelationCreateStart={handleRelationCreateStart}
          onSegmentEditCancel={handleSegmentEditCancel}
          onSegmentEditStart={handleSegmentEditStart}
          onSegmentSave={handleSegmentSave}
          onShowEmptyFieldsChange={setShowEmptyFields}
          profileFieldsByKey={profileFieldsByKey}
          showEmptyFields={showEmptyFields}
        />
      </div>
    );
  }
}

/* ------------------------------------------------------------------ */
/* Оглавление кодекса                                                  */
/* ------------------------------------------------------------------ */

export function StoryCodexTocPanel({
  activeEntityId,
  onQueryChange,
  onSelect,
  query,
  toc,
}: {
  readonly activeEntityId: string;
  readonly onQueryChange: (value: string) => void;
  readonly onSelect: (entityId: string, kindId: string) => void;
  readonly query: string;
  readonly toc: ReturnType<typeof buildStoryCodexToc>;
}): JSX.Element {
  const openOverlay = useUiStore((state) => state.openOverlay);

  return (
    <nav aria-label="Оглавление кодекса" className={styles.toc}>
      <div className={styles.tocSearch}>
        <TextInput
          aria-label="Поиск по кодексу"
          name="codex-wiki-search"
          onChange={(event) => onQueryChange(event.currentTarget.value)}
          placeholder="Поиск по кодексу…"
          value={query}
        />
        <IconButton
          // Ф0-снос классики: единственный оставшийся вход ручного создания сущности (карандаш-
          // роут манульного создания снесён вместе с канвасом в 944f007e — там она стояла на карте,
          // «остаётся в классических экранах», которые тоже теперь снесены). Открывает тот же
          // StoryCodexDrawer, что и «Кодекс истории» из чат-сессии — GlobalOverlayHost теперь
          // рендерит его и вне chat scope (резолвит projectId из /projects/:id пути).
          label="Создать сущность"
          onClick={() => openOverlay('storyCodex')}
        >
          <Plus aria-hidden="true" size={16} />
        </IconButton>
      </div>
      {toc.length === 0 ? (
        <p className={styles.tocEmpty}>Ничего не найдено.</p>
      ) : (
        toc.map((group) => (
          <div className={styles.tocGroupBlock} key={group.kindId}>
            <span className={styles.tocGroup}>
              {group.label} · {group.items.length}
            </span>
            {group.items.map((item) => (
              <button
                aria-current={item.id === activeEntityId ? 'page' : undefined}
                className={
                  item.id === activeEntityId
                    ? `${styles.tocItem} ${styles.tocItemActive}`
                    : styles.tocItem
                }
                key={item.id}
                onClick={() => onSelect(item.id, group.kindId)}
                type="button"
              >
                {item.label}
              </button>
            ))}
          </div>
        ))
      )}
    </nav>
  );
}

/* ------------------------------------------------------------------ */
/* Документ                                                            */
/* ------------------------------------------------------------------ */

export type StoryEntityWikiSegmentSaveInput = {
  readonly fieldKey: string;
  readonly value: string;
  readonly visibility: StoryAttributeVisibility;
};

export function StoryEntityWikiDocumentView({
  agent,
  agentSaveError,
  agentSaving,
  document,
  editingFieldKey,
  isAgentEditing,
  isLeadEditing,
  leadSaveError,
  leadSaving,
  onAgentEditCancel,
  onAgentEditStart,
  onAgentSave,
  onLeadEditCancel,
  onLeadEditStart,
  onLeadSave,
  onOpenRelation,
  onRelationCreateStart,
  onSegmentEditCancel,
  onSegmentEditStart,
  onSegmentSave,
  onShowEmptyFieldsChange,
  profileFieldsByKey,
  showEmptyFields,
}: {
  readonly agent: CharacterAgent | null;
  readonly agentSaveError: string;
  readonly agentSaving: boolean;
  readonly document: StoryEntityWikiDocument;
  readonly editingFieldKey: string | null;
  readonly isAgentEditing: boolean;
  readonly isLeadEditing: boolean;
  readonly leadSaveError: string;
  readonly leadSaving: boolean;
  readonly onAgentEditCancel: () => void;
  readonly onAgentEditStart: () => void;
  readonly onAgentSave: (draft: CharacterAgentDraft) => Promise<void>;
  readonly onLeadEditCancel: () => void;
  readonly onLeadEditStart: () => void;
  readonly onLeadSave: (lead: StoryEntityWikiLeadEditInput) => Promise<void>;
  readonly onOpenRelation: (relationId: string) => void;
  readonly onRelationCreateStart: () => void;
  readonly onSegmentEditCancel: () => void;
  readonly onSegmentEditStart: (fieldKey: string) => void;
  readonly onSegmentSave: (input: StoryEntityWikiSegmentSaveInput) => Promise<void>;
  readonly onShowEmptyFieldsChange: (value: boolean) => void;
  readonly profileFieldsByKey: ReadonlyMap<string, ProfileFieldSchema>;
  readonly showEmptyFields: boolean;
}): JSX.Element {
  const { agent: documentAgent, kindId, lead, perspectives, relations, sections, stats } = document;
  const hiddenCount = stats.total - stats.filled;
  const isCharacter = kindId === 'character';
  // Те же три вида, что RELATIONAL_KIND_IDS несёт на уровне экрана (rule/quest — тематические
  // сущности кодекса, не акторы; для них секции связей нет вовсе, документ.relations там всегда []).
  const isRelationalKind = kindId === 'character' || kindId === 'location' || kindId === 'faction';

  return (
    <article className={styles.doc}>
      {isLeadEditing ? (
        <StoryWikiLeadEditor
          kindId={kindId}
          lead={lead}
          onCancel={onLeadEditCancel}
          onSave={onLeadSave}
          saveError={leadSaveError}
          saving={leadSaving}
        />
      ) : (
        <p className={styles.docLead}>
          <IconButton
            className={styles.leadEditButton}
            label="Изменить шапку"
            onClick={onLeadEditStart}
          >
            <Pencil aria-hidden="true" size={14} />
          </IconButton>
          {lead.summary.length > 0 ? lead.summary : 'Описание пока не задано.'}{' '}
          {lead.age.length > 0 ? (
            <span className={styles.seg} title="Возраст">
              {lead.age}
            </span>
          ) : null}{' '}
          {isCharacter ? <span>Важность {lead.importance}/5</span> : null}
          {lead.gender.length > 0 ? <span> · {lead.gender}</span> : null}
        </p>
      )}

      {stats.total > 0 ? (
        <div className={styles.fieldsNote}>
          <span>
            {stats.total} атрибутов, заполнено {stats.filled}
          </span>
          {hiddenCount > 0 ? (
            <button
              className={styles.chip}
              onClick={() => onShowEmptyFieldsChange(!showEmptyFields)}
              type="button"
            >
              {showEmptyFields ? 'Скрыть пустые' : `Показать пустые (${hiddenCount})`}
            </button>
          ) : null}
        </div>
      ) : null}

      {sections.map((section) => {
        const visibleSegments = showEmptyFields
          ? section.segments
          : section.segments.filter((segment) => !segment.isEmpty);

        if (visibleSegments.length === 0) {
          return null;
        }

        return (
          <section className={styles.docSection} key={section.groupKey}>
            <h2 className={styles.docH}>{section.label}</h2>
            <p className={styles.docText}>
              {visibleSegments.map((segment) =>
                editingFieldKey === segment.fieldKey ? (
                  <StoryWikiSegmentEditor
                    field={profileFieldsByKey.get(segment.fieldKey)}
                    key={segment.fieldKey}
                    onCancel={onSegmentEditCancel}
                    onSave={onSegmentSave}
                    segment={segment}
                  />
                ) : (
                  <StoryWikiSegment
                    key={segment.fieldKey}
                    onEditStart={onSegmentEditStart}
                    segment={segment}
                  />
                ),
              )}
            </p>
          </section>
        );
      })}

      {isRelationalKind ? (
        <section className={styles.docSection}>
          <h2 className={styles.docH}>
            <Link2 aria-hidden="true" size={14} />
            Связи · {relations.length}
            <IconButton
              className={styles.relCreateButton}
              label="Добавить связь"
              onClick={onRelationCreateStart}
            >
              <Plus aria-hidden="true" size={14} />
            </IconButton>
          </h2>
          {relations.length === 0 ? (
            <p className={styles.muted}>Связей пока нет.</p>
          ) : (
            <ul className={styles.relList}>
              {relations.map((row) => (
                <li key={row.id}>
                  <button
                    aria-label={`Открыть связь с «${row.otherLabel}»`}
                    className={styles.relRow}
                    onClick={() => onOpenRelation(row.id)}
                    type="button"
                  >
                    <span className={styles.relName}>{row.otherLabel}</span>
                    <span>
                      {row.direction === 'outgoing' ? '→' : '←'} {row.relationType}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {perspectives.asTarget.length > 0 || (isCharacter && perspectives.asHolder.length > 0) ? (
        <section className={styles.docSection}>
          <h2 className={styles.docH}>
            <Users aria-hidden="true" size={14} />
            Перспективы
          </h2>
          <div className={isCharacter ? styles.perspGrid : undefined}>
            <StoryWikiPerspectiveColumn groups={perspectives.asTarget} title="Как его видят" />
            {isCharacter ? (
              <StoryWikiPerspectiveColumn groups={perspectives.asHolder} title="Как он видит" />
            ) : null}
          </div>
        </section>
      ) : null}

      {isCharacter ? (
        <StoryWikiAgentSection
          agent={agent}
          documentAgent={documentAgent}
          isEditing={isAgentEditing}
          onEditCancel={onAgentEditCancel}
          onEditStart={onAgentEditStart}
          onSave={onAgentSave}
          saveError={agentSaveError}
          saving={agentSaving}
        />
      ) : null}
    </article>
  );
}

/** Секция «Агент в сцене» (Ф0-снос классики): показывается для character ВСЕГДА (не только когда
 * агент включён) — иначе включить агента с нуля можно было бы только через снесённую классическую
 * форму. Три состояния: редактор поверх секции; включённый агент — прежний read-only рендер (из
 * document.agent, который остаётся null при disabled/отсутствии — не меняем его контракт, читаем
 * enabled/displayName и т.п. из сырого CharacterAgent для решения "что показывать"); выключенный
 * или ещё не заведённый агент — плашка с кнопкой настройки. */
function StoryWikiAgentSection({
  agent,
  documentAgent,
  isEditing,
  onEditCancel,
  onEditStart,
  onSave,
  saveError,
  saving,
}: {
  readonly agent: CharacterAgent | null;
  readonly documentAgent: StoryEntityWikiDocument['agent'];
  readonly isEditing: boolean;
  readonly onEditCancel: () => void;
  readonly onEditStart: () => void;
  readonly onSave: (draft: CharacterAgentDraft) => Promise<void>;
  readonly saveError: string;
  readonly saving: boolean;
}): JSX.Element {
  if (isEditing) {
    return (
      <section className={styles.docSection}>
        <h2 className={styles.docH}>
          <Bot aria-hidden="true" size={14} />
          Агент в сцене
        </h2>
        <StoryWikiAgentEditor
          agent={agent}
          onCancel={onEditCancel}
          onSave={onSave}
          saveError={saveError}
          saving={saving}
        />
      </section>
    );
  }

  if (documentAgent !== null) {
    return (
      <section className={styles.docSection}>
        <h2 className={styles.docH}>
          <Bot aria-hidden="true" size={14} />
          Агент в сцене
          <IconButton className={styles.agentEditButton} label="Изменить агента" onClick={onEditStart}>
            <Pencil aria-hidden="true" size={14} />
          </IconButton>
        </h2>
        <p className={styles.agentLine}>
          <span>инициатива: {describeStoryWikiInitiative(documentAgent.initiative)}</span>
          <span>реплики: {describeStoryWikiVoice(documentAgent.voice)}</span>
        </p>
        {documentAgent.goals.length > 0 ? (
          <p className={styles.docText}>
            <strong>Цели: </strong>
            {documentAgent.goals.join('; ')}
          </p>
        ) : null}
        {documentAgent.boundaries.length > 0 ? (
          <p className={styles.docText}>
            <strong>Ограничения: </strong>
            {documentAgent.boundaries.join('; ')}
          </p>
        ) : null}
      </section>
    );
  }

  return (
    <section className={styles.docSection}>
      <h2 className={styles.docH}>
        <Bot aria-hidden="true" size={14} />
        Агент в сцене
      </h2>
      <p className={styles.muted}>Агент выключен.</p>
      <Button onClick={onEditStart}>
        <Pencil aria-hidden="true" size={14} />
        Настроить агента
      </Button>
    </section>
  );
}

/** Сегмент как кнопка (не span): визуально идентичен прежнему тексту (та же .seg-разметка), но
 * кликабелен — открывает редактор на своём месте. Незаполненный сегмент — тот же "+ добавить…",
 * просто кликабельный (это и есть создание значения поля). */
function StoryWikiSegment({
  onEditStart,
  segment,
}: {
  readonly onEditStart: (fieldKey: string) => void;
  readonly segment: StoryEntityWikiFieldSegment;
}): JSX.Element {
  const className = segment.isEmpty ? `${styles.seg} ${styles.segEmpty}` : styles.seg;
  const title = `${segment.label} · ${segment.visibility === 'private' ? 'приватно' : 'публично'}`;

  return (
    <button
      aria-label={`Изменить «${segment.label}»`}
      className={`${className} ${styles.segButton}`}
      data-visibility={segment.visibility}
      onClick={() => onEditStart(segment.fieldKey)}
      title={title}
      type="button"
    >
      {segment.visibility === 'private' ? (
        <EyeOff aria-hidden="true" className={styles.privMark} size={13} />
      ) : null}
      <span className={styles.segLabel}>{segment.label}</span>{' '}
      {segment.isEmpty ? '+ добавить…' : segment.text}
    </button>
  );
}

/** Инлайн-редактор сегмента (Ф3c): рендерится вместо `StoryWikiSegment` на месте сегмента внутри
 * потока секции, пока `editingFieldKey` экрана указывает на этот сегмент. Локальный state
 * value/visibility стартует со значений сегмента; сохранение зовёт `onSave` и на reject показывает
 * ошибку, оставляя редактор открытым — закрывает его только родитель (экран), сменив
 * editingFieldKey после успешного resolve. */
function StoryWikiSegmentEditor({
  field,
  onCancel,
  onSave,
  segment,
}: {
  readonly field: ProfileFieldSchema | undefined;
  readonly onCancel: () => void;
  readonly onSave: (input: StoryEntityWikiSegmentSaveInput) => Promise<void>;
  readonly segment: StoryEntityWikiFieldSegment;
}): JSX.Element {
  const [errorMessage, setErrorMessage] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [value, setValue] = useState(segment.text);
  const [visibility, setVisibility] = useState<StoryAttributeVisibility>(segment.visibility);
  const isPrivate = visibility === 'private';
  const selectOptions = field === undefined ? [] : getProfileFieldSelectOptions(field);
  const isSelectField = field?.fieldType === 'select' && selectOptions.length > 0;

  async function handleSave(): Promise<void> {
    if (isSaving) {
      return;
    }

    setIsSaving(true);
    setErrorMessage('');

    try {
      await onSave({ fieldKey: segment.fieldKey, value, visibility });
    } catch (error) {
      setIsSaving(false);
      setErrorMessage(getWikiSaveErrorMessage(error, 'Не удалось сохранить поле.'));
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLSpanElement>): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
      return;
    }

    if (event.key === 'Enter' && event.ctrlKey) {
      event.preventDefault();
      void handleSave();
    }
  }

  return (
    <span className={styles.segEditor} onKeyDown={handleKeyDown}>
      <span className={styles.segEditorHeader}>
        <span className={styles.segLabel}>{segment.label}</span>
        <button
          aria-label={
            isPrivate
              ? `Поле «${segment.label}» приватно: другие не видят его, пока не узнают по сюжету`
              : `Поле «${segment.label}» публично: видно всем присутствующим`
          }
          aria-pressed={isPrivate}
          className={styles.segEditorVisibility}
          data-visibility={visibility}
          disabled={isSaving}
          onClick={() => setVisibility(isPrivate ? 'public' : 'private')}
          type="button"
        >
          {isPrivate ? <EyeOff size={13} aria-hidden="true" /> : <Eye size={13} aria-hidden="true" />}
          {isPrivate ? 'Приватно' : 'Публично'}
        </button>
      </span>
      {isSelectField ? (
        <select
          aria-label={segment.label}
          // Автофокус обязателен, не косметика: сегмент-кнопка исчезает из DOM при открытии
          // редактора, фокус падает на body — Escape/Ctrl+Enter (onKeyDown на контейнере) без
          // фокуса внутри редактора не сработали бы вовсе.
          autoFocus
          className={styles.segEditorControl}
          disabled={isSaving}
          onChange={(event) => setValue(event.currentTarget.value)}
          value={value}
        >
          {field?.isRequired === true ? null : <option value="">Не задано</option>}
          {selectOptions.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : (
        <textarea
          aria-label={segment.label}
          // См. комментарий у select: без автофокуса горячие клавиши редактора мертвы.
          autoFocus
          className={styles.segEditorControl}
          disabled={isSaving}
          onChange={(event) => setValue(event.currentTarget.value)}
          rows={3}
          value={value}
        />
      )}
      {errorMessage.length > 0 ? (
        <span className={styles.segEditorError} role="alert">
          {errorMessage}
        </span>
      ) : null}
      <span className={styles.segEditorActions}>
        <Button disabled={isSaving} onClick={() => void handleSave()} variant="primary">
          Сохранить
        </Button>
        <Button disabled={isSaving} onClick={onCancel} variant="ghost">
          Отмена
        </Button>
      </span>
    </span>
  );
}

function getWikiSaveErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }

  return fallback;
}

/** Инлайн-редактор шапки (лида) вики (Ф0-снос классики): компактная форма на месте лида, по стилю
 * сегмент-редактора (та же Escape/Ctrl+Enter готча — автофокус обязателен, иначе горячие клавиши
 * мертвы, DOM-узел с формой заменяет узел с текстом). Character несёт возраст/пол/важность, прочие
 * виды — только имя/описание (как классические StoryLocationScreen/StoryGroupScreen). Селект
 * видимости сущности снесён вместе с entity-visibility. */
function StoryWikiLeadEditor({
  kindId,
  lead,
  onCancel,
  onSave,
  saveError,
  saving,
}: {
  readonly kindId: string;
  readonly lead: StoryEntityWikiDocument['lead'];
  readonly onCancel: () => void;
  readonly onSave: (input: StoryEntityWikiLeadEditInput) => Promise<void>;
  readonly saveError: string;
  readonly saving: boolean;
}): JSX.Element {
  const isCharacter = kindId === 'character';
  const [age, setAge] = useState(lead.age);
  const [gender, setGender] = useState(lead.gender);
  const [importance, setImportance] = useState(String(lead.importance));
  const [name, setName] = useState(lead.name);
  const [summary, setSummary] = useState(lead.summary);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
      return;
    }

    if (event.key === 'Enter' && event.ctrlKey) {
      event.preventDefault();
      void onSave({ age, gender, importance, name, summary });
    }
  }

  return (
    <div className={styles.leadEditor} onKeyDown={handleKeyDown}>
      <div className={styles.leadEditorGrid}>
        <label className={styles.leadEditorField}>
          <span>Имя</span>
          <TextInput
            aria-label="Имя"
            // Автофокус обязателен (см. готчу у StoryWikiSegmentEditor) — узел формы заменяет узел
            // текста лида, фокус без autoFocus упал бы на body, и Escape/Ctrl+Enter не сработали бы.
            autoFocus
            disabled={saving}
            onChange={(event) => setName(event.currentTarget.value)}
            value={name}
          />
        </label>
        {isCharacter ? (
          <>
            <label className={styles.leadEditorField}>
              <span>Возраст</span>
              <TextInput
                aria-label="Возраст"
                disabled={saving}
                onChange={(event) => setAge(event.currentTarget.value)}
                value={age}
              />
            </label>
            <label className={styles.leadEditorField}>
              <span>Пол</span>
              <select
                aria-label="Пол"
                disabled={saving}
                onChange={(event) => setGender(event.currentTarget.value)}
                value={gender}
              >
                <option value="">Не задано</option>
                {characterGenderOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.leadEditorField}>
              <span>Важность</span>
              <TextInput
                aria-label="Важность"
                disabled={saving}
                max={5}
                min={0}
                onChange={(event) => setImportance(event.currentTarget.value)}
                type="number"
                value={importance}
              />
            </label>
          </>
        ) : null}
      </div>
      <label className={styles.leadEditorField}>
        <span>Описание</span>
        <textarea
          aria-label="Описание"
          className={styles.leadEditorControl}
          disabled={saving}
          onChange={(event) => setSummary(event.currentTarget.value)}
          rows={3}
          value={summary}
        />
      </label>
      {saveError.length > 0 ? (
        <span className={styles.segEditorError} role="alert">
          {saveError}
        </span>
      ) : null}
      <span className={styles.segEditorActions}>
        <Button
          disabled={saving}
          onClick={() => void onSave({ age, gender, importance, name, summary })}
          variant="primary"
        >
          Сохранить
        </Button>
        <Button disabled={saving} onClick={onCancel} variant="ghost">
          Отмена
        </Button>
      </span>
    </div>
  );
}

/** Инлайн-редактор агента персонажа (Ф0-снос классики): та же Escape/Ctrl+Enter готча, что и у
 * лид-редактора. Стартует от текущего agent (null/disabled даёт пустой черновик с enabled=false —
 * «настроить агента с нуля»), initial displayName для нового агента — имя персонажа (как классика
 * делала в createCharacterForm). */
function StoryWikiAgentEditor({
  agent,
  onCancel,
  onSave,
  saveError,
  saving,
}: {
  readonly agent: CharacterAgent | null;
  readonly onCancel: () => void;
  readonly onSave: (draft: CharacterAgentDraft) => Promise<void>;
  readonly saveError: string;
  readonly saving: boolean;
}): JSX.Element {
  const [boundariesText, setBoundariesText] = useState((agent?.boundaries ?? []).join('\n'));
  const [displayName, setDisplayName] = useState(agent?.displayName ?? '');
  const [enabled, setEnabled] = useState(agent?.enabled ?? false);
  const [goalsText, setGoalsText] = useState((agent?.goals ?? []).join('\n'));
  const [initiative, setInitiative] = useState<StoryInitiativeScale>(agent?.initiative ?? 'med');
  const [voice, setVoice] = useState<StoryVoiceScale>(agent?.voice ?? 'natural');

  function buildDraft(): CharacterAgentDraft {
    return { boundariesText, displayName, enabled, goalsText, initiative, voice };
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
      return;
    }

    if (event.key === 'Enter' && event.ctrlKey) {
      event.preventDefault();
      void onSave(buildDraft());
    }
  }

  return (
    <div className={styles.leadEditor} onKeyDown={handleKeyDown}>
      <label className={styles.checkField}>
        <input
          aria-label="Агент активен"
          autoFocus
          checked={enabled}
          disabled={saving}
          onChange={(event) => setEnabled(event.currentTarget.checked)}
          type="checkbox"
        />
        <span>Агент активен</span>
      </label>
      <label className={styles.leadEditorField}>
        <span>Отображаемое имя</span>
        <TextInput
          aria-label="Отображаемое имя агента"
          disabled={saving}
          onChange={(event) => setDisplayName(event.currentTarget.value)}
          value={displayName}
        />
      </label>
      <div className={styles.leadEditorGrid}>
        <label className={styles.leadEditorField}>
          <span>Инициатива в сцене</span>
          <select
            aria-label="Инициатива агента в сцене"
            disabled={saving}
            onChange={(event) => setInitiative(event.currentTarget.value as StoryInitiativeScale)}
            value={initiative}
          >
            <option value="low">{describeStoryWikiInitiative('low')}</option>
            <option value="med">{describeStoryWikiInitiative('med')}</option>
            <option value="high">{describeStoryWikiInitiative('high')}</option>
          </select>
        </label>
        <label className={styles.leadEditorField}>
          <span>Многословность реплик</span>
          <select
            aria-label="Многословность реплик агента"
            disabled={saving}
            onChange={(event) => setVoice(event.currentTarget.value as StoryVoiceScale)}
            value={voice}
          >
            <option value="terse">{describeStoryWikiVoice('terse')}</option>
            <option value="natural">{describeStoryWikiVoice('natural')}</option>
            <option value="verbose">{describeStoryWikiVoice('verbose')}</option>
          </select>
        </label>
      </div>
      <label className={styles.leadEditorField}>
        <span>Цели агента</span>
        <textarea
          aria-label="Цели агента"
          className={styles.leadEditorControl}
          disabled={saving}
          onChange={(event) => setGoalsText(event.currentTarget.value)}
          rows={3}
          value={goalsText}
        />
      </label>
      <label className={styles.leadEditorField}>
        <span>Ограничения агента</span>
        <textarea
          aria-label="Ограничения агента"
          className={styles.leadEditorControl}
          disabled={saving}
          onChange={(event) => setBoundariesText(event.currentTarget.value)}
          rows={3}
          value={boundariesText}
        />
      </label>
      {saveError.length > 0 ? (
        <span className={styles.segEditorError} role="alert">
          {saveError}
        </span>
      ) : null}
      <span className={styles.segEditorActions}>
        <Button disabled={saving} onClick={() => void onSave(buildDraft())} variant="primary">
          Сохранить
        </Button>
        <Button disabled={saving} onClick={onCancel} variant="ghost">
          Отмена
        </Button>
      </span>
    </div>
  );
}

function StoryWikiPerspectiveColumn({
  groups,
  title,
}: {
  readonly groups: StoryEntityWikiDocument['perspectives']['asTarget'];
  readonly title: string;
}): JSX.Element {
  return (
    <div>
      <h3 className={styles.perspTitle}>{title}</h3>
      {groups.length === 0 ? (
        <p className={styles.muted}>Пока ничего не сформировано.</p>
      ) : (
        groups.map((group) => (
          <div className={styles.perspGroup} key={group.entityId}>
            <span className={styles.perspWho}>{group.label}</span>
            {group.entries.map((entryItem) => (
              <p className={styles.perspCard} key={entryItem.stateId}>
                <span className={styles.perspKind}>{entryItem.kind}</span>
                {entryItem.verdict === 'unlinked' ? null : (
                  <span className={styles.perspVerdict} data-verdict={entryItem.verdict}>
                    {describeStoryPerspectiveVerdict(entryItem.verdict)}
                  </span>
                )}
                <br />
                <span className={styles.muted}>{entryItem.summary}</span>
              </p>
            ))}
          </div>
        ))
      )}
    </div>
  );
}
