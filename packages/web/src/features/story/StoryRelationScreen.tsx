import { useEffect, useMemo, useState, type FormEvent, type JSX } from 'react';
import { Archive, ArrowLeft, Link2, Save } from 'lucide-react';
import type { IpcResponse } from '@shared/ipc';
import { Button, IconButton, StatusChip } from '@shared/ui';
import styles from './StoryCharacterScreen.module.css';
import {
  DeleteRelationDialog,
  RelationHistoryList,
  StoryRelationScreenContent,
  type RelationAttributesPatch,
  type RelationFormPatch,
} from './story-relation-screen-ui';
import {
  canHoldStoryRelationPerspective,
  createRelationAttributes,
  createRelationForm,
  createRelationPerspectiveDraft,
  emptyRelationPerspectiveDraft,
  formatStoryEntityRef,
  getRelationDeleteErrorMessage,
  getRelationSaveErrorMessage,
  relationPerspectiveDraftsEqual,
  type RelationForm,
  type RelationPerspectiveDraft,
  type StoryEntity,
  type StoryRelation,
  type StoryRelationHistoryEntry,
} from './story-relation-screen-model';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type LoadStatus = 'error' | 'loaded' | 'loading' | 'not-found' | 'template-required';
type SaveStatus = 'error' | 'idle' | 'saved' | 'saving';
type DeleteStatus = 'deleting' | 'error' | 'idle';

type StoryRelationScreenProps = {
  readonly onBackToProject: () => Promise<void> | void;
  readonly projectId: string;
  readonly relationId: string;
};

