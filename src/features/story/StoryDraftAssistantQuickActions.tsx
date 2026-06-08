import type { JSX } from 'react';
import { Button } from '@shared/ui';
import {
  draftQuickActions,
  type DraftQuickAction,
} from './story-draft-assistant-quick-actions-model';
import styles from './StoryDraftAssistantDrawer.module.css';

export function StoryDraftAssistantQuickActions({
  disabled,
  onRun,
}: {
  readonly disabled: boolean;
  readonly onRun: (action: DraftQuickAction) => void;
}): JSX.Element {
  return (
    <section aria-label="Быстрые проверки черновика" className={styles.quickActions}>
      <span>Быстрые проверки</span>
      <div className={styles.quickActionGrid}>
        {draftQuickActions.map((action) => {
          const ActionIcon = action.icon;

          return (
            <Button
              disabled={disabled}
              key={action.id}
              onClick={() => onRun(action)}
              type="button"
              variant="secondary"
            >
              <ActionIcon size={15} aria-hidden="true" />
              {action.label}
            </Button>
          );
        })}
      </div>
    </section>
  );
}
