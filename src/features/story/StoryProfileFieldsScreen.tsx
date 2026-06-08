import { useEffect, useMemo, useState, type FormEvent, type JSX } from 'react';
import { ArrowLeft, Database, Lock, Plus, SlidersHorizontal } from 'lucide-react';
import type { IpcResponse } from '@shared/ipc';
import { Button, IconButton, StatusChip } from '@shared/ui';
import styles from './StoryProfileFieldsScreen.module.css';
import {
  createEmptyProfileFieldForm,
  createProfileFieldKeySuggestion,
  describeFieldType,
  describeProfileFieldValueFormat,
  fieldTypeOptions,
  getProfileFieldsErrorMessage,
  getProfileFieldsKindLabel,
  isProfileFieldKey,
  normalizeProfileFieldsKindId,
  sortProfileFields,
  valueFormatOptions,
  type NewProfileFieldForm,
  type StoryProfileField,
} from './story-profile-fields-screen-model';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type LoadStatus = 'loading' | 'loaded' | 'template-required' | 'not-found' | 'error';
type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

type StoryProfileFieldsScreenProps = {
  readonly kindId: string;
  readonly onBackToProject: () => Promise<void> | void;
  readonly projectId: string;
};

export function StoryProfileFieldsScreen({
  kindId,
  onBackToProject,
  projectId,
}: StoryProfileFieldsScreenProps): JSX.Element {
  const normalizedKindId = useMemo(() => normalizeProfileFieldsKindId(kindId), [kindId]);
  const [fields, setFields] = useState<readonly StoryProfileField[]>([]);
  const [isCreateFormOpen, setIsCreateFormOpen] = useState(false);
  const [isNewFieldKeyTouched, setIsNewFieldKeyTouched] = useState(false);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [newFieldForm, setNewFieldForm] = useState<NewProfileFieldForm>(() =>
    createEmptyProfileFieldForm(),
  );
  const [project, setProject] = useState<StoryProject | null>(null);
  const [saveErrorMessage, setSaveErrorMessage] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const kindLabel = getProfileFieldsKindLabel(normalizedKindId);
  const enabledCount = fields.filter((field) => field.isEnabled).length;

  useEffect(() => {
    let cancelled = false;

    async function loadProfileFields(): Promise<void> {
      setLoadStatus('loading');
      setSaveErrorMessage('');
      setSaveStatus('idle');

      if (normalizedKindId === null) {
        setLoadStatus('not-found');
        return;
      }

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

        setProject(loadedProject);

        if (storySetup.templateId === null) {
          setLoadStatus('template-required');
          return;
        }

        const loadedFields = await window.infinity.storyCodex.listProfileFields({
          projectId,
          kindId: normalizedKindId,
          includeDisabled: true,
        });

        if (cancelled) {
          return;
        }

        setFields(sortProfileFields(loadedFields));
        setLoadStatus('loaded');
      } catch {
        if (!cancelled) {
          setLoadStatus('error');
        }
      }
    }

    void loadProfileFields();

    return () => {
      cancelled = true;
    };
  }, [normalizedKindId, projectId]);

  function handleBack(): void {
    void onBackToProject();
  }

  async function handleFieldEnabledChange(field: StoryProfileField, isEnabled: boolean) {
    if (field.isSystem || saveStatus === 'saving') {
      return;
    }

    setSaveStatus('saving');
    setSaveErrorMessage('');

    try {
      const updatedField = await window.infinity.storyCodex.updateProfileField({
        projectId,
        fieldId: field.id,
        isEnabled,
      });

      setFields((current) =>
        sortProfileFields(
          current.map((item) => (item.id === updatedField.id ? updatedField : item)),
        ),
      );
      setSaveStatus('saved');
    } catch (error) {
      setSaveErrorMessage(getProfileFieldsErrorMessage(error));
      setSaveStatus('error');
    }
  }

  async function handleCreateField(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (normalizedKindId === null || saveStatus === 'saving') {
      return;
    }

    const label = newFieldForm.label.trim();
    const key = newFieldForm.key.trim();
    const description = newFieldForm.description.trim();
    const promptHint = newFieldForm.promptHint.trim();

    if (label.length === 0) {
      setSaveErrorMessage('Укажите название поля.');
      setSaveStatus('error');
      return;
    }

    if (!isProfileFieldKey(key)) {
      setSaveErrorMessage('Ключ поля должен быть в формате latin_snake_case.');
      setSaveStatus('error');
      return;
    }

    setSaveStatus('saving');
    setSaveErrorMessage('');

    try {
      const createdField = await window.infinity.storyCodex.createProfileField({
        aiEditable: newFieldForm.aiEditable,
        description,
        fieldType: newFieldForm.fieldType,
        includeInContext: newFieldForm.includeInContext,
        isEnabled: true,
        isRequired: newFieldForm.isRequired,
        key,
        kindId: normalizedKindId,
        label,
        projectId,
        promptHint,
        settings: {},
        valueFormat: newFieldForm.valueFormat,
      });

      setFields((current) => sortProfileFields([...current, createdField]));
      setNewFieldForm(createEmptyProfileFieldForm());
      setIsCreateFormOpen(false);
      setIsNewFieldKeyTouched(false);
      setSaveStatus('saved');
    } catch (error) {
      setSaveErrorMessage(getProfileFieldsErrorMessage(error));
      setSaveStatus('error');
    }
  }

  function handleNewFieldLabelChange(value: string): void {
    setNewFieldForm((current) => ({
      ...current,
      key: isNewFieldKeyTouched ? current.key : createProfileFieldKeySuggestion(value),
      label: value,
    }));
  }

  return (
    <section aria-labelledby="story-profile-fields-title" className={styles.screen}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <SlidersHorizontal size={16} aria-hidden="true" />
            Story profile fields
          </span>
          <h1 id="story-profile-fields-title">Поля профиля: {kindLabel}</h1>
          {project ? <p>{project.title}</p> : null}
        </div>
        <div className={styles.actions}>
          {loadStatus === 'loaded' ? (
            <Button
              onClick={() => {
                setIsCreateFormOpen((current) => !current);
                setSaveErrorMessage('');
                setSaveStatus('idle');
              }}
            >
              <Plus size={16} aria-hidden="true" />
              Добавить поле
            </Button>
          ) : null}
          <IconButton label="Назад к пульту" onClick={handleBack}>
            <ArrowLeft size={17} aria-hidden="true" />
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
        </div>
      </header>

      {saveStatus === 'error' && saveErrorMessage.length > 0 ? (
        <p className={styles.saveError} role="alert">
          {saveErrorMessage}
        </p>
      ) : null}

      {renderContent()}
    </section>
  );

  function renderContent(): JSX.Element {
    if (loadStatus === 'loading') {
      return <p className={styles.message}>Загружаем поля профиля...</p>;
    }

    if (loadStatus === 'template-required') {
      return <p className={styles.message}>Сначала выберите шаблон истории.</p>;
    }

    if (loadStatus === 'not-found') {
      return <p className={styles.message}>Тип сущности не найден.</p>;
    }

    if (loadStatus === 'error') {
      return <p className={styles.message}>Не удалось открыть настройки полей профиля.</p>;
    }

    return (
      <main className={styles.layout}>
        <div className={styles.fieldsColumn}>
          {isCreateFormOpen ? (
            <form
              aria-label="Новое поле профиля"
              className={styles.createFieldForm}
              onSubmit={(event) => void handleCreateField(event)}
            >
              <header>
                <div>
                  <span className={styles.kicker}>custom field</span>
                  <h2>Новое поле</h2>
                </div>
              </header>
              <div className={styles.formGrid}>
                <label className={styles.formField}>
                  <span>Название поля</span>
                  <input
                    onChange={(event) => handleNewFieldLabelChange(event.currentTarget.value)}
                    placeholder="Например: Боевой стиль"
                    value={newFieldForm.label}
                  />
                </label>
                <label className={styles.formField}>
                  <span>Ключ поля</span>
                  <input
                    onChange={(event) => {
                      const { value } = event.currentTarget;

                      setIsNewFieldKeyTouched(true);
                      setNewFieldForm((current) => ({
                        ...current,
                        key: value,
                      }));
                    }}
                    placeholder="combat_style"
                    value={newFieldForm.key}
                  />
                </label>
                <label className={styles.formField}>
                  <span>Тип поля</span>
                  <select
                    onChange={(event) => {
                      const { value } = event.currentTarget;

                      setNewFieldForm((current) => ({
                        ...current,
                        fieldType: value as StoryProfileField['fieldType'],
                      }));
                    }}
                    value={newFieldForm.fieldType}
                  >
                    {fieldTypeOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={styles.formField}>
                  <span>Формат значения</span>
                  <select
                    onChange={(event) => {
                      const { value } = event.currentTarget;

                      setNewFieldForm((current) => ({
                        ...current,
                        valueFormat: value as StoryProfileField['valueFormat'],
                      }));
                    }}
                    value={newFieldForm.valueFormat}
                  >
                    {valueFormatOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className={styles.formField}>
                <span>Описание поля</span>
                <textarea
                  onChange={(event) => {
                    const { value } = event.currentTarget;

                    setNewFieldForm((current) => ({
                      ...current,
                      description: value,
                    }));
                  }}
                  placeholder="Что хранится в этом поле и как его заполнять."
                  rows={3}
                  value={newFieldForm.description}
                />
              </label>
              <label className={styles.formField}>
                <span>Подсказка AI</span>
                <textarea
                  onChange={(event) => {
                    const { value } = event.currentTarget;

                    setNewFieldForm((current) => ({
                      ...current,
                      promptHint: value,
                    }));
                  }}
                  placeholder="Опциональная инструкция для ассистентов."
                  rows={2}
                  value={newFieldForm.promptHint}
                />
              </label>
              <div className={styles.formToggles}>
                <label className={styles.toggle}>
                  <input
                    checked={newFieldForm.aiEditable}
                    onChange={(event) => {
                      const { checked } = event.currentTarget;

                      setNewFieldForm((current) => ({
                        ...current,
                        aiEditable: checked,
                      }));
                    }}
                    type="checkbox"
                  />
                  <span>AI может править</span>
                </label>
                <label className={styles.toggle}>
                  <input
                    checked={newFieldForm.includeInContext}
                    onChange={(event) => {
                      const { checked } = event.currentTarget;

                      setNewFieldForm((current) => ({
                        ...current,
                        includeInContext: checked,
                      }));
                    }}
                    type="checkbox"
                  />
                  <span>Добавлять в контекст</span>
                </label>
                <label className={styles.toggle}>
                  <input
                    checked={newFieldForm.isRequired}
                    onChange={(event) => {
                      const { checked } = event.currentTarget;

                      setNewFieldForm((current) => ({
                        ...current,
                        isRequired: checked,
                      }));
                    }}
                    type="checkbox"
                  />
                  <span>Обязательное</span>
                </label>
              </div>
              <div className={styles.formActions}>
                <Button disabled={saveStatus === 'saving'} type="submit" variant="primary">
                  Создать поле профиля
                </Button>
                <Button
                  disabled={saveStatus === 'saving'}
                  onClick={() => {
                    setIsCreateFormOpen(false);
                    setNewFieldForm(createEmptyProfileFieldForm());
                    setIsNewFieldKeyTouched(false);
                  }}
                >
                  Отмена
                </Button>
              </div>
            </form>
          ) : null}
          <section aria-label="Список полей профиля" className={styles.fieldGrid}>
            {fields.map((field) => (
              <ProfileFieldCard
                disabled={saveStatus === 'saving'}
                field={field}
                key={field.id}
                onEnabledChange={(isEnabled) => void handleFieldEnabledChange(field, isEnabled)}
              />
            ))}
          </section>
        </div>

        <aside aria-label="Сводка полей профиля" className={styles.summaryPanel}>
          <span className={styles.kicker}>
            <Database size={15} aria-hidden="true" />
            Schema
          </span>
          <h2>{kindLabel}</h2>
          <dl className={styles.summaryList}>
            <SummaryRow label="Всего полей" value={String(fields.length)} />
            <SummaryRow label="Включено" value={String(enabledCount)} />
            <SummaryRow
              label="Системные"
              value={String(fields.filter((field) => field.isSystem).length)}
            />
          </dl>
          <p>
            Системные поля живут в базовой модели сущности или обязательных атрибутах. Шаблонные
            поля можно выключать, чтобы не тратить место и контекст на лишнее.
          </p>
        </aside>
      </main>
    );
  }
}

function ProfileFieldCard({
  disabled,
  field,
  onEnabledChange,
}: {
  readonly disabled: boolean;
  readonly field: StoryProfileField;
  readonly onEnabledChange: (isEnabled: boolean) => void;
}): JSX.Element {
  return (
    <article className={styles.fieldCard} data-enabled={field.isEnabled}>
      <header className={styles.fieldHeader}>
        <div className={styles.fieldTitle}>
          <span className={styles.fieldKey}>{field.key}</span>
          <h2>{field.label}</h2>
        </div>
        <label className={styles.toggle}>
          <input
            aria-label={`Включить ${field.label}`}
            checked={field.isEnabled}
            disabled={field.isSystem || disabled}
            onChange={(event) => onEnabledChange(event.currentTarget.checked)}
            type="checkbox"
          />
          <span>{field.isEnabled ? 'Включено' : 'Отключено'}</span>
        </label>
      </header>
      {field.description.length > 0 ? <p>{field.description}</p> : null}
      <div className={styles.badges} aria-label="Свойства поля">
        <span>{describeFieldType(field.fieldType)}</span>
        <span>{describeProfileFieldValueFormat(field.valueFormat)}</span>
        {field.isSystem ? (
          <span className={styles.systemBadge}>
            <Lock size={13} aria-hidden="true" />
            системное
          </span>
        ) : null}
        {field.isRequired ? <span>обязательное</span> : null}
        {field.aiEditable ? <span>AI</span> : null}
        {field.includeInContext ? <span>контекст</span> : null}
      </div>
      <dl className={styles.fieldMeta}>
        <SummaryRow label="Хранение" value={field.storagePath} />
        {field.promptHint.length > 0 ? (
          <SummaryRow label="Подсказка AI" value={field.promptHint} />
        ) : null}
      </dl>
    </article>
  );
}

function SummaryRow({
  label,
  value,
}: {
  readonly label: string;
  readonly value: string;
}): JSX.Element {
  return (
    <div className={styles.summaryRow}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
