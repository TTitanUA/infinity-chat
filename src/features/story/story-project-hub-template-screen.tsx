import type { JSX } from 'react';
import { BookOpen, FileText, Settings } from 'lucide-react';
import { Badge, Button, IconButton, StatusChip } from '@shared/ui';
import { sliceOfLifeStoryHubTemplate } from './story-project-hub-content';
import styles from './story-project-hub-template-screen.module.css';

export type StoryTemplateSelectionScreenProps = {
  readonly isSelectingTemplate: boolean;
  readonly onProjectSettingsOpen: () => void;
  readonly onSelectTemplate: () => void;
  readonly projectTitle: string;
  readonly selectionError: string | null;
};

export function StoryTemplateSelectionScreen({
  isSelectingTemplate,
  onProjectSettingsOpen,
  onSelectTemplate,
  projectTitle,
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
          <h1 id="project-title">{projectTitle}</h1>
        </div>
        <IconButton label="Настройки проекта" onClick={onProjectSettingsOpen}>
          <Settings size={17} aria-hidden="true" />
        </IconButton>
      </header>

      <section className={styles.templatePicker} aria-labelledby="story-template-picker-title">
        <aside className={styles.templateListPanel} aria-labelledby="story-template-list-title">
          <h2 id="story-template-list-title">Шаблоны</h2>
          <ul aria-label="Шаблоны историй" className={styles.templateList}>
            <li>
              <button
                aria-current="true"
                aria-label={sliceOfLifeStoryHubTemplate.name}
                className={styles.templateListItem}
                disabled={isSelectingTemplate}
                onClick={onSelectTemplate}
                type="button"
              >
                <span>{sliceOfLifeStoryHubTemplate.name}</span>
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
          <h3>{sliceOfLifeStoryHubTemplate.name}</h3>
          <p className={styles.templateSummary}>{sliceOfLifeStoryHubTemplate.summary}</p>
          <p>{sliceOfLifeStoryHubTemplate.description}</p>
          <ul className={styles.templateDetailsList}>
            {sliceOfLifeStoryHubTemplate.details.map((detail) => (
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
