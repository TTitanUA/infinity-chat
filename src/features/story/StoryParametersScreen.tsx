import { useEffect, useMemo, useState, type JSX, type ReactNode } from 'react';
import { ArrowLeft, Bot, Check, Gauge, Save, SlidersHorizontal, X } from 'lucide-react';
import { selectActiveOverlay, useUiStore } from '@app/state';
import type { IpcResponse } from '@shared/ipc';
import { createDefaultStoryParameters, type StoryParameters } from '@shared/story-settings';
import { Button, IconButton, StatusChip } from '@shared/ui';
import { StoryParametersAssistantDrawer } from './StoryParametersAssistantDrawer';
import {
  applyStoryParametersPatch,
  type StoryParametersPatchToolCall,
} from './story-parameters-assistant-tools';
import {
  agencyModeOptions,
  createParametersProposalRows,
  createStoryParametersSummaryRows,
  detailLevelOptions,
  filterOptionsForProject,
  genreDynamicFields,
  genreOptions,
  getStoryParametersErrorMessage,
  groupOptionsByCategory,
  normalizeParametersForProject,
  paceOptions,
  perspectiveOptions,
  ratingOptions,
  toneOptions,
  type ParameterOption,
  type ParametersProposal,
} from './story-parameters-screen-model';
import styles from './StoryParametersScreen.module.css';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type LoadStatus = 'loading' | 'loaded' | 'template-required' | 'error';
type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

type StoryParametersScreenProps = {
  readonly onBackToProject: () => Promise<void> | void;
  readonly projectId: string;
};

