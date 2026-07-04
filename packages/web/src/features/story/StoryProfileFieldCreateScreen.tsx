import { useEffect, useMemo, useState, type FormEvent, type JSX } from 'react';
import { ArrowLeft, Bot, Database, Save, SlidersHorizontal } from 'lucide-react';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import { Button, IconButton, StatusChip } from '@shared/ui';
import { useCopilotPanelController } from './copilot/copilot-panel-controller';
import styles from './StoryProfileFieldsScreen.module.css';
import {
  applyLibraryTemplateGroupResolution,
  buildFieldGroupOptions,
  buildProfileFieldSettings,
  createEmptyProfileFieldForm,
  createProfileFieldFormFromField,
  createProfileFieldFormWithFieldType,
  createProfileFieldKeySuggestion,
  defaultVisibilityOptions,
  fieldTypeOptions,
  genderScopeOptions,
  getProfileFieldsErrorMessage,
  getProfileFieldsKindLabel,
  getValueFormatOptionsForFieldType,
  normalizeProfileFieldsKindId,
  PROFILE_FIELD_GROUP_NEW_VALUE,
  PROFILE_FIELD_GROUP_NONE_VALUE,
  resolveLibraryTemplateGroupOnPick,
  resolvePendingLibraryGroupTransferLabel,
  sortProfileFields,
  validateNewProfileFieldForm,
  type NewProfileFieldForm,
  type NewProfileFieldSettingsForm,
  type StoryProfileField,
  type StoryProfileFieldGroup,
} from './story-profile-fields-screen-model';
import {
  libraryTemplateToProfileFieldForm,
  type StoryAttributeLibraryTemplate,
} from '@features/library/story-attribute-library-screen-model';
import type { StoryAttributeLibraryGroup } from '@features/library/story-attribute-library-groups-screen-model';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type StoryProfileFieldUpdateInput = IpcRequest<'storyCodex:updateProfileField'>;
type LoadStatus = 'loading' | 'loaded' | 'template-required' | 'not-found' | 'error';
type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

