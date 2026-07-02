import type { FormEventHandler, JSX, ReactNode } from 'react';
import {
  ArrowLeft,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Gauge,
  Save,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { storyParameterPresets, type StoryParameters } from '@shared/story-settings';
import { Button, IconButton, StatusChip } from '@shared/ui';
import {
  agencyModeOptions,
  detailLevelOptions,
  genreDynamicFields,
  groupOptionsByCategory,
  perspectiveOptions,
  ratingOptions,
  type ParameterOption,
  type ParametersProposal,
  type StoryParametersSummaryRow,
} from './story-parameters-screen-model';
import styles from './StoryParametersScreen.module.css';

export type StoryParametersScreenLoadStatus = 'loading' | 'loaded' | 'template-required' | 'error';

export type StoryParametersScreenSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

type StoryParametersScreenHeaderProps = {
  readonly assistantOpen: boolean;
  readonly loadStatus: StoryParametersScreenLoadStatus;
  readonly onAssistantToggle: () => void;
  readonly onBack: () => void;
  readonly onSave: () => void;
  readonly projectTitle: string | null;
  readonly saveErrorMessage: string;
  readonly saveStatus: StoryParametersScreenSaveStatus;
};

type StoryParametersScreenContentProps = {
  readonly activePresetId: string | null;
  readonly availableGenreOptions: readonly ParameterOption<StoryParameters['genres'][number]>[];
  readonly availablePaceOptions: readonly ParameterOption<StoryParameters['pace']>[];
  readonly availableToneOptions: readonly ParameterOption<StoryParameters['toneTags'][number]>[];
  readonly catalogVisible: boolean;
  readonly onAcceptParametersProposal: () => void;
  readonly onCatalogToggle: () => void;
  readonly onGenreDynamicsChange: (
    key: keyof StoryParameters['genreDynamics'],
    value: string,
  ) => void;
  readonly onGenreToggle: (genre: StoryParameters['genres'][number]) => void;
  readonly onParametersChange: (patch: Partial<StoryParameters>) => void;
  readonly onPresetApply: (presetId: string) => void;
  readonly onRejectParametersProposal: () => void;
  readonly onSubmit: FormEventHandler<HTMLFormElement>;
  readonly onToneToggle: (tone: StoryParameters['toneTags'][number]) => void;
  readonly parameters: StoryParameters;
  readonly parametersProposal: ParametersProposal | null;
  readonly summaryRows: readonly StoryParametersSummaryRow[];
};

type StoryParametersScreenMessageProps = {
  readonly loadStatus: Exclude<StoryParametersScreenLoadStatus, 'loaded'>;
};

export function StoryParametersScreenHeader({
  assistantOpen,
  loadStatus,
  onAssistantToggle,
  onBack,
  onSave,
  projectTitle,
  saveErrorMessage,
  saveStatus,
}: StoryParametersScreenHeaderProps): JSX.Element {
  return (
    <header className={styles.header}>
      <div className={styles.titleBlock}>
        <span className={styles.kicker}>
          <SlidersHorizontal size={16} aria-hidden="true" />
          Story parameters
        </span>
        <h1 id="story-parameters-title">Параметры истории</h1>
        {projectTitle ? <p>{projectTitle}</p> : null}
      </div>
      <div className={styles.actions}>
        <IconButton label="Назад к пульту" onClick={onBack}>
          <ArrowLeft size={17} aria-hidden="true" />
        </IconButton>
        <IconButton
          aria-expanded={assistantOpen}
          disabled={loadStatus !== 'loaded'}
          label="AI ассистент"
          onClick={onAssistantToggle}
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
          onClick={onSave}
          variant="primary"
        >
          <Save size={16} aria-hidden="true" />
          Сохранить параметры
        </Button>
      </div>
    </header>
  );
}

export function StoryParametersScreenContent({
  activePresetId,
  availableGenreOptions,
  availablePaceOptions,
  availableToneOptions,
  catalogVisible,
  onAcceptParametersProposal,
  onCatalogToggle,
  onGenreDynamicsChange,
  onGenreToggle,
  onParametersChange,
  onPresetApply,
  onRejectParametersProposal,
  onSubmit,
  onToneToggle,
  parameters,
  parametersProposal,
  summaryRows,
}: StoryParametersScreenContentProps): JSX.Element {
  return (
    <main className={styles.layout}>
      <form className={styles.form} onSubmit={onSubmit}>
        {parametersProposal !== null ? (
          <ParametersProposalPreview
            onAccept={onAcceptParametersProposal}
            onReject={onRejectParametersProposal}
            proposal={parametersProposal}
          />
        ) : null}

        <ParameterBlock
          description="Готовая связка жанра, тона и темпа. Выбор заполняет параметры локально — не забудьте сохранить."
          title="Пресеты"
        >
          <ChoiceGrid>
            {storyParameterPresets.map((preset) => (
              <ChoiceChip
                key={preset.id}
                onClick={() => onPresetApply(preset.id)}
                option={{ hint: preset.tagline, id: preset.id, label: preset.title }}
                selected={activePresetId === preset.id}
              />
            ))}
          </ChoiceGrid>
        </ParameterBlock>

        <Button
          aria-expanded={catalogVisible}
          className={styles.catalogToggle}
          onClick={onCatalogToggle}
          type="button"
        >
          {catalogVisible ? (
            <ChevronUp size={16} aria-hidden="true" />
          ) : (
            <ChevronDown size={16} aria-hidden="true" />
          )}
          {catalogVisible ? 'Скрыть каталог' : 'Показать весь каталог'}
        </Button>

        {catalogVisible ? renderCatalog() : null}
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

  function renderCatalog(): JSX.Element {
    return (
      <>
        <ParameterBlock
          description="Что история обещает игроку на уровне жанровой рамки."
          title="Жанры"
        >
          <GroupedChoiceGrid options={availableGenreOptions}>
            {(option) => (
              <ChoiceChip
                key={option.id}
                onClick={() => onGenreToggle(option.id)}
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
                onClick={() => onToneToggle(option.id)}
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
                  onChange={(event) => onGenreDynamicsChange(field.key, event.target.value)}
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
                  onClick={() => onParametersChange({ pace: option.id })}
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
                  onClick={() => onParametersChange({ perspective: option.id })}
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
                  onClick={() => onParametersChange({ detailLevel: option.id })}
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
                  onClick={() => onParametersChange({ agencyMode: option.id })}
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
                  onClick={() => onParametersChange({ rating: option.id })}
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
            onChange={(event) => onParametersChange({ notes: event.target.value })}
            value={parameters.notes}
          />
        </ParameterBlock>
      </>
    );
  }
}

export function StoryParametersScreenMessage({
  loadStatus,
}: StoryParametersScreenMessageProps): JSX.Element {
  if (loadStatus === 'loading') {
    return <p className={styles.message}>Загружаем параметры...</p>;
  }

  if (loadStatus === 'error') {
    return <p className={styles.message}>Не удалось открыть параметры истории.</p>;
  }

  return <p className={styles.message}>Сначала выберите шаблон истории.</p>;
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
