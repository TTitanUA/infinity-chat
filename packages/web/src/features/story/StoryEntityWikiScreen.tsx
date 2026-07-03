import { useEffect, useMemo, useState, type JSX, type KeyboardEvent } from 'react';
import {
  ArrowLeft,
  Bot,
  BookOpen,
  Eye,
  EyeOff,
  Link2,
  SlidersHorizontal,
  Sparkles,
  Users,
} from 'lucide-react';
import type { IpcResponse } from '@shared/ipc';
import type { StoryAttributeVisibility } from '@shared/story-codex';
import { Button, IconButton, TextInput } from '@shared/ui';
import { useCopilotPanelController } from './copilot/copilot-panel-controller';
import { getProfileFieldSelectOptions } from './story-character-profile-model';
import type {
  CharacterAgent,
  CharacterEntity,
  ProfileFieldSchema,
} from './story-character-profile-model';
import type { StoryRelation } from './story-character-screen-model';
import type { PerspectiveState } from './story-character-perspectives-model';
import { describeStoryPerspectiveVerdict } from './story-character-perspectives-model';
import {
  buildEntityAttributePatch,
  buildStoryCodexToc,
  buildStoryEntityWikiDocument,
  describeStoryWikiInitiative,
  describeStoryWikiVoice,
  type StoryEntityWikiDocument,
  type StoryEntityWikiFieldSegment,
} from './story-entity-wiki-model';
import styles from './StoryEntityWikiScreen.module.css';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type LoadStatus = 'loading' | 'loaded' | 'template-required' | 'not-found' | 'error';
export type StoryWikiEntityKindId = 'character' | 'location' | 'faction';

const NOT_FOUND_MESSAGE_BY_KIND: Record<StoryWikiEntityKindId, string> = {
  character: 'Персонаж не найден.',
  faction: 'Группа не найдена.',
  location: 'Локация не найдена.',
};

const DISCUSS_NOUN_BY_KIND: Record<StoryWikiEntityKindId, string> = {
  character: 'персонажа',
  faction: 'группу',
  location: 'локацию',
};

type StoryEntityWikiScreenProps = {
  readonly entityId: string;
  readonly kindId: StoryWikiEntityKindId;
  readonly onBackToProject: () => Promise<void> | void;
  readonly onOpenClassic: () => Promise<void> | void;
  readonly onOpenEntity: (entityId: string, kindId: string) => Promise<void> | void;
  readonly projectId: string;
};

/**
 * Wiki page for a codex entity (Ф3a character; Ф3c location/faction + инлайн-редактирование
 * profile-сегментов прямо в документе): те же profile/relations/perspectives/agent данные, что
 * классическая форма (`StoryCharacterScreen`/`StoryGroupScreen`/`StoryLocationScreen`) редактирует,
 * поданные единым читаемым документом — сгруппированные секции связного текста вместо стопки
 * textarea. Лид (имя/summary/возраст/пол/важность), связи/перспективы/агент — read-only; только
 * сегменты профиля кликабельны и редактируются на месте (см. StoryEntityWikiDocumentView). TOC
 * слева листает весь кодекс (все виды сущностей) — вики есть только для character/location/faction,
 * выбор прочего вида уходит на классический экран через onOpenEntity.
 */
