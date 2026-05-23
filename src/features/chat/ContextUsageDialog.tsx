import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalBackdrop, ModalBody, ModalDialog, ModalHeader } from '@shared/ui';
import type { ChatContextState } from './chat-context-state-model';
import { formatContextPercent, formatTokenCount } from './chat-context-state-model';
import styles from './ChatScreen.module.css';

type ContextUsageDialogProps = {
  readonly state: ChatContextState;
  readonly onClose: () => void;
};

export function ContextUsageDialog({ state, onClose }: ContextUsageDialogProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <ModalBackdrop>
      <ModalDialog className={styles.contextUsageDialog} labelledBy="context-usage-title">
        <ModalHeader
          closeLabel={t('common.cancel')}
          onClose={onClose}
          title={t('chat.contextTitle')}
          titleId="context-usage-title"
        />
        <ModalBody className={styles.contextUsageBody}>
          <div className={styles.contextUsageSummary}>
            <strong>{state.model.displayName}</strong>
            <span>{formatContextPercent(state)}%</span>
          </div>
          <dl className={styles.contextUsageStats}>
            <div>
              <dt>Контекстное окно</dt>
              <dd>{formatTokenCount(state.budget.contextWindow)}</dd>
            </div>
            <div>
              <dt>Входной бюджет</dt>
              <dd>{formatTokenCount(state.budget.inputBudget)}</dd>
            </div>
          </dl>
          <ul className={styles.contextSegmentList}>
            {state.segments.map((segment) => (
              <li className={styles.contextSegmentItem} key={segment.id}>
                <span>{segment.label}</span>
                <span>{formatTokenCount(segment.tokenEstimate)}</span>
              </li>
            ))}
          </ul>
          <p className={styles.contextApproximateNote}>{t('chat.contextApproximateNote')}</p>
        </ModalBody>
      </ModalDialog>
    </ModalBackdrop>
  );
}
