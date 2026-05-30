import { useEffect, useMemo, useState, type JSX, type ReactNode } from 'react';
import { ArrowLeft, Check, Gauge, Save, SlidersHorizontal } from 'lucide-react';
import type { IpcResponse } from '@shared/ipc';
import {
  createDefaultStoryParameters,
  isStoryParameterGenreNsfw,
  normalizeStoryParameters,
  storyParameterGenreVocabulary,
  storyParameterPaceVocabulary,
  storyParameterToneVocabulary,
  type StoryParameterVocabularyEntry,
  type StoryParameters,
} from '@shared/story-settings';
import { Button, IconButton, StatusChip } from '@shared/ui';
import styles from './StoryParametersScreen.module.css';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type LoadStatus = 'loading' | 'loaded' | 'template-required' | 'error';
type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

type StoryParametersScreenProps = {
  readonly onBackToProject: () => Promise<void> | void;
  readonly projectId: string;
};

type ParameterOption<T extends string> = {
  readonly category?: string;
  readonly hint: string;
  readonly id: T;
  readonly label: string;
  readonly nsfw?: boolean;
};

const genreOptions = createVocabularyOptions(storyParameterGenreVocabulary);
const toneOptions = createVocabularyOptions(storyParameterToneVocabulary);
const paceOptions = createVocabularyOptions(storyParameterPaceVocabulary);

const perspectiveOptions = [
  { id: 'first-person', label: 'Первое лицо', hint: 'я-повествование' },
  { id: 'second-person', label: 'Второе лицо', hint: 'прямое обращение к игроку' },
  { id: 'third-person-limited', label: 'Третье лицо', hint: 'фокус на одном герое' },
  { id: 'third-person-multiple', label: 'Несколько фокусов', hint: 'переключение между героями' },
] satisfies readonly ParameterOption<StoryParameters['perspective']>[];

const detailLevelOptions = [
  { id: 'concise', label: 'Коротко', hint: 'сцены без лишней плотности' },
  { id: 'balanced', label: 'Средне', hint: 'детали только там, где работают' },
  { id: 'dense', label: 'Плотно', hint: 'больше наблюдений и нюансов' },
] satisfies readonly ParameterOption<StoryParameters['detailLevel']>[];

const agencyModeOptions = [
  { id: 'guided', label: 'Направлять', hint: 'ассистент держит маршрут' },
  { id: 'hybrid', label: 'Гибрид', hint: 'варианты плюс свободный ход' },
  { id: 'open', label: 'Свободно', hint: 'игрок чаще ведет сцену сам' },
] satisfies readonly ParameterOption<StoryParameters['agencyMode']>[];

const ratingOptions = [
  { id: 'general', label: 'Общий', hint: 'мягкий безопасный тон' },
  { id: 'teen', label: 'Подростковый', hint: 'сложные темы без жесткости' },
  { id: 'mature', label: 'Взрослый', hint: 'тяжелее темы и последствия' },
] satisfies readonly ParameterOption<StoryParameters['rating']>[];

const genreDynamicFields = [
  {
    key: 'baseline',
    label: 'Базовый режим',
    hint: 'Тон и жанровая оптика, в которой история стартует и держится по умолчанию.',
  },
  {
    key: 'latentLayer',
    label: 'Скрытый жанровый слой',
    hint: 'Что может проявиться позже, но не должно доминировать в спокойных сценах.',
  },
  {
    key: 'escalationTriggers',
    label: 'Пороги эскалации',
    hint: 'Решения и события, после которых история имеет право темнеть или менять жанровый вес.',
  },
  {
    key: 'deescalationTriggers',
    label: 'Пути деэскалации',
    hint: 'Выборы и события, которые возвращают историю к базовому режиму или смягчают угрозу.',
  },
  {
    key: 'upperBound',
    label: 'Верхняя граница',
    hint: 'Насколько далеко история может зайти, если игрок ведёт её в тяжёлую сторону.',
  },
  {
    key: 'narratorRule',
    label: 'Правило рассказчика',
    hint: 'Запреты и условия для прозы, чтобы модель не нагнетала тон без опоры на состояние сцены.',
  },
] satisfies readonly {
  readonly hint: string;
  readonly key: keyof StoryParameters['genreDynamics'];
  readonly label: string;
}[];