export function StoryParametersScreen({
  onBackToProject,
  projectId,
}: StoryParametersScreenProps): JSX.Element {
  const activeOverlay = useUiStore(selectActiveOverlay);
  const closeOverlay = useUiStore((state) => state.closeOverlay);
  const openOverlay = useUiStore((state) => state.openOverlay);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [parameters, setParameters] = useState<StoryParameters>(() =>
    createDefaultStoryParameters(),
  );
  const [parametersProposal, setParametersProposal] = useState<ParametersProposal | null>(null);
  const [project, setProject] = useState<StoryProject | null>(null);
  const [saveErrorMessage, setSaveErrorMessage] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const assistantOpen = activeOverlay === 'storyParametersAssistant';
  const isNsfwProject = project?.nsfw === true;
  const availableGenreOptions = useMemo(
    () => filterOptionsForProject(genreOptions, isNsfwProject),
    [isNsfwProject],
  );
  const availableToneOptions = useMemo(
    () => filterOptionsForProject(toneOptions, isNsfwProject),
    [isNsfwProject],
  );
  const availablePaceOptions = useMemo(
    () => filterOptionsForProject(paceOptions, isNsfwProject),
    [isNsfwProject],
  );
  const summaryRows = useMemo(() => createStoryParametersSummaryRows(parameters), [parameters]);

  useEffect(() => {
    let cancelled = false;

    async function loadParametersScreen(): Promise<void> {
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

        setProject(loadedProject);
        setParametersProposal(null);
        setParameters(
          normalizeParametersForProject(
            storySetup.parameters ?? createDefaultStoryParameters(),
            loadedProject.nsfw,
          ),
        );

        if (storySetup.templateId === null) {
          setLoadStatus('template-required');
          return;
        }

        setLoadStatus('loaded');
      } catch {
        if (!cancelled) {
          setLoadStatus('error');
        }
      }
    }

    void loadParametersScreen();

    return () => {
      cancelled = true;
    };
  }, [projectId]);

  useEffect(() => {
    return () => {
      if (useUiStore.getState().activeOverlay === 'storyParametersAssistant') {
        useUiStore.getState().closeOverlay();
      }
    };
  }, []);

  useEffect(() => {
    if ((loadStatus === 'template-required' || loadStatus === 'error') && assistantOpen) {
      closeOverlay();
    }
  }, [assistantOpen, closeOverlay, loadStatus]);

  async function handleSaveParameters(): Promise<void> {
    if (loadStatus !== 'loaded' || saveStatus === 'saving') {
      return;
    }

    setSaveStatus('saving');
    setSaveErrorMessage('');

    try {
      const nextParameters = normalizeParametersForProject(parameters, isNsfwProject);
      const updatedProject = await window.infinity.projects.updateStoryParameters({
        projectId,
        parameters: nextParameters,
      });

      setProject(updatedProject);
      setParameters(
        normalizeParametersForProject(
          updatedProject.storySetup?.parameters ?? nextParameters,
          updatedProject.nsfw,
        ),
      );
      setSaveStatus('saved');
    } catch (error) {
      setSaveErrorMessage(getStoryParametersErrorMessage(error));
      setSaveStatus('error');
    }
  }

  function handleBack(): void {
    if (assistantOpen) {
      closeOverlay();
    }

    void onBackToProject();
  }

  function handleAssistantToggle(): void {
    if (assistantOpen) {
      closeOverlay();
      return;
    }

    openOverlay('storyParametersAssistant');
  }

  function handleParametersProposal(toolCall: StoryParametersPatchToolCall): void {
    const nextParameters = applyStoryParametersPatch(parameters, toolCall.patch, isNsfwProject);

    setParametersProposal({
      nextParameters,
      rows: createParametersProposalRows(parameters, nextParameters),
      summary: toolCall.summary,
    });
  }

  function handleAcceptParametersProposal(): void {
    if (parametersProposal === null) {
      return;
    }

    setParameters(parametersProposal.nextParameters);
    setParametersProposal(null);
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  function updateParameters(patch: Partial<StoryParameters>): void {
    setParameters((current) => ({ ...current, ...patch }));
    setParametersProposal(null);
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  function updateGenreDynamics(key: keyof StoryParameters['genreDynamics'], value: string): void {
    setParameters((current) => ({
      ...current,
      genreDynamics: {
        ...current.genreDynamics,
        [key]: value,
      },
    }));
    setParametersProposal(null);
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  function toggleGenre(genre: StoryParameters['genres'][number]): void {
    setParameters((current) => {
      const selected = current.genres.includes(genre);

      if (selected && current.genres.length === 1) {
        return current;
      }

      return {
        ...current,
        genres: selected
          ? current.genres.filter((value) => value !== genre)
          : [...current.genres, genre],
      };
    });
    setParametersProposal(null);
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  function toggleTone(tone: StoryParameters['toneTags'][number]): void {
    setParameters((current) => {
      const selected = current.toneTags.includes(tone);

      if (selected && current.toneTags.length === 1) {
        return current;
      }

      return {
        ...current,
        toneTags: selected
          ? current.toneTags.filter((value) => value !== tone)
          : [...current.toneTags, tone],
      };
    });
    setParametersProposal(null);
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  return (
    <section aria-labelledby="story-parameters-title" className={styles.screen}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <SlidersHorizontal size={16} aria-hidden="true" />
            Story parameters
          </span>
          <h1 id="story-parameters-title">Параметры истории</h1>
          {project ? <p>{project.title}</p> : null}
        </div>
        <div className={styles.actions}>
          <IconButton label="Назад к пульту" onClick={handleBack}>
            <ArrowLeft size={17} aria-hidden="true" />
          </IconButton>
          <IconButton
            aria-expanded={assistantOpen}
            disabled={loadStatus !== 'loaded'}
            label="AI ассистент"
            onClick={handleAssistantToggle}
          >
            <Bot size={17} aria-hidden="true" />
          </IconButton>
          {saveStatus === 'saved' ? (
            <StatusChip
              className={styles.actionStatus}
              dotLabel="Сохранено"
              role="status"
              tone="success"
            >
              Сохранено
            </StatusChip>
          ) : null}
          {saveStatus === 'error' ? (
            <StatusChip
              className={styles.actionStatus}
              dotLabel="Не сохранено"
              role="alert"
              title={saveErrorMessage || 'Не сохранено'}
              tone="warning"
            >
              Не сохранено
            </StatusChip>
          ) : null}
          <Button
            disabled={loadStatus !== 'loaded' || saveStatus === 'saving'}
            onClick={() => void handleSaveParameters()}
            variant="primary"
          >
            <Save size={16} aria-hidden="true" />
            Сохранить параметры
          </Button>
        </div>
      </header>
      {saveStatus === 'error' && saveErrorMessage.length > 0 ? (
        <p className={styles.saveError} role="alert">
          {saveErrorMessage}
        </p>
      ) : null}

      {renderContent()}
      {assistantOpen && loadStatus === 'loaded' && project !== null ? (
        <StoryParametersAssistantDrawer
          draftMarkdown={project.storySetup?.draftMarkdown ?? ''}
          isNsfwProject={isNsfwProject}
          onClose={closeOverlay}
          onParametersProposal={handleParametersProposal}
          parameters={parameters}
          project={project}
          projectId={projectId}
        />
      ) : null}
    </section>
  );

  function renderContent(): JSX.Element {
    if (loadStatus === 'loading') {
      return <p className={styles.message}>Загружаем параметры...</p>;
    }

    if (loadStatus === 'error') {
      return <p className={styles.message}>Не удалось открыть параметры истории.</p>;
    }

    if (loadStatus === 'template-required') {
      return <p className={styles.message}>Сначала выберите шаблон истории.</p>;
    }

    return (
      <main className={styles.layout}>
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            void handleSaveParameters();
          }}
        >
          {parametersProposal !== null ? (
            <ParametersProposalPreview
              onAccept={handleAcceptParametersProposal}
              onReject={() => setParametersProposal(null)}
              proposal={parametersProposal}
            />
          ) : null}

          <ParameterBlock
            description="Что история обещает игроку на уровне жанровой рамки."
            title="Жанры"
          >
            <GroupedChoiceGrid options={availableGenreOptions}>
              {(option) => (
                <ChoiceChip
                  key={option.id}
                  onClick={() => toggleGenre(option.id)}
                  option={option}
                  selected={parameters.genres.includes(option.id)}
                />
              )}
            </GroupedChoiceGrid>
          </ParameterBlock>

          <ParameterBlock
            description="Каким голосом и настроением должна держаться проза."
            title="Тон"
          >
            <GroupedChoiceGrid options={availableToneOptions}>
              {(option) => (
                <ChoiceChip
                  key={option.id}
                  onClick={() => toggleTone(option.id)}
                  option={option}
                  selected={parameters.toneTags.includes(option.id)}
                />
              )}
            </GroupedChoiceGrid>
          </ParameterBlock>

          <ParameterBlock
            description="Интерактивная рамка: откуда история стартует, когда темнеет и когда возвращается обратно."
            title="Жанровая динамика"
          >
            <div className={styles.dynamicsGrid}>
              {genreDynamicFields.map((field) => (
                <label className={styles.dynamicField} key={field.key}>
                  <span>{field.label}</span>
                  <small>{field.hint}</small>
                  <textarea
                    aria-label={field.label}
                    onChange={(event) => updateGenreDynamics(field.key, event.target.value)}
                    value={parameters.genreDynamics[field.key]}
                  />
                </label>
              ))}
            </div>
          </ParameterBlock>

          <ParameterBlock description="Ритм сцен, детализации и последствий." title="Подача">
            <FieldSet label="Темп и ритм">
              <GroupedChoiceGrid options={availablePaceOptions}>
                {(option) => (
                  <ChoiceChip
                    key={option.id}
                    onClick={() => updateParameters({ pace: option.id })}
                    option={option}
                    selected={parameters.pace === option.id}
                  />
                )}
              </GroupedChoiceGrid>
            </FieldSet>
            <FieldSet label="Повествовательная камера">
              <ChoiceGrid>
                {perspectiveOptions.map((option) => (
                  <ChoiceChip
                    key={option.id}
                    onClick={() => updateParameters({ perspective: option.id })}
                    option={option}
                    selected={parameters.perspective === option.id}
                  />
                ))}
              </ChoiceGrid>
            </FieldSet>
            <FieldSet label="Плотность прозы">
              <ChoiceGrid>
                {detailLevelOptions.map((option) => (
                  <ChoiceChip
                    key={option.id}
                    onClick={() => updateParameters({ detailLevel: option.id })}
                    option={option}
                    selected={parameters.detailLevel === option.id}
                  />
                ))}
              </ChoiceGrid>
            </FieldSet>
            <FieldSet label="Свобода игрока">
              <ChoiceGrid>
                {agencyModeOptions.map((option) => (
                  <ChoiceChip
                    key={option.id}
                    onClick={() => updateParameters({ agencyMode: option.id })}
                    option={option}
                    selected={parameters.agencyMode === option.id}
                  />
                ))}
              </ChoiceGrid>
            </FieldSet>
            <FieldSet label="Возрастная рамка">
              <ChoiceGrid>
                {ratingOptions.map((option) => (
                  <ChoiceChip
                    key={option.id}
                    onClick={() => updateParameters({ rating: option.id })}
                    option={option}
                    selected={parameters.rating === option.id}
                  />
                ))}
              </ChoiceGrid>
            </FieldSet>
          </ParameterBlock>

          <ParameterBlock description="Особые правила тона, запреты и пожелания." title="Заметки">
            <textarea
              aria-label="Заметки к параметрам истории"
              className={styles.notes}
              onChange={(event) => updateParameters({ notes: event.target.value })}
              value={parameters.notes}
            />
          </ParameterBlock>
        </form>

        <aside aria-label="Сводка параметров истории" className={styles.summaryPanel}>
          <span className={styles.kicker}>
            <Gauge size={15} aria-hidden="true" />
            Story profile
          </span>
          <h2>Профиль</h2>
          <dl className={styles.summaryList}>
            {summaryRows.map((row) => (
              <div className={styles.summaryRow} key={row.label}>
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
          {parameters.notes.length > 0 ? (
            <div className={styles.summaryNotes}>
              <strong>Заметки</strong>
              <p>{parameters.notes}</p>
            </div>
          ) : null}
        </aside>
      </main>
    );
  }
}

function ParameterBlock({
  children,
  description,
  title,
}: {
  readonly children: ReactNode;
  readonly description: string;
  readonly title: string;
}): JSX.Element {
  return (
    <section className={styles.parameterBlock}>
      <header>
        <h2>{title}</h2>
        <p>{description}</p>
      </header>
      <div className={styles.parameterBody}>{children}</div>
    </section>
  );
}

function ChoiceGrid({ children }: { readonly children: ReactNode }): JSX.Element {
  return <div className={styles.choiceGrid}>{children}</div>;
}

function GroupedChoiceGrid<T extends string>({
  children,
  options,
}: {
  readonly children: (option: ParameterOption<T>) => ReactNode;
  readonly options: readonly ParameterOption<T>[];
}): JSX.Element {
  const groups = groupOptionsByCategory(options);

  return (
    <div className={styles.choiceGroups}>
      {groups.map((group) => (
        <section className={styles.choiceGroup} key={group.category}>
          <h3 className={styles.choiceGroupTitle}>{group.category}</h3>
          <ChoiceGrid>{group.options.map((option) => children(option))}</ChoiceGrid>
        </section>
      ))}
    </div>
  );
}

function ChoiceChip<T extends string>({
  onClick,
  option,
  selected,
}: {
  readonly onClick: () => void;
  readonly option: ParameterOption<T>;
  readonly selected: boolean;
}): JSX.Element {
  return (
    <button
      aria-pressed={selected}
      className={styles.choiceChip}
      data-selected={selected}
      onClick={onClick}
      type="button"
    >
      <span className={styles.choiceTitle}>
        {selected ? <Check size={14} aria-hidden="true" /> : null}
        {option.label}
        {option.nsfw === true ? <span className={styles.nsfwBadge}>18+</span> : null}
      </span>
      <span className={styles.choiceHint}>{option.hint}</span>
    </button>
  );
}

function FieldSet({
  children,
  label,
}: {
  readonly children: ReactNode;
  readonly label: string;
}): JSX.Element {
  return (
    <div className={styles.fieldSet}>
      <span>{label}</span>
      {children}
    </div>
  );
}

function ParametersProposalPreview({
  onAccept,
  onReject,
  proposal,
}: {
  readonly onAccept: () => void;
  readonly onReject: () => void;
  readonly proposal: ParametersProposal;
}): JSX.Element {
  return (
    <section aria-label="Предложенные параметры истории" className={styles.proposal} role="region">
      <header className={styles.proposalHeader}>
        <div>
          <strong>{proposal.summary}</strong>
          <span>{proposal.rows.length} полей ожидают решения</span>
        </div>
        <div className={styles.proposalActions}>
          <Button onClick={onReject} type="button" variant="ghost">
            <X size={16} aria-hidden="true" />
            Отклонить
          </Button>
          <Button onClick={onAccept} type="button" variant="primary">
            <Check size={16} aria-hidden="true" />
            Принять все
          </Button>
        </div>
      </header>
      <div className={styles.proposalRows}>
        {proposal.rows.map((row) => (
          <article className={styles.proposalRow} key={row.label}>
            <strong>{row.label}</strong>
            <div>
              <p>
                <span>Было</span>
                {row.before}
              </p>
              <p>
                <span>Стало</span>
                {row.after}
              </p>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
