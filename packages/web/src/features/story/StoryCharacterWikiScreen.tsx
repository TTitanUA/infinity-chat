import { useEffect, useMemo, useState, type JSX } from 'react';
import {
  ArrowLeft,
  Bot,
  BookOpen,
  EyeOff,
  Link2,
  SlidersHorizontal,
  Sparkles,
  Users,
} from 'lucide-react';
import type { IpcResponse } from '@shared/ipc';
import { Button, IconButton, TextInput } from '@shared/ui';
import { useCopilotPanelController } from './copilot/copilot-panel-controller';
import type {
  CharacterAgent,
  CharacterEntity,
  ProfileFieldSchema,
} from './story-character-profile-model';
import type { StoryRelation } from './story-character-screen-model';
import type { PerspectiveState } from './story-character-perspectives-model';
import { describeStoryPerspectiveVerdict } from './story-character-perspectives-model';
import {
  buildStoryCharacterWikiDocument,
  buildStoryCodexToc,
  describeStoryWikiInitiative,
  describeStoryWikiVoice,
  type StoryCharacterWikiDocument,
} from './story-character-wiki-model';
import styles from './StoryCharacterWikiScreen.module.css';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type LoadStatus = 'loading' | 'loaded' | 'template-required' | 'not-found' | 'error';

type StoryCharacterWikiScreenProps = {
  readonly characterId: string;
  readonly onBackToProject: () => Promise<void> | void;
  readonly onOpenClassic: () => Promise<void> | void;
  readonly onOpenEntity: (entityId: string, kindId: string) => Promise<void> | void;
  readonly projectId: string;
};

/**
 * Read-only wiki page for a character entity (Ф3a): the same profile/relations/perspectives/agent
 * data the classic form (`StoryCharacterScreen`) edits, reshaped into a single readable document —
 * grouped sections of connected text instead of a stack of textareas. No mutations here; "+
 * добавить" and inline edit are Ф3c. The TOC on the left lists the whole codex (all entity kinds)
 * so authors can browse without leaving the wiki, but only characters have a wiki view so far —
 * picking a non-character entity falls back to its classic screen via onOpenEntity.
 */
export function StoryCharacterWikiScreen({
  characterId,
  onBackToProject,
  onOpenClassic,
  onOpenEntity,
  projectId,
}: StoryCharacterWikiScreenProps): JSX.Element {
  const [allEntities, setAllEntities] = useState<readonly CharacterEntity[]>([]);
  const [agent, setAgent] = useState<CharacterAgent | null>(null);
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
            window.infinity.storyCharacterAgents.list({ projectId }),
            window.infinity.storyCodex.listProfileFields({ projectId, kindId: 'character' }),
          ]);

        if (cancelled) {
          return;
        }

        const loadedEntity =
          loadedAllEntities.find((candidate) => candidate.id === characterId) ?? null;

        if (loadedEntity === null) {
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
  }, [characterId, projectId]);

  const document = useMemo(
    () =>
      entity === null
        ? null
        : buildStoryCharacterWikiDocument({
            agent,
            entities: allEntities,
            entity,
            perspectiveStates,
            profileFields,
            relations,
          }),
    [agent, allEntities, entity, perspectiveStates, profileFields, relations],
  );

  const toc = useMemo(() => buildStoryCodexToc(allEntities, tocQuery), [allEntities, tocQuery]);

  function handleBack(): void {
    void onBackToProject();
  }

  function handleTocSelect(selectedId: string, kindId: string): void {
    // Маршрут (вики для персонажа, классический экран для остальных видов) решает роутер —
    // см. ProjectStoryCharacterWikiRouteScreen.handleOpenEntity в routes.tsx.
    if (selectedId === characterId) {
      return;
    }

    void onOpenEntity(selectedId, kindId);
  }

  function handleDiscussWithCopilot(): void {
    const name = document?.lead.name ?? 'персонажа';

    openCopilotPanel({
      scope: { type: 'entity', id: characterId },
      threadTitle: `Обсудить: ${name}`,
      prompt: `Обсудим персонажа «${name}».`,
    });
  }

  return (
    <section aria-labelledby="story-character-wiki-title" className={styles.screen}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <BookOpen size={16} aria-hidden="true" />
            Story codex
          </span>
          <h1 id="story-character-wiki-title">{document?.lead.name ?? 'Персонаж'}</h1>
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
      return <p className={styles.message}>Загружаем вики персонажа...</p>;
    }

    if (loadStatus === 'template-required') {
      return <p className={styles.message}>Сначала выберите шаблон истории.</p>;
    }

    if (loadStatus === 'not-found') {
      return <p className={styles.message}>Персонаж не найден.</p>;
    }

    if (loadStatus === 'error' || document === null) {
      return <p className={styles.message}>Не удалось открыть вики персонажа.</p>;
    }

    return (
      <div className={styles.codex}>
        <StoryCodexTocPanel
          activeEntityId={characterId}
          onQueryChange={setTocQuery}
          onSelect={handleTocSelect}
          query={tocQuery}
          toc={toc}
        />
        <StoryCharacterWikiDocumentView
          document={document}
          onShowEmptyFieldsChange={setShowEmptyFields}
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

export function StoryCharacterWikiDocumentView({
  document,
  onShowEmptyFieldsChange,
  showEmptyFields,
}: {
  readonly document: StoryCharacterWikiDocument;
  readonly onShowEmptyFieldsChange: (value: boolean) => void;
  readonly showEmptyFields: boolean;
}): JSX.Element {
  const { agent, lead, perspectives, relations, sections, stats } = document;
  const hiddenCount = stats.total - stats.filled;

  return (
    <article className={styles.doc}>
      <p className={styles.docLead}>
        {lead.summary.length > 0 ? lead.summary : 'Описание персонажа пока не задано.'}{' '}
        {lead.age.length > 0 ? (
          <span className={styles.seg} title="Возраст">
            {lead.age}
          </span>
        ) : null}{' '}
        <span>Важность {lead.importance}/5</span>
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
              {visibleSegments.map((segment) => (
                <span
                  className={
                    segment.isEmpty ? `${styles.seg} ${styles.segEmpty}` : styles.seg
                  }
                  data-visibility={segment.visibility}
                  key={segment.fieldKey}
                  title={`${segment.label} · ${segment.visibility === 'private' ? 'приватно' : 'публично'}`}
                >
                  {segment.visibility === 'private' ? (
                    <EyeOff aria-hidden="true" className={styles.privMark} size={13} />
                  ) : null}
                  <span className={styles.segLabel}>{segment.label}</span>{' '}
                  {segment.isEmpty ? `+ добавить…` : segment.text}
                </span>
              ))}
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

      {perspectives.asTarget.length > 0 || perspectives.asHolder.length > 0 ? (
        <section className={styles.docSection}>
          <h2 className={styles.docH}>
            <Users aria-hidden="true" size={14} />
            Перспективы
          </h2>
          <div className={styles.perspGrid}>
            <StoryWikiPerspectiveColumn groups={perspectives.asTarget} title="Как его видят" />
            <StoryWikiPerspectiveColumn groups={perspectives.asHolder} title="Как он видит" />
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

function StoryWikiPerspectiveColumn({
  groups,
  title,
}: {
  readonly groups: StoryCharacterWikiDocument['perspectives']['asTarget'];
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
