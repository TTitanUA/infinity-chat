import { useMemo, type JSX } from 'react';
import type { StoryCompletionReviewPacket } from '@shared/story-completion';
import { buildCompletionReviewReadOnlyView } from './story-completion-review-readonly-model';
import styles from './StorySceneCompletionReviewScreen.module.css';

export function StorySceneCompletionReviewReadOnlyView({
  review,
}: {
  readonly review: StoryCompletionReviewPacket;
}): JSX.Element {
  const view = useMemo(() => buildCompletionReviewReadOnlyView(review), [review]);

  return (
    <section aria-label="Итог завершённой сцены" className={styles.stepEditor}>
      <p className={styles.hint}>
        Сцена завершена. Это итог и принятые записи — только для просмотра.
      </p>
      <section className={styles.stepSection}>
        <div className={styles.stepHeader}>
          <h2>Итог сцены</h2>
          <span className={view.sceneSummaryApplied ? styles.statusComplete : styles.statusPending}>
            {view.sceneSummaryApplied ? 'Сохранено в канон' : 'Не сохранено'}
          </span>
        </div>
        <p className={styles.quiet}>{view.sceneSummary}</p>
      </section>

      {view.sections.map((section) => (
        <section className={styles.stepSection} key={section.id}>
          <div className={styles.stepHeader}>
            <h2>{section.title}</h2>
            <span className={styles.statusComplete}>{section.entries.length}</span>
          </div>
          <div className={styles.stepItems}>
            {section.entries.map((entry) => (
              <article className={styles.reviewItem} key={entry.id}>
                <p className={styles.checkboxLabel}>{entry.primary}</p>
                {entry.secondary ? <p className={styles.quiet}>{entry.secondary}</p> : null}
                {entry.meta.length > 0 ? (
                  <div className={styles.metaList}>
                    {entry.meta.map((meta) => (
                      <span key={meta}>{meta}</span>
                    ))}
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        </section>
      ))}
    </section>
  );
}
