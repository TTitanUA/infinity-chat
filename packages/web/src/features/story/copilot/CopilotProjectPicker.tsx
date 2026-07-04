import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { EmptyState, IconButton, StatusChip } from '@shared/ui';
import {
  selectStoryProjectsForPicker,
  type StoryProjectPickerItem,
} from './copilot-project-picker-model';
import styles from './copilot-panel.module.css';

export type CopilotProjectPickerProps = {
  readonly onClose: () => void;
  readonly onPick: (projectId: string) => void;
};

/**
 * Треды соавтора ПРОЕКТНЫЕ (`copilot:createThread` требует `projectId`) — на библиотечных
 * маршрутах (`/library*`) панель не может знать проект из URL, поэтому вместо `CopilotPanel`
 * рендерится этот пикер: автор выбирает, в каком story-проекте вести тред, и только тогда хост
 * переключается на обычную панель с выбранным `projectId` (см. `CopilotPanelHost.tsx`).
 * Список — только `interactive-story` (треды соавтора не бывают у чат/roleplay-проектов) и только
 * активные (`projects:list` по умолчанию не включает архивные), свежие по `updatedAt` — сверху.
 */
export function CopilotProjectPicker({ onClose, onPick }: CopilotProjectPickerProps): JSX.Element {
  const [loadState, setLoadState] = useState<
    | { readonly status: 'loading' }
    | { readonly status: 'loaded'; readonly projects: readonly StoryProjectPickerItem[] }
    | { readonly status: 'error' }
  >({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;

    window.infinity.projects
      .list()
      .then((projects) => {
        if (!cancelled) {
          setLoadState({ status: 'loaded', projects: selectStoryProjectsForPicker(projects) });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadState({ status: 'error' });
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <aside aria-label="Соавтор" className={styles.panel}>
      <header className={styles.header}>
        <div className={styles.headerTop}>
          <h2 className={styles.headerTitle}>
            <Sparkles aria-hidden size={16} />
            Соавтор
          </h2>
          <div className={styles.headerActions}>
            <IconButton label="Свернуть панель соавтора" onClick={onClose}>
              <X aria-hidden size={17} />
            </IconButton>
          </div>
        </div>
      </header>

      <div className={styles.body}>
        <p className={styles.emptyState}>
          Соавтор работает в контексте проекта. Выберите, в каком проекте вести тред — предложенные
          шаблоны атрибутов попадут в общую библиотеку.
        </p>

        {loadState.status === 'error' ? (
          <StatusChip dotLabel="Ошибка соавтора" tone="danger">
            Не удалось загрузить список проектов.
          </StatusChip>
        ) : null}

        {loadState.status === 'loaded' && loadState.projects.length === 0 ? (
          <EmptyState title="Пока нет проектов истории — соавтору нужен проект для треда." />
        ) : null}

        {loadState.status === 'loaded' && loadState.projects.length > 0 ? (
          <div className={styles.pickerList}>
            {loadState.projects.map((project) => (
              <button
                className={styles.pickerRow}
                key={project.id}
                onClick={() => onPick(project.id)}
                type="button"
              >
                {project.title}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </aside>
  );
}