export function StoryRelationScreen({
  onBackToProject,
  projectId,
  relationId,
}: StoryRelationScreenProps): JSX.Element {
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteErrorMessage, setDeleteErrorMessage] = useState('');
  const [deleteStatus, setDeleteStatus] = useState<DeleteStatus>('idle');
  const [entities, setEntities] = useState<readonly StoryEntity[]>([]);
  const [form, setForm] = useState<RelationForm | null>(null);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [project, setProject] = useState<StoryProject | null>(null);
  const [relation, setRelation] = useState<StoryRelation | null>(null);
  const [history, setHistory] = useState<readonly StoryRelationHistoryEntry[]>([]);
  const [saveErrorMessage, setSaveErrorMessage] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [sourcePerspective, setSourcePerspective] = useState<RelationPerspectiveDraft>(
    emptyRelationPerspectiveDraft,
  );
  const [targetPerspective, setTargetPerspective] = useState<RelationPerspectiveDraft>(
    emptyRelationPerspectiveDraft,
  );
  const [initialSourcePerspective, setInitialSourcePerspective] = useState<RelationPerspectiveDraft>(
    emptyRelationPerspectiveDraft,
  );
  const [initialTargetPerspective, setInitialTargetPerspective] = useState<RelationPerspectiveDraft>(
    emptyRelationPerspectiveDraft,
  );
  const entityOptions = useMemo(
    () =>
      entities.map((entity) => ({
        id: entity.id,
        kindId: entity.kindId,
        label: formatStoryEntityRef(entity),
      })),
    [entities],
  );
  const title = relation?.relationType.trim() || form?.relationType.trim() || 'Связь';

  useEffect(() => {
    let cancelled = false;

    async function loadRelationScreen(): Promise<void> {
      setLoadStatus('loading');
      setSaveStatus('idle');
      setSaveErrorMessage('');

      try {
        const loadedProject = await window.infinity.projects.get({ id: projectId });

        if (cancelled) {
          return;
        }

        if (!loadedProject || loadedProject.type !== 'interactive-story') {
          setLoadStatus('error');
          return;
        }

        const storySetup = loadedProject.storySetup ?? {
          draftMarkdown: '',
          setupPhase: 'template-pending',
          templateId: null,
        };

        if (storySetup.templateId === null) {
          setProject(loadedProject);
          setLoadStatus('template-required');
          return;
        }

        const [loadedEntities, loadedRelations] = await Promise.all([
          window.infinity.storyCodex.listEntities({ projectId }),
          window.infinity.storyCodex.listRelations({ projectId }),
        ]);

        if (cancelled) {
          return;
        }

        const loadedRelation = loadedRelations.find((item) => item.id === relationId) ?? null;

        // Per-side starting attitudes live in durable L2; one perspectives fetch on the source
        // entity returns both directions (it is holder in one, target in the other).
        const perspectiveStates =
          loadedRelation === null
            ? []
            : await window.infinity.storyCodex.listEntityPerspectives({
                projectId,
                entityId: loadedRelation.sourceEntityId,
              });

        if (cancelled) {
          return;
        }

        // История связи вспомогательна — её сбой не должен ронять редактор. Деградируем до пустой.
        let loadedHistory: readonly StoryRelationHistoryEntry[] = [];

        if (loadedRelation !== null) {
          try {
            loadedHistory = await window.infinity.storyCodex.listRelationHistory({
              projectId,
              relationId: loadedRelation.id,
            });
          } catch {
            loadedHistory = [];
          }
        }

        if (cancelled) {
          return;
        }

        const loadedSourcePerspective =
          loadedRelation === null
            ? emptyRelationPerspectiveDraft
            : createRelationPerspectiveDraft(
                perspectiveStates,
                loadedRelation.sourceEntityId,
                loadedRelation.targetEntityId,
              );
        const loadedTargetPerspective =
          loadedRelation === null
            ? emptyRelationPerspectiveDraft
            : createRelationPerspectiveDraft(
                perspectiveStates,
                loadedRelation.targetEntityId,
                loadedRelation.sourceEntityId,
              );

        setEntities(loadedEntities);
        setProject(loadedProject);
        setRelation(loadedRelation);
        setHistory(loadedHistory);
        setForm(loadedRelation === null ? null : createRelationForm(loadedRelation));
        setSourcePerspective(loadedSourcePerspective);
        setTargetPerspective(loadedTargetPerspective);
        setInitialSourcePerspective(loadedSourcePerspective);
        setInitialTargetPerspective(loadedTargetPerspective);
        setLoadStatus(loadedRelation === null ? 'not-found' : 'loaded');
      } catch {
        if (!cancelled) {
          setLoadStatus('error');
        }
      }
    }

    void loadRelationScreen();

    return () => {
      cancelled = true;
    };
  }, [projectId, relationId]);

  async function handleSaveRelation(): Promise<void> {
    if (form === null || relation === null || loadStatus !== 'loaded' || saveStatus === 'saving') {
      return;
    }

    const relationType = form.relationType.trim();

    if (relationType.length === 0) {
      setSaveErrorMessage('Тип связи обязателен.');
      setSaveStatus('error');
      return;
    }

    if (form.sourceEntityId === form.targetEntityId) {
      setSaveErrorMessage('Выберите две разные сущности.');
      setSaveStatus('error');
      return;
    }

    setSaveStatus('saving');
    setSaveErrorMessage('');

    try {
      const savedRelation = await window.infinity.storyCodex.updateRelation({
        attributes: createRelationAttributes(relation.attributes, form),
        id: relation.id,
        projectId,
        relationType,
        reachJson: form.secret ? { all: false, holders: [] } : { all: true, holders: [] },
      });

      // Persist per-side starting attitudes (durable L2) only when the author edited them, and only
      // for a direction whose holder can actually hold one (a character). A place/item never feels.
      const sourceKindId = entities.find((entity) => entity.id === savedRelation.sourceEntityId)
        ?.kindId;
      const targetKindId = entities.find((entity) => entity.id === savedRelation.targetEntityId)
        ?.kindId;

      if (
        canHoldStoryRelationPerspective(sourceKindId) &&
        !relationPerspectiveDraftsEqual(sourcePerspective, initialSourcePerspective)
      ) {
        await window.infinity.storyCodex.authorRelationPerspective({
          projectId,
          holderEntityId: savedRelation.sourceEntityId,
          targetEntityId: savedRelation.targetEntityId,
          summary: sourcePerspective.summary,
          band: sourcePerspective.band,
        });
        setInitialSourcePerspective(sourcePerspective);
      }

      if (
        canHoldStoryRelationPerspective(targetKindId) &&
        !relationPerspectiveDraftsEqual(targetPerspective, initialTargetPerspective)
      ) {
        await window.infinity.storyCodex.authorRelationPerspective({
          projectId,
          holderEntityId: savedRelation.targetEntityId,
          targetEntityId: savedRelation.sourceEntityId,
          summary: targetPerspective.summary,
          band: targetPerspective.band,
        });
        setInitialTargetPerspective(targetPerspective);
      }

      setRelation(savedRelation);
      setForm(createRelationForm(savedRelation));
      setSaveStatus('saved');
    } catch (error) {
      setSaveErrorMessage(getRelationSaveErrorMessage(error));
      setSaveStatus('error');
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void handleSaveRelation();
  }

  function handleBack(): void {
    void onBackToProject();
  }

  function handleDeleteRequest(): void {
    if (relation === null || loadStatus !== 'loaded') {
      return;
    }

    setDeleteConfirmOpen(true);
    setDeleteErrorMessage('');
    setDeleteStatus('idle');
  }

  function handleDeleteCancel(): void {
    if (deleteStatus === 'deleting') {
      return;
    }

    setDeleteConfirmOpen(false);
    setDeleteErrorMessage('');
    setDeleteStatus('idle');
  }

  async function handleDeleteConfirm(): Promise<void> {
    if (relation === null || deleteStatus === 'deleting') {
      return;
    }

    setDeleteStatus('deleting');
    setDeleteErrorMessage('');

    try {
      await window.infinity.storyCodex.archiveRelation({ id: relation.id, projectId });
      setDeleteConfirmOpen(false);
      setDeleteStatus('idle');
      await onBackToProject();
    } catch (error) {
      setDeleteErrorMessage(getRelationDeleteErrorMessage(error));
      setDeleteStatus('error');
    }
  }

  function updateForm(patch: RelationFormPatch): void {
    setForm((current) => (current === null ? current : { ...current, ...patch }));
  }

  function updateAttributes(patch: RelationAttributesPatch): void {
    setForm((current) =>
      current === null
        ? current
        : {
            ...current,
            attributes: {
              ...current.attributes,
              ...patch,
            },
          },
    );
  }

  function updateSourcePerspective(patch: Partial<RelationPerspectiveDraft>): void {
    setSourcePerspective((current) => ({ ...current, ...patch }));
  }

  function updateTargetPerspective(patch: Partial<RelationPerspectiveDraft>): void {
    setTargetPerspective((current) => ({ ...current, ...patch }));
  }

  return (
    <section aria-labelledby="story-relation-title" className={styles.screen}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <Link2 size={16} aria-hidden="true" />
            Story relation
          </span>
          <h1 id="story-relation-title">Редактор связи</h1>
          <p>{project?.title ?? title}</p>
        </div>
        <div className={styles.actions}>
          {/* Возврат идёт по search-параметру `back` (вики/карта), не всегда на пульт — лейбл
              нейтральный. */}
          <IconButton label="Назад" onClick={handleBack}>
            <ArrowLeft size={17} aria-hidden="true" />
          </IconButton>
          <IconButton
            disabled={loadStatus !== 'loaded' || relation === null || deleteStatus === 'deleting'}
            label="Вывести связь из игры"
            onClick={handleDeleteRequest}
            tone="danger"
          >
            <Archive size={17} aria-hidden="true" />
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
            onClick={() => void handleSaveRelation()}
            variant="primary"
          >
            <Save size={16} aria-hidden="true" />
            Сохранить связь
          </Button>
        </div>
      </header>

      {saveStatus === 'error' && saveErrorMessage.length > 0 ? (
        <p className={styles.saveError} role="alert">
          {saveErrorMessage}
        </p>
      ) : null}

      {renderContent()}

      {deleteConfirmOpen ? (
        <DeleteRelationDialog
          errorMessage={deleteErrorMessage}
          isDeleting={deleteStatus === 'deleting'}
          onCancel={handleDeleteCancel}
          onConfirm={() => void handleDeleteConfirm()}
          relationTitle={title}
        />
      ) : null}
    </section>
  );

  function renderContent(): JSX.Element {
    if (loadStatus === 'loading') {
      return <p className={styles.message}>Загружаем связь...</p>;
    }

    if (loadStatus === 'template-required') {
      return <p className={styles.message}>Сначала выберите шаблон истории.</p>;
    }

    if (loadStatus === 'not-found') {
      return <p className={styles.message}>Связь не найдена.</p>;
    }

    if (loadStatus === 'error' || form === null) {
      return <p className={styles.message}>Не удалось загрузить связь.</p>;
    }

    return (
      <>
        <StoryRelationScreenContent
          entityOptions={entityOptions}
          form={form}
          onAttributesChange={updateAttributes}
          onFormChange={updateForm}
          onSourcePerspectiveChange={updateSourcePerspective}
          onSubmit={handleSubmit}
          onTargetPerspectiveChange={updateTargetPerspective}
          sourcePerspective={sourcePerspective}
          targetPerspective={targetPerspective}
        />
        <RelationHistoryList entries={history} />
      </>
    );
  }
}
