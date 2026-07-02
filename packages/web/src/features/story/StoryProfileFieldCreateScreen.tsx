import { useEffect, useMemo, useState, type FormEvent, type JSX } from 'react';
import { ArrowLeft, Bot, Database, Save, SlidersHorizontal } from 'lucide-react';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import { Button, IconButton, StatusChip } from '@shared/ui';
import { StoryProfileFieldAssistantDrawer } from './StoryProfileFieldAssistantDrawer';
import styles from './StoryProfileFieldsScreen.module.css';
import {
  buildProfileFieldSettings,
  createEmptyProfileFieldForm,
  createProfileFieldFormFromField,
  createProfileFieldFormWithFieldType,
  createProfileFieldKeySuggestion,
  defaultVisibilityOptions,
  fieldGroupOptions,
  fieldTypeOptions,
  genderScopeOptions,
  getProfileFieldsErrorMessage,
  getProfileFieldsKindLabel,
  getValueFormatOptionsForFieldType,
  normalizeProfileFieldsKindId,
  sortProfileFields,
  validateNewProfileFieldForm,
  type NewProfileFieldForm,
  type NewProfileFieldSettingsForm,
  type StoryProfileField,
} from './story-profile-fields-screen-model';
import type { StoryProfileFieldGroupKey } from '@shared/story-profile-field-groups';
import { applyProfileFieldCreateProposalToForm } from './story-profile-field-assistant-tools';
import type { ProfileFieldCreateToolCall } from './story-profile-field-assistant-tools';
import {
  libraryTemplateToProfileFieldForm,
  type StoryAttributeLibraryTemplate,
} from '@features/library/story-attribute-library-screen-model';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type StoryProfileFieldUpdateInput = IpcRequest<'storyCodex:updateProfileField'>;
type LoadStatus = 'loading' | 'loaded' | 'template-required' | 'not-found' | 'error';
type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

type StoryProfileFieldCreateScreenProps = {
  readonly fieldId?: string;
  readonly kindId: string;
  readonly onBackToFields: () => Promise<void> | void;
  readonly onSaved: (field: StoryProfileField) => Promise<void> | void;
  readonly projectId: string;
};

