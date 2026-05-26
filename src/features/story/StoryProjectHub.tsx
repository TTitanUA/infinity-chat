import { useState, type JSX } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { BookOpen, FileText, LayoutDashboard, PenLine } from 'lucide-react';
import { projectStoryDraftPath } from '@app/routing/routePaths';
import type { IpcResponse } from '@shared/ipc';
import { Badge, Button, StatusChip } from '@shared/ui';
import styles from './StoryProjectHub.module.css';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;

type StoryProjectHubProps = {
  readonly onProjectChanged: () => Promise<void> | void;
  readonly project: StoryProject;
};

const emptyStorySetup = {
  draftMarkdown: '',
  setupPhase: 'template-pending',
  templateId: null,
} satisfies NonNullable<StoryProject['storySetup']>;

const sliceOfLifeTemplate = {
  id: 'slice-of-life',
  name: 'Slice of life',
  summary: 'Повседневная история с мягкой драмой',
  description:
    'Фокус на обычных ситуациях, отношениях, настроении и маленьких решениях, которые постепенно меняют состояние истории.',
  details: [
    'Темп: спокойные сцены с вниманием к деталям.',
    'Механики: состояние, настроение, энергия, стресс, комфорт, связь и ритм рутины.',
    'Подходит для камерных историй, бытовой мистики, романтики, взросления и городских зарисовок.',
  ],
} as const;

export function StoryProjectHub({ onProjectChanged, project }: StoryProjectHubProps): JSX.Element {
  const navigate = useNavigate();
  const [isSelectingTemplate, setIsSelectingTemplate] = useState(false);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const storySetup = project.storySetup ?? emptyStorySetup;
  const templatePending = storySetup.templateId === null;

  async function handleSelectTemplate(): Promise<void> {
    if (isSelectingTemplate) {
      return;
    }

    setIsSelectingTemplate(true);
    setSelectionError(null);

    try {
      await window.infinity.projects.selectStoryTemplate({
        projectId: project.id,
        templateId: 'slice-of-life',
      });
      await onProjectChanged();
    } catch {
      setSelectionError('Не удалось выбрать шаблон истории.');
    } finally {
      setIsSelectingTemplate(false);
    }
  }

  if (templatePending) {
    return (
      <StoryTemplateSelectionScreen
        isSelectingTemplate={isSelectingTemplate}
        onSelectTemplate={() => void handleSelectTemplate()}
        project={project}
        selectionError={selectionError}
      />
    );
  }

  return (
    <div className={styles.hub}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <LayoutDashboard size={16} aria-hidden="true" />
            Story Hub
          </span>
          <h1 id="project-title">Пульт истории</h1>
          <p className={styles.projectTitle}>{project.title}</p>
        </div>
        <div className={styles.meta} aria-label="Метаданные Story Hub">
          <Badge tone="info" title="Story">
            Story
          </Badge>
          {project.tags.map((tag) => (
            <Badge key={tag} title={tag}>
              {tag}
            </Badge>
          ))}
        </div>
      </header>

      <section className={styles.controlPanel} aria-labelledby="story-control-panel-title">
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.kicker}>
              <BookOpen size={16} aria-hidden="true" />
              Workspace
            </span>
            <h2 id="story-control-panel-title">Элементы истории</h2>
          </div>
          <Badge tone="success" title="Статус шаблона">
            {sliceOfLifeTemplate.name}
          </Badge>
        </div>
        <div className={styles.controlGrid}>
          <button
            aria-label="Открыть черновик"
            className={styles.controlTile}
            onClick={() => {
              void navigate({ to: projectStoryDraftPath(project.id) });
            }}
            type="button"
          >
            <span className={styles.controlTileIcon}>
              <FileText size={20} aria-hidden="true" />
            </span>
            <span className={styles.controlTileBody}>
              <strong>Черновик</strong>
              <span>Markdown-канвас стартовой задумки</span>
            </span>
            <span className={styles.controlTileAction}>
              <PenLine size={17} aria-hidden="true" />
              Открыть черновик
            </span>
          </button>
        </div>
      </section>
    </div>
  );
}

type StoryTemplateSelectionScreenProps = {
  readonly isSelectingTemplate: boolean;
  readonly onSelectTemplate: () => void;
  readonly project: StoryProject;
  readonly selectionError: string | null;
};

function StoryTemplateSelectionScreen({
  isSelectingTemplate,
  onSelectTemplate,
  project,
  selectionError,
}: StoryTemplateSelectionScreenProps): JSX.Element {
  return (
    <div className={styles.templateScreen}>
      <header className={styles.templateHeader}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <BookOpen size={16} aria-hidden="true" />
            Template
          </span>
          <h1 id="project-title">{project.title}</h1>
        </div>
      </header>

      <section className={styles.templatePicker} aria-labelledby="story-template-picker-title">
        <aside className={styles.templateListPanel} aria-labelledby="story-template-list-title">
          <h2 id="story-template-list-title">Шаблоны</h2>
          <ul aria-label="Шаблоны историй" className={styles.templateList}>
            <li>
              <button
                aria-current="true"
                aria-label={sliceOfLifeTemplate.name}
                className={styles.templateListItem}
                disabled={isSelectingTemplate}
                onClick={onSelectTemplate}
                type="button"
              >
                <span>{sliceOfLifeTemplate.name}</span>
                <Badge tone="success">Доступен</Badge>
              </button>
            </li>
          </ul>
        </aside>

        <article className={styles.templateDetails} aria-labelledby="story-template-picker-title">
          <span className={styles.kicker}>
            <FileText size={16} aria-hidden="true" />
            Story template
          </span>
          <h2 id="story-template-picker-title">Выбор шаблона истории</h2>
          <h3>{sliceOfLifeTemplate.name}</h3>
          <p className={styles.templateSummary}>{sliceOfLifeTemplate.summary}</p>
          <p>{sliceOfLifeTemplate.description}</p>
          <ul className={styles.templateDetailsList}>
            {sliceOfLifeTemplate.details.map((detail) => (
              <li key={detail}>{detail}</li>
            ))}
          </ul>
          <div className={styles.templateActions}>
            <Button disabled={isSelectingTemplate} onClick={onSelectTemplate} variant="primary">
              Выбрать шаблон
            </Button>
            {selectionError ? (
              <StatusChip dotLabel={selectionError} role="alert" tone="warning">
                {selectionError}
              </StatusChip>
            ) : null}
          </div>
        </article>
      </section>
    </div>
  );
}