export function StoryParametersScreen({
  onBackToProject,
  projectId,
}: StoryParametersScreenProps): JSX.Element {
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [parameters, setParameters] = useState<StoryParameters>(() =>
    createDefaultStoryParameters(),
  );
  const [project, setProject] = useState<StoryProject | null>(null);
  const [saveErrorMessage, setSaveErrorMessage] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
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
  const summaryRows = useMemo(
    () => [
      {
        label: 'Жанры',
        value: selectedLabels(genreOptions, parameters.genres).join(', '),
      },
      {
        label: 'Тон',
        value: selectedLabels(toneOptions, parameters.toneTags).join(', '),
      },
      {
        label: 'Подача',
        value: findOptionLabel(paceOptions, parameters.pace),
      },
      {
        label: 'Камера',
        value: findOptionLabel(perspectiveOptions, parameters.perspective),
      },
      {
        label: 'Плотность',
        value: findOptionLabel(detailLevelOptions, parameters.detailLevel),
      },
      {
        label: 'Свобода игрока',
        value: findOptionLabel(agencyModeOptions, parameters.agencyMode),
      },
      {
        label: 'Возрастная рамка',
        value: findOptionLabel(ratingOptions, parameters.rating),
      },
      {
        label: 'Динамика жанра',
        value: formatGenreDynamicsSummary(parameters.genreDynamics),
      },
    ],
    [parameters],
  );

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
      setSaveErrorMessage(getErrorMessage(error));
      setSaveStatus('error');
    }
  }

  function handleBack(): void {
    void onBackToProject();
  }

  function updateParameters(patch: Partial<StoryParameters>): void {
    setParameters((current) => ({ ...current, ...patch }));
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  function updateGenreDynamics(
    key: keyof StoryParameters['genreDynamics'],
    value: string,
  ): void {
    setParameters((current) => ({
      ...current,
      genreDynamics: {
        ...current.genreDynamics,
        [key]: value,
      },
    }));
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

function selectedLabels<T extends string>(
  options: readonly ParameterOption<T>[],
  selectedIds: readonly T[],
): string[] {
  return selectedIds.map((id) => findOptionLabel(options, id));
}

function findOptionLabel<T extends string>(
  options: readonly ParameterOption<T>[],
  selectedId: T,
): string {
  return options.find((option) => option.id === selectedId)?.label ?? selectedId;
}

function formatGenreDynamicsSummary(genreDynamics: StoryParameters['genreDynamics']): string {
  const baseline = genreDynamics.baseline.trim();
  const latentLayer = genreDynamics.latentLayer.trim();

  if (baseline.length === 0) {
    return latentLayer || 'Не задана';
  }

  if (latentLayer.length === 0) {
    return baseline;
  }

  return `${baseline} / ${latentLayer}`;
}

function createVocabularyOptions<T extends string>(
  entries: readonly StoryParameterVocabularyEntry<T>[],
): readonly ParameterOption<T>[] {
  return entries.map((entry) => ({
    category: entry.category,
    hint: entry.description,
    id: entry.value,
    label: entry.value,
    ...(entry.nsfw === undefined ? {} : { nsfw: entry.nsfw }),
  }));
}

function filterOptionsForProject<T extends string>(
  options: readonly ParameterOption<T>[],
  isNsfwProject: boolean,
): readonly ParameterOption<T>[] {
  if (isNsfwProject) {
    return options;
  }

  return options.filter((option) => option.nsfw !== true);
}

function groupOptionsByCategory<T extends string>(
  options: readonly ParameterOption<T>[],
): { readonly category: string; readonly options: readonly ParameterOption<T>[] }[] {
  const groups = new Map<string, ParameterOption<T>[]>();

  for (const option of options) {
    const category = option.category ?? 'Общее';
    const group = groups.get(category) ?? [];
    group.push(option);
    groups.set(category, group);
  }

  return [...groups.entries()].map(([category, groupOptions]) => ({
    category,
    options: groupOptions,
  }));
}

function normalizeParametersForProject(
  parameters: unknown,
  isNsfwProject: boolean,
): StoryParameters {
  const normalizedParameters = normalizeStoryParameters(parameters);

  if (isNsfwProject) {
    return normalizedParameters;
  }

  const defaults = createDefaultStoryParameters();
  const genres = normalizedParameters.genres.filter((genre) => !isStoryParameterGenreNsfw(genre));

  return {
    ...normalizedParameters,
    genres: genres.length > 0 ? genres : defaults.genres,
  };
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }

  return 'Не удалось сохранить параметры истории.';
}