// Виды с собственной вики-страницей (Ф3b character; Ф3c location/faction; Ф3d rule/quest) —
// только для них есть смысл показывать селект «Группа в вики» на форме поля профиля.
const FIELD_GROUP_KIND_IDS: ReadonlySet<string> = new Set([
  'character',
  'location',
  'faction',
  'rule',
  'quest',
]);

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
  const openCopilotPanel = useCopilotPanelController((state) => state.open);
  const normalizedKindId = useMemo(() => normalizeProfileFieldsKindId(kindId), [kindId]);
  const [fields, setFields] = useState<readonly StoryProfileField[]>([]);
  const [groups, setGroups] = useState<readonly StoryProfileFieldGroup[]>([]);
  const [libraryTemplates, setLibraryTemplates] = useState<
    readonly StoryAttributeLibraryTemplate[]
  >([]);
  // Глобальный справочник категорий библиотеки (для переноса категории при выборе шаблона —
  // resolveLibraryTemplateGroupOnPick): null = ещё не загружен либо недоступен (деградация на
  // прежнее поведение, см. ТЗ п.7 «если недоступен — прежнее поведение»).
  const [libraryGroups, setLibraryGroups] = useState<readonly StoryAttributeLibraryGroup[] | null>(
    null,
  );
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
  // Категория в вики (Ф3b character; Ф3c location/faction) — остальные виды пока без вики-страницы,
  // селект для них не показываем (см. FIELD_GROUP_KIND_IDS ниже).
  const showFieldGroupSelect =
    normalizedKindId !== null && FIELD_GROUP_KIND_IDS.has(normalizedKindId);
  const fieldGroupOptions = useMemo(() => {
    if (!showFieldGroupSelect) {
      return [];
    }

    const options = buildFieldGroupOptions(groups);
    const currentGroupKey = newFieldForm.group;
    const isKnownValue =
      currentGroupKey === PROFILE_FIELD_GROUP_NONE_VALUE ||
      currentGroupKey === PROFILE_FIELD_GROUP_NEW_VALUE ||
      groups.some((group) => group.key === currentGroupKey);

    // Легаси/чужой key (не входит в загруженный справочник): показываем его отдельным пунктом,
    // чтобы сохранение поля БЕЗ изменения категории не молча переключало на «Без категории» —
    // список options иначе не содержал бы текущее значение селекта вовсе.
    return isKnownValue
      ? options
      : [
          { label: `(неизвестная категория: ${currentGroupKey})`, value: currentGroupKey },
          ...options,
        ];
  }, [groups, newFieldForm.group, showFieldGroupSelect]);
  const showNewGroupLabelInput =
    showFieldGroupSelect && newFieldForm.group === PROFILE_FIELD_GROUP_NEW_VALUE;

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

        // Категории нужны только видам с вики-страницей (FIELD_GROUP_KIND_IDS) — не грузим канал
        // впустую для остальных видов.
        if (FIELD_GROUP_KIND_IDS.has(normalizedKindId)) {
          const loadedGroups = await window.infinity.storyCodex.listProfileFieldGroups({
            projectId,
            kindId: normalizedKindId,
          });

          if (cancelled) {
            return;
          }

          setGroups(loadedGroups);
        }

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

          // Раздельная обработка ошибки (см. ТЗ п.7): недоступность глобального справочника
          // категорий НЕ должна ронять список шаблонов выше — просто отключает перенос категории
          // (libraryGroups остаётся null, resolveLibraryTemplateGroupOnPick деградирует на asIs).
          try {
            const loadedLibraryGroups = await window.infinity.storyLibrary.listGroups({
              kindId: normalizedKindId,
            });

            if (!cancelled) {
              setLibraryGroups(loadedLibraryGroups);
            }
          } catch {
            if (!cancelled) {
              setLibraryGroups(null);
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

  // Ф7c: AI-предложение поля теперь идёт через панель соавтора (profile-field.create) — правка
  // формы применяется отдельным действием автора (создать реальное поле через apply), а не сразу
  // подставляется в этот черновик формы, как это делал снесённый drawer.
  function handleOpenCopilot(): void {
    openCopilotPanel({
      prompt: `Предложи поле профиля для ${kindLabel}: `,
    });
  }

  function handlePickLibraryTemplate(templateId: string): void {
    const template = libraryTemplates.find((candidate) => candidate.id === templateId);

    if (template === undefined) {
      return;
    }

    const baseForm = libraryTemplateToProfileFieldForm(template);
    // Перенос категории (ТЗ п.7): шаблон несёт ГЛОБАЛЬНЫЙ groupKey — резолвим его один раз здесь
    // (не при каждом рендере), пока groups (проектный справочник) и libraryGroups (глобальный,
    // может быть ещё не загружен/недоступен — null) уже в стейте экрана.
    const resolution = resolveLibraryTemplateGroupOnPick({
      templateGroupKey: baseForm.group,
      projectGroups: groups,
      globalGroups: libraryGroups,
    });

    setNewFieldForm(applyLibraryTemplateGroupResolution(baseForm, resolution));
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
      // '__new__' → создаём категорию ДО create/update поля и подставляем реальный key в форму,
      // которую увидит остаток функции (buildProfileFieldSettings/createEditableSchemaPatch ниже
      // ожидают уже РАЗРЕШЁННЫЙ groupKey). Ошибка создания категории показывается тем же
      // error-путём формы, поле НЕ сохраняется.
      //
      // Перенос категории из библиотеки (ТЗ п.7): та же идея, но label известен заранее (из
      // глобального справочника, см. resolveLibraryTemplateGroupOnPick) — расширяем ветку тем же
      // идемпотентным createProfileFieldGroup вместо отдельного пути.
      let resolvedForm = newFieldForm;
      const pendingTransferLabel = resolvePendingLibraryGroupTransferLabel(newFieldForm, groups);

      if (newFieldForm.group === PROFILE_FIELD_GROUP_NEW_VALUE || pendingTransferLabel !== null) {
        const createdGroup = await window.infinity.storyCodex.createProfileFieldGroup({
          projectId,
          kindId: normalizedKindId,
          label: pendingTransferLabel ?? newFieldForm.newGroupLabel,
        });

        resolvedForm = { ...newFieldForm, group: createdGroup.key };
        setGroups((current) =>
          current.some((group) => group.id === createdGroup.id)
            ? current
            : [...current, createdGroup],
        );
        setNewFieldForm(resolvedForm);
      }

      if (fieldId !== undefined) {
        if (editedField === null) {
          setSaveErrorMessage('Поле профиля не найдено.');
          setSaveStatus('error');
          return;
        }

        const updatedField = await window.infinity.storyCodex.updateProfileField({
          defaultVisibility: resolvedForm.defaultVisibility,
          description: resolvedForm.description.trim(),
          fieldId,
          includeInContext: resolvedForm.includeInContext,
          isRequired: resolvedForm.isRequired,
          label: resolvedForm.label.trim(),
          projectId,
          promptHint: resolvedForm.promptHint.trim(),
          ...(canEditSchema ? createEditableSchemaPatch(editedField, resolvedForm) : {}),
        });

        setSaveStatus('saved');
        void onSaved(updatedField);
        return;
      }

      const createdField = await window.infinity.storyCodex.createProfileField({
        defaultVisibility: resolvedForm.defaultVisibility,
        description: resolvedForm.description.trim(),
        fieldType: resolvedForm.fieldType,
        includeInContext: resolvedForm.includeInContext,
        isEnabled: true,
        isRequired: resolvedForm.isRequired,
        ...(normalizedKindId === 'character' ? { genderScope: resolvedForm.genderScope } : {}),
        key: resolvedForm.key.trim(),
        kindId: normalizedKindId,
        label: resolvedForm.label.trim(),
        projectId,
        promptHint: resolvedForm.promptHint.trim(),
        settings: buildProfileFieldSettings(resolvedForm),
        valueFormat: resolvedForm.valueFormat,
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
            <Button onClick={handleOpenCopilot}>
              <Bot size={16} aria-hidden="true" />
              Соавтор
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
            {showFieldGroupSelect ? (
              <label className={styles.formField}>
                <span>Категория</span>
                <select
                  onChange={(event) => {
                    const { value } = event.currentTarget;

                    setNewFieldForm((current) => ({
                      ...current,
                      group: value,
                    }));
                  }}
                  value={newFieldForm.group}
                >
                  {fieldGroupOptions.map((option) => (
                    <option key={option.value || 'none'} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <small className={styles.fieldHint}>
                  В какую секцию вики-страницы сущности попадёт это поле. «Без категории» — секция
                  «Прочее» в конце документа.
                </small>
              </label>
            ) : null}
            {showNewGroupLabelInput ? (
              <label className={styles.formField}>
                <span>Название категории</span>
                <input
                  onChange={(event) => {
                    const { value } = event.currentTarget;

                    setNewFieldForm((current) => ({ ...current, newGroupLabel: value }));
                  }}
                  placeholder="Например: Снаряжение"
                  value={newFieldForm.newGroupLabel}
                />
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
