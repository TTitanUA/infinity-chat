import type { JSX } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalBackdrop, ModalBody, ModalDialog, ModalHeader } from '@shared/ui';
import type { ChatContextState } from './chat-context-state-model';
import {
  formatContextPercent,
  formatTokenCount,
  formatTokenSource,
} from './chat-context-state-model';
import styles from './ChatScreen.module.css';

type ContextUsageDialogProps = {
  readonly state: ChatContextState;
  readonly onClose: () => void;
};

type ContextReport = ChatContextState['preview'];
type ContextReportSegment = ContextReport['segments'][number];
type ContextReportDecision = ContextReport['decisions'][number];

function formatReportTokenCount(value: number | undefined, unavailableLabel: string): string {
  return typeof value === 'number' ? formatTokenCount(value) : unavailableLabel;
}

function formatReportSegmentKey(
  title: string,
  segment: ContextReportSegment,
  index: number,
): string {
  return `${title}:${segment.id}:${index}:${segment.tokenCountAfter ?? 'x'}`;
}

function formatReportDecisionKey(
  title: string,
  decision: ContextReportDecision,
  index: number,
): string {
  return `${title}:${decision.segmentId}:${decision.action}:${index}:${decision.reason}`;
}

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
          <section className={styles.contextDebugSection}>
            <header className={styles.contextDebugHeader}>
              <h3>{t('chat.contextTokenizerTitle')}</h3>
              <span>{formatTokenSource(state.tokenizer.source)}</span>
            </header>
            <dl className={styles.contextDebugRows}>
              <div>
                <dt>{t('chat.contextTokenizerSource')}</dt>
                <dd>{formatTokenSource(state.tokenizer.source)}</dd>
              </div>
              <div>
                <dt>{t('chat.contextTokenizerId')}</dt>
                <dd>{state.tokenizer.tokenizer.id}</dd>
              </div>
            </dl>
          </section>
          <ContextReportView report={state.preview} title={t('chat.contextPreviewTitle')} />
          {state.lastRun === null ? null : (
            <ContextReportView report={state.lastRun} title={t('chat.contextLastRunTitle')} />
          )}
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

function ContextReportView({
  report,
  title,
}: {
  readonly report: ContextReport;
  readonly title: string;
}): JSX.Element {
  const { t } = useTranslation();
  const unavailableLabel = t('chat.contextUnavailable');

  return (
    <section className={styles.contextDebugSection}>
      <header className={styles.contextDebugHeader}>
        <h3>{title}</h3>
        <span>{formatTokenSource(report.source)}</span>
      </header>
      <dl className={styles.contextDebugRows}>
        <div>
          <dt>{t('chat.contextTotalTokens')}</dt>
          <dd>{formatTokenCount(report.totalInputTokens)}</dd>
        </div>
      </dl>
      <ul className={styles.contextDebugSegmentList}>
        {report.segments.map((segment, index) => (
          <li
            className={styles.contextDebugSegmentItem}
            key={formatReportSegmentKey(title, segment, index)}
          >
            <div className={styles.contextDebugSegmentHeader}>
              <span>{segment.label}</span>
              <span>{formatTokenSource(segment.source)}</span>
            </div>
            <div className={styles.contextDebugSegmentMeta}>
              <span>
                {t('chat.contextBeforeCount', {
                  value: formatReportTokenCount(segment.tokenCountBefore, unavailableLabel),
                })}
              </span>
              <span>
                {t('chat.contextAfterCount', {
                  value: formatReportTokenCount(segment.tokenCountAfter, unavailableLabel),
                })}
              </span>
              <span>
                {segment.included ? t('chat.contextIncluded') : t('chat.contextDropped')}
              </span>
              {segment.budget === null ? null : (
                <span>{t('chat.contextBudget', { value: formatTokenCount(segment.budget) })}</span>
              )}
            </div>
          </li>
        ))}
      </ul>
      {report.decisions.length === 0 ? null : (
        <ul className={styles.contextDebugDecisionList}>
          {report.decisions.map((decision, index) => (
            <li key={formatReportDecisionKey(title, decision, index)}>
              <span>{decision.action}</span>
              <span>{decision.reason}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
