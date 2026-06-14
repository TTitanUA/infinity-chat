import type { JSX, ReactNode } from 'react';
import { useMemo, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import type { IpcRequest, IpcResponse, UserFacingError } from '@shared/ipc';
import { Button, ModalBackdrop, ModalBody, ModalDialog, ModalHeader } from '@shared/ui';
import {
  buildCompletionReviewSections,
  countApprovedCompletionReviewItems,
  type CompletionReviewSectionSummary,
} from './story-completion-review-sections-model';
import styles from './StorySceneCompletionReviewDialog.module.css';

export type StorySceneCompletionReview = NonNullable<
  IpcResponse<'storyScenes:getCompletionReview'>
>;
export type StorySceneCompletionReviewApplyPayload = Pick<
  IpcRequest<'storyScenes:applyCompletionReview'>,
  'canonEvents' | 'memoryPromotions' | 'patchNotes' | 'sceneSummary'
>;
type Decision = 'approved' | 'rejected';

type StorySceneCompletionReviewDialogProps = {
  readonly error: UserFacingError | null;
  readonly isApplying: boolean;
  readonly onApply: (payload: StorySceneCompletionReviewApplyPayload) => void;
  readonly onClose: () => void;
  readonly review: StorySceneCompletionReview;
};

type StorySceneCompletionReviewEditorProps = {
  readonly cancelLabel?: string;
  readonly error: UserFacingError | null;
  readonly isApplying: boolean;
  readonly onApply: (payload: StorySceneCompletionReviewApplyPayload) => void;
  readonly onCancel: () => void;
  readonly review: StorySceneCompletionReview;
  readonly submitLabel?: string;
};

export function StorySceneCompletionReviewDialog({
  error,
  isApplying,
  onApply,
  onClose,
  review,
}: StorySceneCompletionReviewDialogProps): JSX.Element {
  return (
    <ModalBackdrop>
      <ModalDialog labelledBy="story-completion-title">
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onClose}
          title="Завершение сцены"
          titleId="story-completion-title"
        />
        <ModalBody>
          <StorySceneCompletionReviewEditor
            error={error}
            isApplying={isApplying}
            onApply={onApply}
            onCancel={onClose}
            review={review}
          />
        </ModalBody>
      </ModalDialog>
    </ModalBackdrop>
  );
}

