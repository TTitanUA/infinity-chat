import { useEffect, useMemo, useState, type FormEvent, type JSX } from 'react';
import { ArrowLeft, Eye, Route, Save, SlidersHorizontal, Trash2 } from 'lucide-react';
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
  createActiveProfileFieldDefinitions,
  createStorylineAttributes,
  createStorylineForm,
  describeProfileStatus,
  describeVisibility,
  findStorylineEntity,
  getErrorMessage,
  getSourceNodeId,
  profileStatusOptions,
  sortProfileFields,
  storylineStateOptions,
  type ProfileFieldSchema,
  type StoryProject,
  type StorylineAttributesDraft,
  type StorylineEntity,
  type StorylineForm,
  type StorylineProfileStatus,
} from './story-storyline-screen-model';

type LoadStatus = 'error' | 'loaded' | 'loading' | 'not-found' | 'template-required';
type DeleteStatus = 'deleting' | 'error' | 'idle';
type SaveStatus = 'error' | 'idle' | 'saved' | 'saving';

type StoryStorylineScreenProps = {
  readonly onBackToProject: () => Promise<void> | void;
  readonly onOpenProfileFields?: () => Promise<void> | void;
  readonly projectId: string;
  readonly storylineId: string;
};

export function StoryStorylineScreen({
  onBackToProject,
  onOpenProfileFields,
  projectId,
  storylineId,
}: StoryStorylineScreenProps): JSX.Element {
  const [entity, setEntity] = useState<StorylineEntity | null>(null);
  const [form, setForm] = useState<StorylineForm | null>(null);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteErrorMessage, setDeleteErrorMessage] = useState('');
  const [deleteStatus, setDeleteStatus] = useState<DeleteStatus>('idle');
  const [profileFields, setProfileFields] = useState<readonly ProfileFieldSchema[]>([]);
  const [project, setProject] = useState<StoryProject | null>(null);
  const [saveErrorMessage, setSaveErrorMessage] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const sourceNodeId = getSourceNodeId(entity?.attributes) ?? storylineId;
  const title = form?.name.trim() || form?.label.trim() || 'Линия истории';
  const activeProfileFieldDefinitions = useMemo(
    () => createActiveProfileFieldDefinitions(profileFields),
    [profileFields],
  );

  useEffect(() => {
    let cancelled = false;

    async function loadStorylineScreen(): Promise<void> {
      setLoadStatus('loading');
      setSaveErrorMessage('');
      setSaveStatus('idle');

      try {
        const [loadedProject, loadedStorylines, loadedProfileFields] = await Promise.all([
          window.infinity.projects.get({ id: projectId }),
          window.infinity.storyCodex.listEntities({ projectId, kindId: 'quest' }),
          window.infinity.storyCodex.listProfileFields({ projectId, kindId: 'quest' }),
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

        const loadedEntity = findStorylineEntity(loadedStorylines, storylineId);

        if (!loadedEntity) {
          setProject(loadedProject);
          setLoadStatus('not-found');
          return;
        }

        setEntity(loadedEntity);
        setForm(createStorylineForm(loadedEntity));
        setProfileFields(sortProfileFields(loadedProfileFields));
        setProject(loadedProject);
        setLoadStatus('loaded');
      } catch {
        if (!cancelled) {
          setLoadStatus('error');
        }
      }
    }

    void loadStorylineScreen();

    return () => {
      cancelled = true;
    };
  }, [projectId, storylineId]);

  async function handleSaveStoryline(): Promise<void> {
    if (form === null || loadStatus !== 'loaded' || saveStatus === 'saving') {
      return;
    }

    const name = form.name.trim();
    const label = form.label.trim() || name;

    if (name.length === 0) {
      setSaveErrorMessage('Название линии истории обязательно.');
      setSaveStatus('error');
      return;
    }

    setSaveErrorMessage('');
    setSaveStatus('saving');

    try {
      const attributes = createStorylineAttributes({
        draft: form.attributes,
        existingAttributes: entity?.attributes,
        name,
        sourceNodeId,
      });
      const savedEntity =
        entity === null
          ? await window.infinity.storyCodex.createEntity({
              projectId,
              kindId: 'quest',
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
    void handleSaveStoryline();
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

  function updateForm(patch: Partial<StorylineForm>): void {
    setForm((current) => (current === null ? current : { ...current, ...patch }));
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  function updateAttributes(patch: Partial<StorylineAttributesDraft>): void {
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
    <section aria-labelledby="story-storyline-title" className={styles.screen}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <Route size={16} aria-hidden="true" />
            Story line
          </span>
          <h1 id="story-storyline-title">{title}</h1>
          <p>{project?.title ?? 'Редактор линии истории'}</p>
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
            label="Удалить линию истории"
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
            onClick={() => void handleSaveStoryline()}
            variant="primary"
          >
            <Save size={16} aria-hidden="true" />
            Сохранить линию истории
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
        <DeleteStorylineDialog
          errorMessage={deleteErrorMessage}
          isDeleting={deleteStatus === 'deleting'}
          onCancel={handleDeleteCancel}
          onConfirm={() => void handleDeleteConfirm()}
          storylineTitle={title}
        />
      ) : null}
    </section>
  );

  function renderContent(): JSX.Element {
    if (loadStatus === 'loading') {
      return <p className={styles.message}>Загружаем линию истории...</p>;
    }

    if (loadStatus === 'template-required') {
      return <p className={styles.message}>Сначала выберите шаблон истории.</p>;
    }

    if (loadStatus === 'not-found') {
      return <p className={styles.message}>Линия истории не найдена.</p>;
    }

    if (loadStatus === 'error' || form === null) {
      return <p className={styles.message}>Не удалось открыть экран линии истории.</p>;
    }

    return (
      <main className={styles.layout}>
        <form className={styles.form} onSubmit={handleSubmit}>
          <section className={styles.block}>
            <header>
              <h2>Карточка</h2>
              <p>Шапка линии: UI-метка, название, статус профиля и короткое описание.</p>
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
                      status: event.currentTarget.value as StorylineProfileStatus,
                    })
                  }
                  value={form.attributes.status}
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
                Линия истории держит долгую драматическую нить между сценами: вопрос, движок,
                ставки, опорные биты и возможные развязки.
              </p>
            </header>
            {activeProfileFieldDefinitions.map((field) => (
              <label className={styles.field} key={field.key}>
                <span>{field.label}</span>
                <small>{field.description}</small>
                {field.key === 'state' ? (
                  <select
                    aria-label={field.key}
                    onChange={(event) => updateAttributes({ state: event.currentTarget.value })}
                    value={form.attributes.state}
                  >
                    {storylineStateOptions.map((option) => (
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

        <aside aria-label="Сводка линии истории" className={styles.sidebar}>
          <section className={styles.sideBlock}>
            <span className={styles.kicker}>
              <Eye size={15} aria-hidden="true" />
              Snapshot
            </span>
            <h2>Редактор линии истории</h2>
            <dl className={styles.summaryList}>
              <SummaryRow
                label="Статус профиля"
                value={describeProfileStatus(form.attributes.status)}
              />
              <SummaryRow label="Состояние" value={form.attributes.state || 'не задано'} />
              <SummaryRow label="Движок" value={form.attributes.engine || 'не задано'} />
              <SummaryRow label="Видимость" value={describeVisibility(form.visibility)} />
              <SummaryRow
                label="Источник"
                value={entity === null ? 'кандидат карты' : 'кодекс истории'}
              />
            </dl>
          </section>

          <section className={styles.sideBlock}>
            <h2>Зачем нужна линия истории</h2>
            <p>
              Она связывает будущие сцены в арку: показывает, какой вопрос еще открыт, что
              подталкивает события и какие развилки нельзя потерять при генерации.
            </p>
          </section>

          <section className={styles.sideBlock}>
            <h2>Опорные биты</h2>
            <p>{form.attributes.beats || 'Биты пока не заданы.'}</p>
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

function DeleteStorylineDialog({
  errorMessage,
  isDeleting,
  onCancel,
  onConfirm,
  storylineTitle,
}: {
  readonly errorMessage: string;
  readonly isDeleting: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
  readonly storylineTitle: string;
}): JSX.Element {
  return (
    <ModalBackdrop>
      <ModalDialog labelledBy="delete-storyline-title">
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onCancel}
          title="Удалить линию истории?"
          titleId="delete-storyline-title"
        />
        <ModalBody>
          <p>
            Линия истории <strong>{storylineTitle}</strong> будет архивирована и исчезнет из
            активной карты истории.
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
