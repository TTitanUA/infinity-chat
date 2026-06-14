import { useEffect, useMemo, useState, type FormEvent, type JSX } from 'react';
import { ArrowLeft, BookOpen, Eye, Save, SlidersHorizontal, Trash2 } from 'lucide-react';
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
import {
  canonStatusOptions,
  createActiveProfileFieldDefinitions,
  createCanonAttributes,
  createCanonForm,
  describeProfileStatus,
  describeVisibility,
  findCanonEntity,
  getErrorMessage,
  getSourceNodeId,
  profileStatusOptions,
  sortProfileFields,
  type CanonAttributesDraft,
  type CanonEntity,
  type CanonForm,
  type CanonProfileStatus,
  type ProfileFieldSchema,
  type StoryProject,
} from './story-canon-screen-model';

type LoadStatus = 'error' | 'loaded' | 'loading' | 'not-found' | 'template-required';
type DeleteStatus = 'deleting' | 'error' | 'idle';
type SaveStatus = 'error' | 'idle' | 'saved' | 'saving';

type StoryCanonScreenProps = {
  readonly canonId: string;
  readonly onBackToProject: () => Promise<void> | void;
  readonly onOpenProfileFields?: () => Promise<void> | void;
  readonly projectId: string;
};

export function StoryCanonScreen({
  canonId,
  onBackToProject,
  onOpenProfileFields,
  projectId,
}: StoryCanonScreenProps): JSX.Element {
  const [entity, setEntity] = useState<CanonEntity | null>(null);
  const [form, setForm] = useState<CanonForm | null>(null);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteErrorMessage, setDeleteErrorMessage] = useState('');
  const [deleteStatus, setDeleteStatus] = useState<DeleteStatus>('idle');
  const [profileFields, setProfileFields] = useState<readonly ProfileFieldSchema[]>([]);
  const [project, setProject] = useState<StoryProject | null>(null);
  const [saveErrorMessage, setSaveErrorMessage] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const sourceNodeId = getSourceNodeId(entity?.attributes) ?? canonId;
  const title = form?.name.trim() || form?.label.trim() || 'Факт канона';
  const activeProfileFieldDefinitions = useMemo(
    () => createActiveProfileFieldDefinitions(profileFields),
    [profileFields],
  );

  useEffect(() => {
    let cancelled = false;

    async function loadCanonScreen(): Promise<void> {
      setLoadStatus('loading');
      setSaveErrorMessage('');
      setSaveStatus('idle');

      try {
        const [loadedProject, loadedFacts, loadedProfileFields] = await Promise.all([
          window.infinity.projects.get({ id: projectId }),
          window.infinity.storyCodex.listEntities({ projectId, kindId: 'rule' }),
          window.infinity.storyCodex.listProfileFields({ projectId, kindId: 'rule' }),
        ]);

        if (cancelled) {
          return;
        }

        if (!loadedProject || loadedProject.type !== 'interactive-story') {
          setLoadStatus('error');
          return;
        }

        if (loadedProject.storySetup?.templateId === null) {
          setProject(loadedProject);
          setLoadStatus('template-required');
          return;
        }

        const loadedEntity = findCanonEntity(loadedFacts, canonId);

        if (!loadedEntity) {
          setProject(loadedProject);
          setLoadStatus('not-found');
          return;
        }

        setEntity(loadedEntity);
        setForm(createCanonForm(loadedEntity));
        setProfileFields(sortProfileFields(loadedProfileFields));
        setProject(loadedProject);
        setLoadStatus('loaded');
      } catch {
        if (!cancelled) {
          setLoadStatus('error');
        }
      }
    }

    void loadCanonScreen();

    return () => {
      cancelled = true;
    };
  }, [canonId, projectId]);

  async function handleSaveCanon(): Promise<void> {
    if (form === null || loadStatus !== 'loaded' || saveStatus === 'saving') {
      return;
    }

    const name = form.name.trim();
    const label = form.label.trim() || name;

    if (name.length === 0) {
      setSaveErrorMessage('Название факта канона обязательно.');
      setSaveStatus('error');
      return;
    }

    setSaveErrorMessage('');
    setSaveStatus('saving');

    try {
      const attributes = createCanonAttributes({
        draft: form.attributes,
        existingAttributes: entity?.attributes,
        name,
        sourceNodeId,
      });
      const savedEntity =
        entity === null
          ? await window.infinity.storyCodex.createEntity({
              projectId,
              kindId: 'rule',
              label,
              summary: form.summary.trim(),
              visibility: form.visibility,
              attributes,
            })
          : await window.infinity.storyCodex.updateEntity({
              projectId,
              id: entity.id,
              label,
              summary: form.summary.trim(),
              visibility: form.visibility,
              attributes,
            });

      setEntity(savedEntity);
      setSaveStatus('saved');
    } catch (error) {
      setSaveErrorMessage(getErrorMessage(error));
      setSaveStatus('error');
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void handleSaveCanon();
  }

  function handleBack(): void {
    void onBackToProject();
  }

  function handleOpenProfileFields(): void {
    void onOpenProfileFields?.();
  }

  function handleDeleteRequest(): void {
    if (loadStatus !== 'loaded' || entity === null) {
      return;
    }

    setDeleteErrorMessage('');
    setDeleteStatus('idle');
    setDeleteConfirmOpen(true);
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
    if (entity === null || deleteStatus === 'deleting') {
      return;
    }

    setDeleteErrorMessage('');
    setDeleteStatus('deleting');

    try {
      await window.infinity.storyCodex.archiveEntity({ projectId, id: entity.id });

      setDeleteConfirmOpen(false);
      setDeleteStatus('idle');
      void onBackToProject();
    } catch (error) {
      setDeleteErrorMessage(getErrorMessage(error));
      setDeleteStatus('error');
    }
  }

  function updateForm(patch: Partial<CanonForm>): void {
    setForm((current) => (current === null ? current : { ...current, ...patch }));
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  function updateAttributes(patch: Partial<CanonAttributesDraft>): void {
    setForm((current) =>
      current === null
        ? current
        : {
            ...current,
            attributes: mergeAttributePatch(current.attributes, patch),
          },
    );
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  return (
    <section aria-labelledby="story-canon-title" className={styles.screen}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <BookOpen size={16} aria-hidden="true" />
            Канон
          </span>
          <h1 id="story-canon-title">{title}</h1>
          <p>{project?.title ?? 'Редактор факта канона'}</p>
        </div>
        <div className={styles.actions}>
          <IconButton label="Назад к пульту" onClick={handleBack}>
            <ArrowLeft size={17} aria-hidden="true" />
          </IconButton>
          {onOpenProfileFields ? (
            <IconButton
              disabled={loadStatus !== 'loaded'}
              label="Настроить поля профиля"
              onClick={handleOpenProfileFields}
            >
              <SlidersHorizontal size={17} aria-hidden="true" />
            </IconButton>
          ) : null}
          <IconButton
            disabled={loadStatus !== 'loaded' || entity === null || deleteStatus === 'deleting'}
            label="Удалить факт канона"
            onClick={handleDeleteRequest}
          >
            <Trash2 size={17} aria-hidden="true" />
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
            onClick={() => void handleSaveCanon()}
            variant="primary"
          >
            <Save size={16} aria-hidden="true" />
            Сохранить факт канона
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
        <DeleteCanonDialog
          canonTitle={title}
          errorMessage={deleteErrorMessage}
          isDeleting={deleteStatus === 'deleting'}
          onCancel={handleDeleteCancel}
          onConfirm={() => void handleDeleteConfirm()}
        />
      ) : null}
    </section>
  );

  function renderContent(): JSX.Element {
    if (loadStatus === 'loading') {
      return <p className={styles.message}>Загружаем факт канона...</p>;
    }

    if (loadStatus === 'template-required') {
      return <p className={styles.message}>Сначала выберите шаблон истории.</p>;
    }

    if (loadStatus === 'not-found') {
      return <p className={styles.message}>Факт канона не найден.</p>;
    }

    if (loadStatus === 'error' || form === null) {
      return <p className={styles.message}>Не удалось открыть экран факта канона.</p>;
    }

    const statusValueOptions = canonStatusOptions.includes(
      form.attributes.status as (typeof canonStatusOptions)[number],
    )
      ? canonStatusOptions
      : [form.attributes.status, ...canonStatusOptions];

    return (
      <main className={styles.layout}>
        <form className={styles.form} onSubmit={handleSubmit}>
          <section className={styles.block}>
            <header>
              <h2>Карточка</h2>
              <p>Шапка факта: UI-метка, название, статус профиля и короткое описание.</p>
            </header>
            <div className={styles.twoColumns}>
              <label className={styles.field}>
                <span>Метка</span>
                <TextInput
                  aria-label="Метка"
                  onChange={(event) => updateForm({ label: event.currentTarget.value })}
                  value={form.label}
                />
              </label>
              <label className={styles.field}>
                <span>Название</span>
                <TextInput
                  aria-label="Название"
                  onChange={(event) => updateForm({ name: event.currentTarget.value })}
                  value={form.name}
                />
              </label>
            </div>
            <div className={styles.twoColumns}>
              <label className={styles.field}>
                <span>Статус профиля</span>
                <select
                  aria-label="Статус профиля"
                  onChange={(event) =>
                    updateAttributes({
                      profileStatus: event.currentTarget.value as CanonProfileStatus,
                    })
                  }
                  value={form.attributes.profileStatus}
                >
                  {profileStatusOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.field}>
                <span>Видимость</span>
                <select
                  aria-label="Видимость"
                  onChange={(event) =>
                    updateForm({ visibility: event.currentTarget.value as StoryEntityVisibility })
                  }
                  value={form.visibility}
                >
                  <option value="assistant-visible">Видно AI</option>
                  <option value="user-visible">Видно пользователю</option>
                  <option value="private">Приватно</option>
                </select>
              </label>
            </div>
            <label className={styles.field}>
              <span>Описание</span>
              <textarea
                aria-label="Описание"
                onChange={(event) => updateForm({ summary: event.currentTarget.value })}
                rows={5}
                value={form.summary}
              />
            </label>
          </section>

          <section className={styles.block}>
            <header>
              <h2>Профиль</h2>
              <p>
                Факт канона держит принятое ограничение истории: точную формулировку, статус, область
                влияния, источник, последствия и возможные конфликты.
              </p>
            </header>
            {activeProfileFieldDefinitions.map((field) => (
              <label className={styles.field} key={field.key}>
                <span>{field.label}</span>
                <small>{field.description}</small>
                {field.key === 'status' ? (
                  <select
                    aria-label={field.key}
                    onChange={(event) => updateAttributes({ status: event.currentTarget.value })}
                    value={form.attributes.status}
                  >
                    {statusValueOptions.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                ) : (
                  <textarea
                    aria-label={field.key}
                    onChange={(event) =>
                      updateAttributes({ [field.key]: event.currentTarget.value })
                    }
                    rows={field.rows ?? 2}
                    value={form.attributes[field.key] ?? ''}
                  />
                )}
              </label>
            ))}
          </section>
        </form>

        <aside aria-label="Сводка факта канона" className={styles.sidebar}>
          <section className={styles.sideBlock}>
            <span className={styles.kicker}>
              <Eye size={15} aria-hidden="true" />
              Snapshot
            </span>
            <h2>Редактор факта канона</h2>
            <dl className={styles.summaryList}>
              <SummaryRow
                label="Статус профиля"
                value={describeProfileStatus(form.attributes.profileStatus)}
              />
              <SummaryRow label="Статус" value={form.attributes.status || 'не задано'} />
              <SummaryRow label="Область" value={form.attributes.scope || 'не задано'} />
              <SummaryRow label="Видимость" value={describeVisibility(form.visibility)} />
              <SummaryRow
                label="Источник"
                value={entity === null ? 'кандидат карты' : 'кодекс истории'}
              />
            </dl>
          </section>

          <section className={styles.sideBlock}>
            <h2>Зачем нужен факт канона</h2>
            <p>
              Принятые факты задают рамки истории: что уже решено и не должно противоречить себе при
              генерации новых сцен, связей и линий.
            </p>
          </section>

          <section className={styles.sideBlock}>
            <h2>Факт</h2>
            <p>{form.attributes.fact || 'Формулировка факта пока не задана.'}</p>
          </section>
        </aside>
      </main>
    );
  }
}

function mergeAttributePatch<TAttributes extends Record<string, string>>(
  attributes: TAttributes,
  patch: Partial<TAttributes>,
): TAttributes {
  const next: Record<string, string> = { ...attributes };

  Object.entries(patch).forEach(([key, value]) => {
    if (typeof value === 'string') {
      next[key] = value;
    }
  });

  return next as TAttributes;
}

function DeleteCanonDialog({
  canonTitle,
  errorMessage,
  isDeleting,
  onCancel,
  onConfirm,
}: {
  readonly canonTitle: string;
  readonly errorMessage: string;
  readonly isDeleting: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}): JSX.Element {
  return (
    <ModalBackdrop>
      <ModalDialog labelledBy="delete-canon-title">
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onCancel}
          title="Удалить факт канона?"
          titleId="delete-canon-title"
        />
        <ModalBody>
          <p>
            Факт канона <strong>{canonTitle}</strong> будет архивирован и исчезнет из активной карты
            истории.
          </p>
          {errorMessage.length > 0 ? (
            <p role="alert" className={styles.saveError}>
              {errorMessage}
            </p>
          ) : null}
        </ModalBody>
        <ModalFooter>
          <Button disabled={isDeleting} onClick={onCancel} variant="ghost">
            Отмена
          </Button>
          <Button disabled={isDeleting} onClick={onConfirm} variant="primary">
            <Trash2 size={16} aria-hidden="true" />
            {isDeleting ? 'Удаляю...' : 'Удалить'}
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}

function SummaryRow({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div className={styles.summaryRow}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