export function StorySceneCompletionReviewEditor({
  cancelLabel = 'Отмена',
  error,
  isApplying,
  onApply,
  onCancel,
  review,
  submitLabel = 'Утвердить выбранное и завершить',
}: StorySceneCompletionReviewEditorProps): JSX.Element {
  const [sceneSummary, setSceneSummary] = useState({
    text: review.sceneSummary.text,
    decision: review.sceneSummary.decision,
  });
  const [memoryPromotions, setMemoryPromotions] = useState(() =>
    review.memoryPromotions.map((item) => ({
      id: item.id,
      content: item.content,
      decision: item.decision,
      pinned: item.pinned,
      priority: item.priority,
      type: item.type,
    })),
  );
  const [canonEvents, setCanonEvents] = useState(() =>
    review.canonEvents.map((item) => ({
      id: item.id,
      decision: item.decision,
      entityLinks: item.entityLinks,
      sceneKey: item.sceneKey,
      storyTime: item.storyTime,
      summary: item.summary,
    })),
  );
  const [patchNotes, setPatchNotes] = useState(() =>
    review.patchNotes.map((item) => ({
      id: item.id,
      decision: item.decision,
      summary: item.summary,
    })),
  );
  const reviewDraft = useMemo(
    () => ({
      sceneSummary,
      memoryPromotions,
      canonEvents,
      patchNotes,
    }),
    [canonEvents, memoryPromotions, patchNotes, sceneSummary],
  );
  const sections = useMemo(
    () =>
      new Map(
        buildCompletionReviewSections(reviewDraft).map((section) => [section.id, section] as const),
      ),
    [reviewDraft],
  );
  const approvedCount = useMemo(
    () => countApprovedCompletionReviewItems(reviewDraft),
    [reviewDraft],
  );

  function submit(): void {
    onApply({
      sceneSummary,
      memoryPromotions,
      canonEvents,
      patchNotes,
    });
  }

  return (
    <div className={styles.editor}>
      <div className={styles.content}>
        {error ? <p className={styles.error}>{error.message}</p> : null}
        <p className={styles.intro}>Выберите, что станет каноном для следующих сцен.</p>
        <CompletionSection section={sections.get('scene-summary')}>
          <ReviewItem
            checked={sceneSummary.decision === 'approved'}
            disabled={isApplying}
            label="Утвердить итог сцены"
            onCheckedChange={(decision) =>
              setSceneSummary((current) => ({
                ...current,
                decision,
              }))
            }
            onTextChange={(text) =>
              setSceneSummary((current) => ({
                ...current,
                text,
              }))
            }
            textAreaLabel="Итог сцены"
            value={sceneSummary.text}
          />
        </CompletionSection>
        <CompletionSection section={sections.get('memory-promotions')}>
          {memoryPromotions.length === 0 ? (
            <p className={styles.quiet}>Нет предложений памяти.</p>
          ) : (
            memoryPromotions.map((item) => (
              <ReviewItem
                checked={item.decision === 'approved'}
                disabled={isApplying}
                key={item.id}
                label={`Память: ${item.content}`}
                onCheckedChange={(decision) =>
                  setMemoryPromotions((current) =>
                    current.map((entry) =>
                      entry.id === item.id ? { ...entry, decision } : entry,
                    ),
                  )
                }
                textAreaLabel={`Текст памяти: ${item.content}`}
                onTextChange={(content) =>
                  setMemoryPromotions((current) =>
                    current.map((entry) =>
                      entry.id === item.id ? { ...entry, content } : entry,
                    ),
                  )
                }
                value={item.content}
              />
            ))
          )}
        </CompletionSection>
        <CompletionSection section={sections.get('canon-events')}>
          {canonEvents.length === 0 ? (
            <p className={styles.quiet}>Нет предложений канона.</p>
          ) : (
            canonEvents.map((item) => (
              <ReviewItem
                checked={item.decision === 'approved'}
                disabled={isApplying}
                key={item.id}
                label={`Канон: ${item.summary}`}
                onCheckedChange={(decision) =>
                  setCanonEvents((current) =>
                    current.map((entry) =>
                      entry.id === item.id ? { ...entry, decision } : entry,
                    ),
                  )
                }
                textAreaLabel={`Текст канона: ${item.summary}`}
                onTextChange={(summary) =>
                  setCanonEvents((current) =>
                    current.map((entry) =>
                      entry.id === item.id ? { ...entry, summary } : entry,
                    ),
                  )
                }
                value={item.summary}
              />
            ))
          )}
        </CompletionSection>
        <CompletionSection section={sections.get('patch-notes')}>
          {patchNotes.length === 0 ? (
            <p className={styles.quiet}>Нет patch notes.</p>
          ) : (
            patchNotes.map((item) => (
              <ReviewItem
                checked={item.decision === 'approved'}
                disabled={isApplying}
                key={item.id}
                label={`Patch note: ${item.summary}`}
                onCheckedChange={(decision) =>
                  setPatchNotes((current) =>
                    current.map((entry) =>
                      entry.id === item.id ? { ...entry, decision } : entry,
                    ),
                  )
                }
                textAreaLabel={`Patch note: ${item.summary}`}
                onTextChange={(summary) =>
                  setPatchNotes((current) =>
                    current.map((entry) =>
                      entry.id === item.id ? { ...entry, summary } : entry,
                    ),
                  )
                }
                value={item.summary}
              />
            ))
          )}
        </CompletionSection>
      </div>
      <div className={styles.footer}>
        <span className={styles.counter}>К применению: {approvedCount}</span>
        <Button disabled={isApplying} onClick={onCancel} variant="secondary">
          <X aria-hidden="true" size={16} />
          {cancelLabel}
        </Button>
        <Button disabled={isApplying} onClick={submit}>
          <CheckCircle2 aria-hidden="true" size={16} />
          {submitLabel}
        </Button>
      </div>
    </div>
  );
}

function CompletionSection({
  children,
  section,
}: {
  readonly children: ReactNode;
  readonly section: CompletionReviewSectionSummary | undefined;
}): JSX.Element | null {
  if (section === undefined) {
    return null;
  }

  return (
    <section className={styles.section}>
      <div className={styles.sectionHeader}>
        <div className={styles.sectionTitleGroup}>
          <h3>{section.title}</h3>
          <p className={styles.sectionDescription}>{section.description}</p>
        </div>
        <span className={styles.sectionCounter}>{section.counterLabel}</span>
      </div>
      <div className={styles.items}>{children}</div>
    </section>
  );
}

function ReviewItem({
  checked,
  disabled,
  label,
  onCheckedChange,
  onTextChange,
  textAreaLabel,
  value,
}: {
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly label: string;
  readonly onCheckedChange: (decision: Decision) => void;
  readonly onTextChange: (value: string) => void;
  readonly textAreaLabel: string;
  readonly value: string;
}): JSX.Element {
  return (
    <div className={styles.item}>
      <label className={styles.checkboxLabel}>
        <input
          checked={checked}
          disabled={disabled}
          onChange={(event) =>
            onCheckedChange(event.currentTarget.checked ? 'approved' : 'rejected')
          }
          type="checkbox"
        />
        <span>{label}</span>
      </label>
      <textarea
        aria-label={textAreaLabel}
        className={styles.textarea}
        disabled={disabled}
        onChange={(event) => onTextChange(event.currentTarget.value)}
        value={value}
      />
    </div>
  );
}