export function StoryProfileFieldCreateScreen({
  fieldId,
  kindId,
  onBackToFields,
  onSaved,
  projectId,
}: StoryProfileFieldCreateScreenProps): JSX.Element {
  const normalizedKindId = useMemo(() => normalizeProfileFieldsKindId(kindId), [kindId]);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [fields, setFields] = useState<readonly StoryProfileField[]>([]);
  const [libraryTemplates, setLibraryTemplates] = useState<
    readonly StoryAttributeLibraryTemplate[]
  >([]);
  const [isNewFieldKeyTouched, setIsNewFieldKeyTouched] = useState(false);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [newFieldForm, setNewFieldForm] = useState<NewProfileFieldForm>(() =>
    createEmptyProfileFieldForm(),
  );
  const [project, setProject] = useState<StoryProject | null>(null);
  const [saveErrorMessage, setSaveErrorMessage] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const kindLabel = getProfileFieldsKindLabel(normalizedKindId);
  const editedField = useMemo(
    () => (fieldId === undefined ? null : (fields.find((field) => field.id === fieldId) ?? null)),
    [fieldId, fields],
  );
  const isEditMode = fieldId !== undefined;
  const canEditSchema = editedField?.isSystem !== true;
  const valueFormatOptions = getValueFormatOptionsForFieldType(newFieldForm.fieldType);

  useEffect(() => {
    let cancelled = false;

    async function loadProfileFieldCreateContext(): Promise<void> {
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

        const sortedFields = sortProfileFields(loadedFields);

        setFields(sortedFields);

        if (fieldId === undefined) {
          try {
            const templates = await window.infinity.storyLibrary.listTemplates({
              kindId: normalizedKindId,
              includeNsfw: loadedProject.nsfw,
            });

            if (!cancelled) {
              setLibraryTemplates(templates);
            }
          } catch {
            if (!cancelled) {
              setLibraryTemplates([]);
            }
          }
        }

        if (fieldId === undefined) {
          setNewFieldForm(createEmptyProfileFieldForm());
          setIsNewFieldKeyTouched(false);
        } else {
          const fieldToEdit = sortedFields.find((field) => field.id === fieldId);

          if (fieldToEdit === undefined) {
            setLoadStatus('not-found');
            return;
          }

          setNewFieldForm(createProfileFieldFormFromField(fieldToEdit));
          setIsNewFieldKeyTouched(true);
        }

        setLoadStatus('loaded');
      } catch {
        if (!cancelled) {
          setLoadStatus('error');
        }
      }
    }

    void loadProfileFieldCreateContext();

    return () => {
      cancelled = true;
    };
  }, [fieldId, normalizedKindId, projectId]);

  function handleBack(): void {
    void onBackToFields();
  }

  function handleNewFieldLabelChange(value: string): void {
    setNewFieldForm((current) => ({
      ...current,
      key:
        isEditMode || isNewFieldKeyTouched ? current.key : createProfileFieldKeySuggestion(value),
      label: value,
    }));
  }

  function handleSettingsChange(patch: Partial<NewProfileFieldSettingsForm>): void {
    setNewFieldForm((current) => ({
      ...current,
      settings: {
        ...current.settings,
        ...patch,
      },
    }));
  }

  function handleAssistantProposal(toolCall: ProfileFieldCreateToolCall): void {
    setNewFieldForm((current) => {
      const proposedForm = applyProfileFieldCreateProposalToForm(current, toolCall.proposal);

      return {
        ...proposedForm,
        ...(isEditMode ? { key: current.key } : {}),
        ...(canEditSchema
          ? {}
          : {
              fieldType: current.fieldType,
              settings: current.settings,
              valueFormat: current.valueFormat,
            }),
      };
    });
    setIsNewFieldKeyTouched(isEditMode || toolCall.proposal.key !== undefined);
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  function handlePickLibraryTemplate(templateId: string): void {
    const template = libraryTemplates.find((candidate) => candidate.id === templateId);

    if (template === undefined) {
      return;
    }

    setNewFieldForm(libraryTemplateToProfileFieldForm(template));
    setIsNewFieldKeyTouched(true);
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  async function handleSaveField(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (normalizedKindId === null || saveStatus === 'saving') {
      return;
    }

    const validationError = validateNewProfileFieldForm(newFieldForm);

    if (validationError !== null) {
      setSaveErrorMessage(validationError);
      setSaveStatus('error');
      return;
    }

    setSaveStatus('saving');
    setSaveErrorMessage('');

    try {
      if (fieldId !== undefined) {
        if (editedField === null) {
          setSaveErrorMessage('Поле профиля не найдено.');
          setSaveStatus('error');
          return;
        }

        const updatedField = await window.infinity.storyCodex.updateProfileField({
          defaultVisibility: newFieldForm.defaultVisibility,
          description: newFieldForm.description.trim(),
          fieldId,
          includeInContext: newFieldForm.includeInContext,
          isRequired: newFieldForm.isRequired,
          label: newFieldForm.label.trim(),
          projectId,
          promptHint: newFieldForm.promptHint.trim(),
          ...(canEditSchema ? createEditableSchemaPatch(editedField, newFieldForm) : {}),
        });

        setSaveStatus('saved');
        void onSaved(updatedField);
        return;
      }

      const createdField = await window.infinity.storyCodex.createProfileField({
        defaultVisibility: newFieldForm.defaultVisibility,
        description: newFieldForm.description.trim(),
        fieldType: newFieldForm.fieldType,
        includeInContext: newFieldForm.includeInContext,
        isEnabled: true,
        isRequired: newFieldForm.isRequired,
        ...(normalizedKindId === 'character' ? { genderScope: newFieldForm.genderScope } : {}),
        key: newFieldForm.key.trim(),
        kindId: normalizedKindId,
        label: newFieldForm.label.trim(),
        projectId,
        promptHint: newFieldForm.promptHint.trim(),
        settings: buildProfileFieldSettings(newFieldForm),
        valueFormat: newFieldForm.valueFormat,
      });

      setSaveStatus('saved');
      void onSaved(createdField);
    } catch (error) {
      setSaveErrorMessage(getProfileFieldsErrorMessage(error));
      setSaveStatus('error');
    }
  }

  return (
    <section aria-labelledby="story-profile-field-create-title" className={styles.screen}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <SlidersHorizontal size={16} aria-hidden="true" />
            Story profile fields
          </span>
          <h1 id="story-profile-field-create-title">
            {isEditMode ? 'Редактирование поля' : 'Создание поля'}: {kindLabel}
          </h1>
          {project ? <p>{project.title}</p> : null}
        </div>
        <div className={styles.actions}>
          {loadStatus === 'loaded' ? (
            <Button
              aria-expanded={assistantOpen}
              onClick={() => setAssistantOpen((current) => !current)}
            >
              <Bot size={16} aria-hidden="true" />
              AI ассистент
            </Button>
          ) : null}
          <IconButton label="Назад к полям профиля" onClick={handleBack}>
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

      {assistantOpen && loadStatus === 'loaded' && project !== null && normalizedKindId !== null ? (
        <StoryProfileFieldAssistantDrawer
          currentForm={newFieldForm}
          fields={fields}
          kindId={normalizedKindId}
          kindLabel={kindLabel}
          mode={isEditMode ? 'edit' : 'create'}
          onClose={() => setAssistantOpen(false)}
          onProposal={handleAssistantProposal}
          project={project}
          projectId={projectId}
        />
      ) : null}
    </section>
  );

  function renderContent(): JSX.Element {
    if (loadStatus === 'loading') {
      return <p className={styles.message}>Загружаем создание поля профиля...</p>;
    }

    if (loadStatus === 'template-required') {
      return <p className={styles.message}>Сначала выберите шаблон истории.</p>;
    }

    if (loadStatus === 'not-found') {
      return (
        <p className={styles.message}>
          {isEditMode ? 'Поле профиля не найдено.' : 'Тип сущности не найден.'}
        </p>
      );
    }

    if (loadStatus === 'error') {
      return (
        <p className={styles.message}>
          {isEditMode
            ? 'Не удалось открыть редактирование поля профиля.'
            : 'Не удалось открыть создание поля профиля.'}
        </p>
      );
    }

    const existingFieldKeys = new Set(fields.map((field) => field.key));
    const availableLibraryTemplates = libraryTemplates.filter(
      (template) => !existingFieldKeys.has(template.key),
    );

    return (
      <main className={styles.layout}>
        <form
          aria-label={isEditMode ? 'Редактирование поля профиля' : 'Новое поле профиля'}
          className={styles.createFieldForm}
          onSubmit={(event) => void handleSaveField(event)}
        >
          <header>
            <div>
              <span className={styles.kicker}>
                {editedField?.isSystem ? 'system field' : 'custom field'}
              </span>
              <h2>{isEditMode ? 'Редактировать поле' : 'Новое поле'}</h2>
            </div>
          </header>
          {!isEditMode && availableLibraryTemplates.length > 0 ? (
            <label className={styles.formField}>
              <span>Добавить из библиотеки</span>
              <select
                onChange={(event) => {
                  const { value } = event.currentTarget;

                  if (value.length > 0) {
                    handlePickLibraryTemplate(value);
                    event.currentTarget.value = '';
                  }
                }}
                value=""
              >
                <option value="">Выбрать шаблон…</option>
                {availableLibraryTemplates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.label}
                    {template.isNsfw ? ' (18+)' : ''}
                  </option>
                ))}
              </select>
              <small className={styles.fieldHint}>
                Заполнит форму значениями шаблона. Ключ и поля можно поправить перед сохранением.
              </small>
            </label>
          ) : null}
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
                disabled={isEditMode}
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
                disabled={!canEditSchema}
                onChange={(event) => {
                  const fieldType = event.currentTarget.value as StoryProfileField['fieldType'];

                  setNewFieldForm((current) =>
                    createProfileFieldFormWithFieldType(current, fieldType),
                  );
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
                disabled={!canEditSchema}
                onChange={(event) => {
                  const value = event.currentTarget.value as StoryProfileField['valueFormat'];

                  setNewFieldForm((current) => ({
                    ...current,
                    valueFormat: value,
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
            {normalizedKindId === 'character' ? (
              <label className={styles.formField}>
                <span>Для пола</span>
                <select
                  disabled={!canEditSchema}
                  onChange={(event) => {
                    const value = event.currentTarget.value as StoryProfileField['genderScope'];

                    setNewFieldForm((current) => ({
                      ...current,
                      genderScope: value,
                    }));
                  }}
                  value={newFieldForm.genderScope}
                >
                  {genderScopeOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {normalizedKindId === 'character' ? (
              <label className={styles.formField}>
                <span>Группа в вики</span>
                <select
                  onChange={(event) => {
                    const value = event.currentTarget.value as StoryProfileFieldGroupKey | '';

                    setNewFieldForm((current) => ({
                      ...current,
                      group: value,
                    }));
                  }}
                  value={newFieldForm.group}
                >
                  {fieldGroupOptions.map((option) => (
                    <option key={option.value || 'auto'} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <small className={styles.fieldHint}>
                  В какую секцию вики-страницы персонажа попадёт это поле. «Авто» распределяет по
                  ключу поля, иначе — в «Заметки».
                </small>
              </label>
            ) : null}
            <label className={styles.formField}>
              <span>Видимость по умолчанию</span>
              <select
                onChange={(event) => {
                  const value = event.currentTarget.value as StoryProfileField['defaultVisibility'];

                  setNewFieldForm((current) => ({
                    ...current,
                    defaultVisibility: value,
                  }));
                }}
                value={newFieldForm.defaultVisibility}
              >
                {defaultVisibilityOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <small className={styles.fieldHint}>
                Новый атрибут этого поля у сущности будет таким по умолчанию. На самой сущности
                видимость можно переопределить.
              </small>
            </label>
          </div>

          <ProfileFieldTypeSettings
            disabled={!canEditSchema}
            form={newFieldForm}
            onSettingsChange={handleSettingsChange}
          />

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
              <Save size={16} aria-hidden="true" />
              {isEditMode ? 'Сохранить поле профиля' : 'Создать поле профиля'}
            </Button>
            <Button disabled={saveStatus === 'saving'} onClick={handleBack}>
              Отмена
            </Button>
          </div>
        </form>

        <aside aria-label="Сводка полей профиля" className={styles.summaryPanel}>
          <span className={styles.kicker}>
            <Database size={15} aria-hidden="true" />
            Schema
          </span>
          <h2>{kindLabel}</h2>
          <dl className={styles.summaryList}>
            <SummaryRow label="Всего полей" value={String(fields.length)} />
            <SummaryRow
              label="Включено"
              value={String(fields.filter((field) => field.isEnabled).length)}
            />
            <SummaryRow
              label="Системные"
              value={String(fields.filter((field) => field.isSystem).length)}
            />
          </dl>
          <p>
            {isEditMode
              ? 'Ключ поля остается прежним, чтобы существующие профили продолжили читать те же атрибуты.'
              : 'Новое поле будет храниться в атрибутах выбранного типа сущности.'}
          </p>
        </aside>
      </main>
    );
  }
}

function ProfileFieldTypeSettings({
  disabled,
  form,
  onSettingsChange,
}: {
  readonly disabled: boolean;
  readonly form: NewProfileFieldForm;
  readonly onSettingsChange: (patch: Partial<NewProfileFieldSettingsForm>) => void;
}): JSX.Element | null {
  if (form.fieldType === 'select') {
    return (
      <label className={styles.formField}>
        <span>Варианты выбора</span>
        <textarea
          disabled={disabled}
          onChange={(event) => onSettingsChange({ selectOptionsText: event.currentTarget.value })}
          placeholder="Фехтование&#10;Магия&#10;Переговоры"
          rows={5}
          value={form.settings.selectOptionsText}
        />
      </label>
    );
  }

  if (form.fieldType === 'number') {
    return (
      <div className={styles.formGrid}>
        <label className={styles.formField}>
          <span>Минимум</span>
          <input
            disabled={disabled}
            inputMode="decimal"
            onChange={(event) => onSettingsChange({ numberMin: event.currentTarget.value })}
            placeholder="0"
            value={form.settings.numberMin}
          />
        </label>
        <label className={styles.formField}>
          <span>Максимум</span>
          <input
            disabled={disabled}
            inputMode="decimal"
            onChange={(event) => onSettingsChange({ numberMax: event.currentTarget.value })}
            placeholder="100"
            value={form.settings.numberMax}
          />
        </label>
        <label className={styles.formField}>
          <span>Шаг</span>
          <input
            disabled={disabled}
            inputMode="decimal"
            onChange={(event) => onSettingsChange({ numberStep: event.currentTarget.value })}
            placeholder="1"
            value={form.settings.numberStep}
          />
        </label>
        <label className={styles.formField}>
          <span>Единица</span>
          <input
            disabled={disabled}
            onChange={(event) => onSettingsChange({ numberUnit: event.currentTarget.value })}
            placeholder="ур."
            value={form.settings.numberUnit}
          />
        </label>
      </div>
    );
  }

  if (form.fieldType === 'tag_list') {
    return (
      <label className={styles.formField}>
        <span>Разделитель тегов</span>
        <input
          disabled={disabled}
          onChange={(event) => onSettingsChange({ tagSeparator: event.currentTarget.value })}
          placeholder="; "
          value={form.settings.tagSeparator}
        />
      </label>
    );
  }

  return null;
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

function createEditableSchemaPatch(
  field: StoryProfileField,
  form: NewProfileFieldForm,
): Partial<
  Pick<StoryProfileFieldUpdateInput, 'fieldType' | 'genderScope' | 'settings' | 'valueFormat'>
> {
  const nextSettings = buildProfileFieldSettings(form);
  const fieldTypeChanged = field.fieldType !== form.fieldType;
  const genderScopeChanged = field.kindId === 'character' && field.genderScope !== form.genderScope;
  const settingsChanged = !areJsonValuesEqual(field.settings, nextSettings);
  const valueFormatChanged = field.valueFormat !== form.valueFormat;

  return {
    ...(fieldTypeChanged ? { fieldType: form.fieldType } : {}),
    ...(genderScopeChanged ? { genderScope: form.genderScope } : {}),
    ...(fieldTypeChanged || settingsChanged || valueFormatChanged
      ? { settings: nextSettings }
      : {}),
    ...(valueFormatChanged ? { valueFormat: form.valueFormat } : {}),
  };
}

function areJsonValuesEqual(left: unknown, right: unknown): boolean {
  return stableStringifyJson(left) === stableStringifyJson(right);
}

function stableStringifyJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringifyJson).join(',')}]`;
  }

  if (typeof value === 'object' && value !== null) {
    return `{${Object.keys(value)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${stableStringifyJson((value as Record<string, unknown>)[key])}`,
      )
      .join(',')}}`;
  }

  return JSON.stringify(value) ?? 'undefined';
}
