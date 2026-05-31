import { useEffect, useMemo, useState, type FormEvent, type JSX } from 'react';
import { ArrowLeft, Link2, Save, Trash2 } from 'lucide-react';
import type { IpcResponse, JsonValue } from '@shared/ipc';
import type { StoryEntityVisibility } from '@shared/story-codex';
import {
  Button,
  IconButton,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  StatusChip,
  TextInput,
} from '@shared/ui';
import styles from './StoryCharacterScreen.module.css';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type StoryEntity = IpcResponse<'storyCodex:listEntities'>[number];
type StoryRelation = IpcResponse<'storyCodex:listRelations'>[number];
type LoadStatus = 'error' | 'loaded' | 'loading' | 'not-found' | 'template-required';
type SaveStatus = 'error' | 'idle' | 'saved' | 'saving';
type DeleteStatus = 'deleting' | 'error' | 'idle';

type RelationForm = {
  readonly attributes: {
    readonly dynamics: string;
    readonly evidence: string;
    readonly notes: string;
    readonly summary: string;
    readonly tension: string;
  };
  readonly relationType: string;
  readonly sourceEntityId: string;
  readonly strength: string;
  readonly targetEntityId: string;
  readonly visibility: StoryEntityVisibility;
};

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
  const [saveErrorMessage, setSaveErrorMessage] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const entityNameById = useMemo(
    () => new Map(entities.map((entity) => [entity.id, formatStoryEntityRef(entity)] as const)),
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

        setEntities(loadedEntities);
        setProject(loadedProject);
        setRelation(loadedRelation);
        setForm(loadedRelation === null ? null : createRelationForm(loadedRelation));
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
        strength: clampRelationStrength(Number.parseInt(form.strength, 10)),
        visibility: form.visibility,
      });

      setRelation(savedRelation);
      setForm(createRelationForm(savedRelation));
      setSaveStatus('saved');
    } catch (error) {
      setSaveErrorMessage(getErrorMessage(error));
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
      setDeleteErrorMessage(getErrorMessage(error));
      setDeleteStatus('error');
    }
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
          <IconButton label="Назад к пульту" onClick={handleBack}>
            <ArrowLeft size={17} aria-hidden="true" />
          </IconButton>
          <IconButton
            disabled={loadStatus !== 'loaded' || relation === null || deleteStatus === 'deleting'}
            label="Удалить связь"
            onClick={handleDeleteRequest}
            tone="danger"
          >
            <Trash2 size={17} aria-hidden="true" />
          </IconButton>
          {saveStatus === 'saved' ? (
            <StatusChip className={styles.actionStatus} dotLabel="Сохранено" role="status" tone="success">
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
      <form className={styles.form} onSubmit={handleSubmit}>
        <section className={styles.block}>
          <h2>Участники</h2>
          <div className={styles.twoColumns}>
            <label className={styles.field}>
              <span>Откуда</span>
              <select
                disabled
                onChange={(event) => {
                  const value = event.currentTarget.value;

                  setForm((current) =>
                    current === null
                      ? current
                      : { ...current, sourceEntityId: value },
                  );
                }}
                value={form.sourceEntityId}
              >
                {entities.map((entity) => (
                  <option key={entity.id} value={entity.id}>
                    {formatStoryEntityRef(entity)}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.field}>
              <span>Куда</span>
              <select
                disabled
                onChange={(event) => {
                  const value = event.currentTarget.value;

                  setForm((current) =>
                    current === null
                      ? current
                      : { ...current, targetEntityId: value },
                  );
                }}
                value={form.targetEntityId}
              >
                {entities.map((entity) => (
                  <option key={entity.id} value={entity.id}>
                    {formatStoryEntityRef(entity)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <dl className={styles.summaryList}>
            <SummaryRow label="Источник" value={entityNameById.get(form.sourceEntityId) ?? 'Не найдено'} />
            <SummaryRow label="Цель" value={entityNameById.get(form.targetEntityId) ?? 'Не найдено'} />
          </dl>
        </section>

        <section className={styles.block}>
          <h2>Профиль связи</h2>
          <div className={styles.twoColumns}>
            <label className={styles.field}>
              <span>Тип связи</span>
              <TextInput
                aria-label="Тип связи"
                onChange={(event) => {
                  const value = event.currentTarget.value;

                  setForm((current) =>
                    current === null
                      ? current
                      : { ...current, relationType: value },
                  );
                }}
                value={form.relationType}
              />
            </label>
            <label className={styles.field}>
              <span>Сила связи</span>
              <TextInput
                aria-label="Сила связи"
                max={100}
                min={-100}
                onChange={(event) => {
                  const value = event.currentTarget.value;

                  setForm((current) =>
                    current === null ? current : { ...current, strength: value },
                  );
                }}
                type="number"
                value={form.strength}
              />
            </label>
            <label className={styles.field}>
              <span>Видимость</span>
              <select
                onChange={(event) => {
                  const value = event.currentTarget.value as StoryEntityVisibility;

                  setForm((current) =>
                    current === null
                      ? current
                      : {
                          ...current,
                          visibility: value,
                        },
                  );
                }}
                value={form.visibility}
              >
                <option value="assistant-visible">Видна ассистенту</option>
                <option value="user-visible">Видна пользователю</option>
                <option value="private">Скрытая</option>
              </select>
            </label>
          </div>
          <label className={styles.field}>
            <span>Сводка</span>
            <textarea
              onChange={(event) => {
                updateAttributeField('summary', event.currentTarget.value);
              }}
              rows={3}
              value={form.attributes.summary}
            />
          </label>
          <label className={styles.field}>
            <span>Динамика</span>
            <textarea
              onChange={(event) => {
                updateAttributeField('dynamics', event.currentTarget.value);
              }}
              rows={3}
              value={form.attributes.dynamics}
            />
          </label>
          <label className={styles.field}>
            <span>Напряжение</span>
            <textarea
              onChange={(event) => {
                updateAttributeField('tension', event.currentTarget.value);
              }}
              rows={2}
              value={form.attributes.tension}
            />
          </label>
          <label className={styles.field}>
            <span>Основание</span>
            <textarea
              onChange={(event) => {
                updateAttributeField('evidence', event.currentTarget.value);
              }}
              rows={2}
              value={form.attributes.evidence}
            />
          </label>
          <label className={styles.field}>
            <span>Заметки</span>
            <textarea
              onChange={(event) => {
                updateAttributeField('notes', event.currentTarget.value);
              }}
              rows={3}
              value={form.attributes.notes}
            />
          </label>
        </section>
      </form>
    );
  }

  function updateAttributeField(field: keyof RelationForm['attributes'], value: string): void {
    setForm((current) =>
      current === null
        ? current
        : {
            ...current,
            attributes: {
              ...current.attributes,
              [field]: value,
            },
          },
    );
  }
}

function DeleteRelationDialog({
  errorMessage,
  isDeleting,
  onCancel,
  onConfirm,
  relationTitle,
}: {
  readonly errorMessage: string;
  readonly isDeleting: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
  readonly relationTitle: string;
}): JSX.Element {
  return (
    <ModalBackdrop>
      <ModalDialog labelledBy="delete-relation-title">
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onCancel}
          title="Удалить связь"
          titleId="delete-relation-title"
        />
        <ModalBody>
          <p>Связь «{relationTitle}» будет архивирована и исчезнет с карты истории.</p>
          {errorMessage.length > 0 ? (
            <p className={styles.saveError} role="alert">
              {errorMessage}
            </p>
          ) : null}
        </ModalBody>
        <ModalFooter>
          <Button disabled={isDeleting} onClick={onCancel} variant="ghost">
            Отмена
          </Button>
          <Button disabled={isDeleting} onClick={onConfirm} variant="primary">
            {isDeleting ? 'Удаляю...' : 'Удалить'}
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}

function SummaryRow({ label, value }: { readonly label: string; readonly value: string }): JSX.Element {
  return (
    <div className={styles.summaryRow}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function formatStoryEntityRef(entity: StoryEntity): string {
  return `${entity.label} (${entity.refSlug})`;
}

function createRelationForm(relation: StoryRelation): RelationForm {
  const attributes = toRecord(relation.attributes);

  return {
    attributes: {
      dynamics: getRecordString(attributes, 'dynamics'),
      evidence: getRecordString(attributes, 'evidence'),
      notes: getRecordString(attributes, 'notes'),
      summary: getRecordString(attributes, 'summary'),
      tension: getRecordString(attributes, 'tension'),
    },
    relationType: relation.relationType,
    sourceEntityId: relation.sourceEntityId,
    strength: String(relation.strength),
    targetEntityId: relation.targetEntityId,
    visibility: relation.visibility,
  };
}

function createRelationAttributes(
  existingAttributes: JsonValue | undefined,
  form: RelationForm,
): Record<string, JsonValue> {
  const attributes = { ...toRecord(existingAttributes) };

  setStringAttribute(attributes, 'summary', form.attributes.summary);
  setStringAttribute(attributes, 'dynamics', form.attributes.dynamics);
  setStringAttribute(attributes, 'tension', form.attributes.tension);
  setStringAttribute(attributes, 'evidence', form.attributes.evidence);
  setStringAttribute(attributes, 'notes', form.attributes.notes);

  return attributes;
}

function setStringAttribute(
  attributes: Record<string, JsonValue>,
  key: string,
  value: string,
): void {
  const trimmed = value.trim();

  if (trimmed.length === 0) {
    delete attributes[key];
    return;
  }

  attributes[key] = trimmed;
}

function clampRelationStrength(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }

  return Math.max(-100, Math.min(100, value));
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Не удалось сохранить связь.';
}

function getRecordString(record: Record<string, JsonValue>, key: string): string {
  const value = record[key];

  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (Array.isArray(value)) {
    return value
      .map((item) =>
        typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean'
          ? String(item)
          : '',
      )
      .filter(Boolean)
      .join('; ');
  }

  return '';
}

function toRecord(value: JsonValue | undefined): Record<string, JsonValue> {
  if (!isJsonRecord(value)) {
    return {};
  }

  return { ...value };
}

function isJsonRecord(value: JsonValue | undefined): value is Record<string, JsonValue> {
  return (
    value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value)
  );
}
