import { useEffect, useMemo, useState, type FormEvent, type JSX } from 'react';
import { ArrowLeft, Eye, Route, Save, SlidersHorizontal, Trash2 } from 'lucide-react';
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
type StorylineEntity = IpcResponse<'storyCodex:listEntities'>[number];
type ProfileFieldSchema = IpcResponse<'storyCodex:listProfileFields'>[number];
type LoadStatus = 'error' | 'loaded' | 'loading' | 'not-found' | 'template-required';
type DeleteStatus = 'deleting' | 'error' | 'idle';
type SaveStatus = 'error' | 'idle' | 'saved' | 'saving';

type StoryStorylineScreenProps = {
  readonly onBackToProject: () => Promise<void> | void;
  readonly onOpenProfileFields?: () => Promise<void> | void;
  readonly projectId: string;
  readonly storylineId: string;
};

type StorylineProfileStatus = 'candidate' | 'confirmed' | 'draft';
type StorylineProfileFieldKey =
  | 'beats'
  | 'dramatic_question'
  | 'engine'
  | 'entry_point'
  | 'extras'
  | 'related_entities'
  | 'resolution_options'
  | 'stakes'
  | 'state';

type StorylineAttributesDraft = Record<StorylineProfileFieldKey, string> & {
  readonly status: StorylineProfileStatus;
};

type StorylineProfileFieldDefinition = {
  readonly aiEditable?: boolean;
  readonly description: string;
  readonly includeInContext?: boolean;
  readonly key: StorylineProfileFieldKey;
  readonly label: string;
  readonly promptHint?: string;
  readonly rows?: number;
};

type StorylineForm = {
  readonly attributes: StorylineAttributesDraft;
  readonly label: string;
  readonly name: string;
  readonly summary: string;
  readonly visibility: StoryEntityVisibility;
};

const profileStatusOptions = [
  { id: 'draft', label: 'Черновик' },
  { id: 'candidate', label: 'Кандидат' },
  { id: 'confirmed', label: 'Подтверждено' },
] satisfies readonly { readonly id: StorylineProfileStatus; readonly label: string }[];

const storylineStateOptions = ['черновик', 'активна', 'пауза', 'закрыта', 'спорная'] as const;

const storylineProfileFieldKeys = [
  'dramatic_question',
  'engine',
  'stakes',
  'entry_point',
  'beats',
  'resolution_options',
  'related_entities',
  'state',
  'extras',
] satisfies readonly StorylineProfileFieldKey[];

const legacyStorylineFieldKeys = [
  'conflict',
  'progression',
  'resolution_hint',
  'role',
  'status',
] as const;

const profileFieldDefinitions = [
  {
    description:
      'Главная неопределенность линии: вопрос, который сцены постепенно проверяют, а не готовый ответ.',
    key: 'dramatic_question',
    label: 'Драматический вопрос',
    rows: 2,
  },
  {
    description:
      'Что двигает линию вперед: конфликт, желание, тайна, давление, обещание или нерешенная проблема.',
    key: 'engine',
    label: 'Движок',
    rows: 2,
  },
  {
    description: 'Что герои могут потерять или получить, если линия пойдет в разные стороны.',
    key: 'stakes',
    label: 'Ставки',
    rows: 2,
  },
  {
    description: 'Первый триггер линии: сцена, событие или решение, с которого она входит в игру.',
    key: 'entry_point',
    label: 'Вход',
    rows: 2,
  },
  {
    description: 'Опорные биты через «; »: старт, проверка, осложнение, перелом, возможный выход.',
    key: 'beats',
    label: 'Биты',
    rows: 3,
  },
  {
    description:
      'Варианты закрытия линии. Не фиксируй один финал жестко, если исход зависит от игрока.',
    key: 'resolution_options',
    label: 'Варианты развязки',
    rows: 3,
  },
  {
    description: 'Персонажи, группы, локации и факты канона, на которых держится линия.',
    key: 'related_entities',
    label: 'Связанные сущности',
    rows: 2,
  },
  {
    description: 'Рабочее состояние линии для планирования сцен.',
    key: 'state',
    label: 'Состояние линии',
  },
  {
    description: 'Свободные нюансы, которые не помещаются в компактные поля.',
    key: 'extras',
    label: 'Заметки',
    rows: 4,
  },
] satisfies readonly StorylineProfileFieldDefinition[];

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
            attributes: {
              ...current.attributes,
              ...patch,
            },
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
                    value={form.attributes[field.key]}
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
              <SummaryRow label="Статус профиля" value={describeProfileStatus(form.attributes.status)} />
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

function createStorylineForm(entity: StorylineEntity): StorylineForm {
  const attributes = normalizeStorylineAttributes(entity.attributes);
  const label = entity.label;
  const name = getStorylineNarrativeName(entity);
  const summary = entity.summary;

  return {
    attributes,
    label,
    name,
    summary,
    visibility: entity.visibility,
  };
}

