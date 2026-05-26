import { useState, type JSX } from 'react';
import { BookOpen, FileText } from 'lucide-react';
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

export function StoryProjectHub({ onProjectChanged, project }: StoryProjectHubProps): JSX.Element {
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

  return (
    <div className={styles.hub}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <BookOpen size={16} aria-hidden="true" />
            Story Hub
          </span>
          <h1 id="project-title">{project.title}</h1>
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

      {templatePending ? (
        <section className={styles.templateGate} aria-labelledby="story-template-gate-title">
          <div>
            <h2 id="story-template-gate-title">Выберите шаблон истории</h2>
          </div>
          <Button
            disabled={isSelectingTemplate}
            onClick={() => void handleSelectTemplate()}
            variant="primary"
          >
            Slice of life
          </Button>
          {selectionError ? (
            <StatusChip dotLabel={selectionError} role="alert" tone="warning">
              {selectionError}
            </StatusChip>
          ) : null}
        </section>
      ) : null}

      <section
        className={styles.draftSection}
        aria-labelledby="story-draft-title"
        data-locked={templatePending ? 'true' : 'false'}
      >
        <div className={styles.sectionHeader}>
          <div>
            <span className={styles.kicker}>
              <FileText size={16} aria-hidden="true" />
              Draft
            </span>
            <h2 id="story-draft-title">Черновик истории</h2>
          </div>
          <Badge tone={templatePending ? 'warning' : 'success'} title="Статус черновика">
            {templatePending ? 'Недоступно до выбора шаблона' : 'Доступно'}
          </Badge>
        </div>
        <div className={styles.draftSurface}>
          {templatePending ? null : (
            <p>{storySetup.draftMarkdown.trim() || 'Черновик пока пустой.'}</p>
          )}
        </div>
      </section>
    </div>
  );
}