export function StoryEntityWikiScreen({
  entityId,
  kindId,
  onBackToProject,
  onOpenClassic,
  onOpenEntity,
  projectId,
}: StoryEntityWikiScreenProps): JSX.Element {
  const [allEntities, setAllEntities] = useState<readonly CharacterEntity[]>([]);
  const [agent, setAgent] = useState<CharacterAgent | null>(null);
  const [editingFieldKey, setEditingFieldKey] = useState<string | null>(null);
  const [entity, setEntity] = useState<CharacterEntity | null>(null);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [perspectiveStates, setPerspectiveStates] = useState<readonly PerspectiveState[]>([]);
  const [profileFields, setProfileFields] = useState<readonly ProfileFieldSchema[]>([]);
  const [project, setProject] = useState<StoryProject | null>(null);
  const [relations, setRelations] = useState<readonly StoryRelation[]>([]);
  const [showEmptyFields, setShowEmptyFields] = useState(false);
  const [tocQuery, setTocQuery] = useState('');
  const openCopilotPanel = useCopilotPanelController((state) => state.open);

  useEffect(() => {
    let cancelled = false;

    async function loadWikiScreen(): Promise<void> {
      setLoadStatus('loading');
      setEditingFieldKey(null);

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

        const [loadedAllEntities, loadedRelations, loadedAgents, loadedProfileFields] =
          await Promise.all([
            window.infinity.storyCodex.listEntities({ projectId, includeArchived: true }),
            window.infinity.storyCodex.listRelations({ projectId }),
            kindId === 'character'
              ? window.infinity.storyCharacterAgents.list({ projectId })
              : Promise.resolve([]),
            window.infinity.storyCodex.listProfileFields({ projectId, kindId }),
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

        const loadedPerspectives = await window.infinity.storyCodex.listEntityPerspectives({
          projectId,
          entityId: loadedEntity.id,
        });

        if (cancelled) {
          return;
        }

        setAgent(loadedAgents.find((item) => item.entityId === loadedEntity.id) ?? null);
        setAllEntities(loadedAllEntities);
        setEntity(loadedEntity);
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
            perspectiveStates,
            profileFields,
            relations,
          }),
    [agent, allEntities, entity, perspectiveStates, profileFields, relations],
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

    setEntity(updatedEntity);
    setAllEntities((current) =>
      current.map((candidate) => (candidate.id === updatedEntity.id ? updatedEntity : candidate)),
    );
    setEditingFieldKey(null);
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
          <Button onClick={() => void onOpenClassic()}>
            <SlidersHorizontal size={16} aria-hidden="true" />
            Классическая форма
          </Button>
        </div>
      </header>

      {renderContent()}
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
          document={document}
          editingFieldKey={editingFieldKey}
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
  document,
  editingFieldKey,
  onSegmentEditCancel,
  onSegmentEditStart,
  onSegmentSave,
  onShowEmptyFieldsChange,
  profileFieldsByKey,
  showEmptyFields,
}: {
  readonly document: StoryEntityWikiDocument;
  readonly editingFieldKey: string | null;
  readonly onSegmentEditCancel: () => void;
  readonly onSegmentEditStart: (fieldKey: string) => void;
  readonly onSegmentSave: (input: StoryEntityWikiSegmentSaveInput) => Promise<void>;
  readonly onShowEmptyFieldsChange: (value: boolean) => void;
  readonly profileFieldsByKey: ReadonlyMap<string, ProfileFieldSchema>;
  readonly showEmptyFields: boolean;
}): JSX.Element {
  const { agent, kindId, lead, perspectives, relations, sections, stats } = document;
  const hiddenCount = stats.total - stats.filled;
  const isCharacter = kindId === 'character';

  return (
    <article className={styles.doc}>
      <p className={styles.docLead}>
        {lead.summary.length > 0 ? lead.summary : 'Описание пока не задано.'}{' '}
        {lead.age.length > 0 ? (
          <span className={styles.seg} title="Возраст">
            {lead.age}
          </span>
        ) : null}{' '}
        {isCharacter ? <span>Важность {lead.importance}/5</span> : null}
        {lead.gender.length > 0 ? <span> · {lead.gender}</span> : null}
      </p>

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

      {relations.length > 0 ? (
        <section className={styles.docSection}>
          <h2 className={styles.docH}>
            <Link2 aria-hidden="true" size={14} />
            Связи · {relations.length}
          </h2>
          <ul className={styles.relList}>
            {relations.map((row) => (
              <li className={styles.relRow} key={row.id}>
                <span className={styles.relName}>{row.otherLabel}</span>
                <span>
                  {row.direction === 'outgoing' ? '→' : '←'} {row.relationType}
                </span>
              </li>
            ))}
          </ul>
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

      {agent !== null ? (
        <section className={styles.docSection}>
          <h2 className={styles.docH}>
            <Bot aria-hidden="true" size={14} />
            Агент в сцене
          </h2>
          <p className={styles.agentLine}>
            <span>инициатива: {describeStoryWikiInitiative(agent.initiative)}</span>
            <span>реплики: {describeStoryWikiVoice(agent.voice)}</span>
          </p>
          {agent.goals.length > 0 ? (
            <p className={styles.docText}>
              <strong>Цели: </strong>
              {agent.goals.join('; ')}
            </p>
          ) : null}
          {agent.boundaries.length > 0 ? (
            <p className={styles.docText}>
              <strong>Ограничения: </strong>
              {agent.boundaries.join('; ')}
            </p>
          ) : null}
        </section>
      ) : null}
    </article>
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
      setErrorMessage(getSegmentSaveErrorMessage(error));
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

function getSegmentSaveErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }

  return 'Не удалось сохранить поле.';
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