function getStorylineNarrativeName(entity: StorylineEntity): string {
  const attributeName = getRecordString(toRecord(entity.attributes), 'name');

  return attributeName || entity.label;
}

function createActiveProfileFieldDefinitions(
  fields: readonly ProfileFieldSchema[],
): readonly StorylineProfileFieldDefinition[] {
  const definitions = sortProfileFields(fields)
    .filter((field) => field.storagePath === `attributes.${field.key}`)
    .flatMap((field) => {
      const key = toStorylineProfileFieldKey(field.key);

      if (key === null) {
        return [];
      }

      const fallbackDefinition = profileFieldDefinitions.find((item) => item.key === key);

      return [
        {
          aiEditable: field.aiEditable,
          description: field.description || fallbackDefinition?.description || '',
          includeInContext: field.includeInContext,
          key,
          label: field.label || fallbackDefinition?.label || key,
          promptHint: field.promptHint,
          ...(fallbackDefinition?.rows === undefined ? {} : { rows: fallbackDefinition.rows }),
        },
      ];
    });

  return definitions.length > 0 ? definitions : profileFieldDefinitions;
}

function createStorylineAttributes({
  draft,
  existingAttributes,
  name,
  sourceNodeId,
}: {
  readonly draft: StorylineAttributesDraft;
  readonly existingAttributes: JsonValue | undefined;
  readonly name: string;
  readonly sourceNodeId: string;
}): Record<string, JsonValue> {
  const existing = toRecord(existingAttributes);
  const attributes: Record<string, JsonValue> = {
    ...existing,
    name,
    profileStatus: draft.status,
    sourceNodeId,
    storyLineProfileVersion: 2,
  };

  legacyStorylineFieldKeys.forEach((key) => {
    delete attributes[key];
  });
  storylineProfileFieldKeys.forEach((key) => {
    const value = draft[key].trim();

    if (value.length > 0) {
      attributes[key] = value;
    } else {
      delete attributes[key];
    }
  });

  return attributes;
}

function normalizeStorylineAttributes(value: JsonValue | undefined): StorylineAttributesDraft {
  const record = toRecord(value);

  return {
    beats: getRecordString(record, 'beats') || getRecordString(record, 'progression'),
    dramatic_question:
      getRecordString(record, 'dramatic_question') || getRecordString(record, 'question'),
    engine:
      getRecordString(record, 'engine') ||
      getRecordString(record, 'conflict') ||
      getRecordString(record, 'role'),
    entry_point: getRecordString(record, 'entry_point') || getRecordString(record, 'entryPoint'),
    extras: getRecordString(record, 'extras'),
    related_entities:
      getRecordString(record, 'related_entities') || getRecordString(record, 'relatedEntities'),
    resolution_options:
      getRecordString(record, 'resolution_options') ||
      getRecordString(record, 'resolution_hint') ||
      getRecordString(record, 'resolutionHint'),
    stakes: getRecordString(record, 'stakes'),
    state: getRecordString(record, 'state') || getRecordString(record, 'status') || 'черновик',
    status: normalizeProfileStatus(getRecordString(record, 'profileStatus')),
  };
}

function findStorylineEntity(
  storylines: readonly StorylineEntity[],
  storylineId: string,
): StorylineEntity | null {
  return (
    storylines.find((storyline) => storyline.id === storylineId) ??
    storylines.find((storyline) => getSourceNodeId(storyline.attributes) === storylineId) ??
    null
  );
}

function sortProfileFields(fields: readonly ProfileFieldSchema[]): readonly ProfileFieldSchema[] {
  return [...fields]
    .filter((field) => field.isEnabled)
    .sort(
      (left, right) => left.sortOrder - right.sortOrder || left.label.localeCompare(right.label),
    );
}

function describeProfileStatus(status: StorylineProfileStatus): string {
  return profileStatusOptions.find((option) => option.id === status)?.label ?? status;
}

function describeVisibility(visibility: StoryEntityVisibility): string {
  switch (visibility) {
    case 'assistant-visible':
      return 'Видно AI';
    case 'private':
      return 'Приватно';
    case 'user-visible':
      return 'Видно пользователю';
  }
}

function normalizeProfileStatus(value: string): StorylineProfileStatus {
  if (value === 'confirmed' || value === 'Подтверждено') {
    return 'confirmed';
  }

  if (value === 'draft' || value === 'Черновик') {
    return 'draft';
  }

  return 'candidate';
}

function isStorylineProfileFieldKey(value: string): value is StorylineProfileFieldKey {
  return storylineProfileFieldKeys.some((fieldKey) => fieldKey === value);
}

function toStorylineProfileFieldKey(value: string): StorylineProfileFieldKey | null {
  return isStorylineProfileFieldKey(value) ? value : null;
}

function getSourceNodeId(attributes: JsonValue | undefined): string | null {
  return getRecordString(toRecord(attributes), 'sourceNodeId') || null;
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

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Неизвестная ошибка.';
}
