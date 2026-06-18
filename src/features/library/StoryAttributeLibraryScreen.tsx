import { useEffect, useMemo, useState, type FormEvent, type JSX } from 'react';
import { ArrowLeft, Library, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import { Button, IconButton } from '@shared/ui';
import {
  createProfileFieldFormWithFieldType,
  createProfileFieldKeySuggestion,
  defaultVisibilityOptions,
  describeFieldType,
  describeProfileFieldValueFormat,
  fieldTypeOptions,
  genderScopeOptions,
  getValueFormatOptionsForFieldType,
  type NewProfileFieldSettingsForm,
  type StoryProfileField,
} from '@features/story/story-profile-fields-screen-model';
import {
  buildLibraryTemplateSettings,
  createEmptyLibraryTemplateForm,
  createLibraryTemplateFormFromTemplate,
  getLibraryErrorMessage,
  LIBRARY_TEMPLATE_KIND,
  sortLibraryTemplates,
  validateLibraryTemplateForm,
  type LibraryTemplateForm,
  type StoryAttributeLibraryTemplate,
} from './story-attribute-library-screen-model';
import styles from './StoryAttributeLibraryScreen.module.css';

type LoadStatus = 'loading' | 'loaded' | 'error';
type SaveStatus = 'idle' | 'saving' | 'error';
type EditorState = { readonly mode: 'create' } | { readonly mode: 'edit'; readonly id: string };

export type StoryAttributeLibraryScreenProps = {
  readonly onBack?: (() => void) | undefined;
};

export function StoryAttributeLibraryScreen({
  onBack,
}: StoryAttributeLibraryScreenProps): JSX.Element {
  const [templates, setTemplates] = useState<readonly StoryAttributeLibraryTemplate[]>([]);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [form, setForm] = useState<LibraryTemplateForm>(() => createEmptyLibraryTemplateForm());
  const [isKeyTouched, setIsKeyTouched] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [saveError, setSaveError] = useState('');
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const sortedTemplates = useMemo(() => sortLibraryTemplates(templates), [templates]);
  const isEditMode = editor?.mode === 'edit';

  useEffect(() => {
    let cancelled = false;

    async function loadLibrary(): Promise<void> {
      setLoadStatus('loading');

      try {
        const loaded = await window.infinity.storyLibrary.listTemplates({
          kindId: LIBRARY_TEMPLATE_KIND,
          includeNsfw: true,
        });

        if (!cancelled) {
          setTemplates(loaded);
          setLoadStatus('loaded');
        }
      } catch {
        if (!cancelled) {
          setLoadStatus('error');
        }
      }
    }

    void loadLibrary();

    return () => {
      cancelled = true;
    };
  }, []);

  function openCreate(): void {
    setEditor({ mode: 'create' });
    setForm(createEmptyLibraryTemplateForm());
    setIsKeyTouched(false);
    setSaveStatus('idle');
    setSaveError('');
  }

  function openEdit(template: StoryAttributeLibraryTemplate): void {
    setEditor({ mode: 'edit', id: template.id });
    setForm(createLibraryTemplateFormFromTemplate(template));
    setIsKeyTouched(true);
    setSaveStatus('idle');
    setSaveError('');
  }

  function closeEditor(): void {
    setEditor(null);
    setSaveStatus('idle');
    setSaveError('');
  }

  function handleLabelChange(value: string): void {
    setForm((current) => ({
      ...current,
      key: isEditMode || isKeyTouched ? current.key : createProfileFieldKeySuggestion(value),
      label: value,
    }));
  }

  function handleSettingsChange(patch: Partial<NewProfileFieldSettingsForm>): void {
    setForm((current) => ({ ...current, settings: { ...current.settings, ...patch } }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (editor === null || saveStatus === 'saving') {
      return;
    }

    const validationError = validateLibraryTemplateForm(form);

    if (validationError !== null) {
      setSaveError(validationError);
      setSaveStatus('error');
      return;
    }

    setSaveStatus('saving');
    setSaveError('');

    try {
      if (editor.mode === 'edit') {
        const updated = await window.infinity.storyLibrary.updateTemplate({
          id: editor.id,
          defaultVisibility: form.defaultVisibility,
          description: form.description.trim(),
          fieldType: form.fieldType,
          genderScope: form.genderScope,
          includeInContext: form.includeInContext,
          isNsfw: form.isNsfw,
          isRequired: form.isRequired,
          label: form.label.trim(),
          promptHint: form.promptHint.trim(),
          settings: buildLibraryTemplateSettings(form),
          valueFormat: form.valueFormat,
        });

        setTemplates((current) =>
          current.map((template) => (template.id === updated.id ? updated : template)),
        );
      } else {
        const created = await window.infinity.storyLibrary.createTemplate({
          kindId: LIBRARY_TEMPLATE_KIND,
          defaultVisibility: form.defaultVisibility,
          description: form.description.trim(),
          fieldType: form.fieldType,
          genderScope: form.genderScope,
          includeInContext: form.includeInContext,
          isNsfw: form.isNsfw,
          isRequired: form.isRequired,
          key: form.key.trim(),
          label: form.label.trim(),
          promptHint: form.promptHint.trim(),
          settings: buildLibraryTemplateSettings(form),
          valueFormat: form.valueFormat,
        });

        setTemplates((current) => [...current, created]);
      }

      closeEditor();
    } catch (error) {
      setSaveError(getLibraryErrorMessage(error));
      setSaveStatus('error');
    }
  }

  async function handleDelete(id: string): Promise<void> {
    try {
      await window.infinity.storyLibrary.deleteTemplate({ id });
      setTemplates((current) => current.filter((template) => template.id !== id));
      setPendingDeleteId(null);

      if (editor?.mode === 'edit' && editor.id === id) {
        closeEditor();
      }
    } catch (error) {
      setSaveError(getLibraryErrorMessage(error));
    }
  }

  return (
    <div className={styles.screen}>
      <section aria-labelledby="library-title" className={styles.surface}>
        <header className={styles.header}>
          <div className={styles.headingGroup}>
            {onBack ? (
              <Button className={styles.backButton} onClick={onBack}>
                <ArrowLeft size={16} aria-hidden="true" />
                Назад
              </Button>
            ) : null}
            <span className={styles.kicker}>
              <Library size={16} aria-hidden="true" />
              Глобальная библиотека
            </span>
            <h1 id="library-title">Библиотека атрибутов</h1>
          </div>
          <Button onClick={openCreate} variant="primary">
            <Plus size={16} aria-hidden="true" />
            Новый шаблон
          </Button>
        </header>

        <p className={styles.intro}>
          Готовые шаблоны атрибутов персонажей. Их можно добавить в любой проект на экране полей
          профиля. Шаблоны с меткой 18+ скрыты в обычных проектах и доступны только во взрослых.
        </p>

        {renderContent()}
      </section>

      {editor !== null ? (
        <LibraryTemplateEditor
          form={form}
          isEditMode={isEditMode}
          onCancel={closeEditor}
          onFieldTypeChange={(fieldType) =>
            setForm((current) => ({
              ...createProfileFieldFormWithFieldType(current, fieldType),
              isNsfw: current.isNsfw,
            }))
          }
          onFormChange={(patch) => setForm((current) => ({ ...current, ...patch }))}
          onKeyChange={(value) => {
            setIsKeyTouched(true);
            setForm((current) => ({ ...current, key: value }));
          }}
          onLabelChange={handleLabelChange}
          onSettingsChange={handleSettingsChange}
          onSubmit={(event) => void handleSubmit(event)}
          saveError={saveError}
          saveStatus={saveStatus}
        />
      ) : null}
    </div>
  );

  function renderContent(): JSX.Element {
    if (loadStatus === 'loading') {
      return <p className={styles.message}>Загружаем библиотеку...</p>;
    }

    if (loadStatus === 'error') {
      return <p className={styles.message}>Не удалось загрузить библиотеку атрибутов.</p>;
    }

    if (sortedTemplates.length === 0) {
      return <p className={styles.message}>В библиотеке пока нет шаблонов.</p>;
    }

    return (
      <ul className={styles.list}>
        {sortedTemplates.map((template) => (
          <li className={styles.card} key={template.id}>
            <div className={styles.cardBody}>
              <div className={styles.cardHead}>
                <h2 className={styles.cardTitle}>{template.label}</h2>
                <div className={styles.badges}>
                  {template.isNsfw ? (
                    <span className={`${styles.badge} ${styles.badgeNsfw}`}>18+</span>
                  ) : null}
                  {template.defaultVisibility === 'private' ? (
                    <span className={styles.badge}>приватный</span>
                  ) : null}
                </div>
              </div>
              <p className={styles.cardMeta}>
                <code>{template.key}</code> · {describeFieldType(template.fieldType)} ·{' '}
                {describeProfileFieldValueFormat(template.valueFormat)}
              </p>
              {template.description.length > 0 ? (
                <p className={styles.cardDescription}>{template.description}</p>
              ) : null}
            </div>
            <div className={styles.cardActions}>
              <IconButton label={`Редактировать «${template.label}»`} onClick={() => openEdit(template)}>
                <Pencil size={16} aria-hidden="true" />
              </IconButton>
              {pendingDeleteId === template.id ? (
                <>
                  <Button onClick={() => void handleDelete(template.id)} variant="primary">
                    Удалить
                  </Button>
                  <Button onClick={() => setPendingDeleteId(null)}>Отмена</Button>
                </>
              ) : (
                <IconButton
                  label={`Удалить «${template.label}»`}
                  onClick={() => setPendingDeleteId(template.id)}
                  tone="danger"
                >
                  <Trash2 size={16} aria-hidden="true" />
                </IconButton>
              )}
            </div>
          </li>
        ))}
      </ul>
    );
  }
}

function LibraryTemplateEditor({
  form,
  isEditMode,
  onCancel,
  onFieldTypeChange,
  onFormChange,
  onKeyChange,
  onLabelChange,
  onSettingsChange,
  onSubmit,
  saveError,
  saveStatus,
}: {
  readonly form: LibraryTemplateForm;
  readonly isEditMode: boolean;
  readonly onCancel: () => void;
  readonly onFieldTypeChange: (fieldType: StoryProfileField['fieldType']) => void;
  readonly onFormChange: (patch: Partial<LibraryTemplateForm>) => void;
  readonly onKeyChange: (value: string) => void;
  readonly onLabelChange: (value: string) => void;
  readonly onSettingsChange: (patch: Partial<NewProfileFieldSettingsForm>) => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  readonly saveError: string;
  readonly saveStatus: SaveStatus;
}): JSX.Element {
  const valueFormatOptions = getValueFormatOptionsForFieldType(form.fieldType);

  return (
    <aside aria-label={isEditMode ? 'Редактирование шаблона' : 'Новый шаблон'} className={styles.editor}>
      <form className={styles.form} onSubmit={onSubmit}>
        <header className={styles.editorHeader}>
          <h2>{isEditMode ? 'Редактировать шаблон' : 'Новый шаблон'}</h2>
        </header>

        {saveStatus === 'error' && saveError.length > 0 ? (
          <p className={styles.saveError} role="alert">
            {saveError}
          </p>
        ) : null}

        <div className={styles.formGrid}>
          <label className={styles.formField}>
            <span>Название</span>
            <input
              onChange={(event) => onLabelChange(event.currentTarget.value)}
              placeholder="Например: Боевой стиль"
              value={form.label}
            />
          </label>
          <label className={styles.formField}>
            <span>Ключ</span>
            <input
              disabled={isEditMode}
              onChange={(event) => onKeyChange(event.currentTarget.value)}
              placeholder="combat_style"
              value={form.key}
            />
          </label>
          <label className={styles.formField}>
            <span>Тип</span>
            <select
              onChange={(event) =>
                onFieldTypeChange(event.currentTarget.value as StoryProfileField['fieldType'])
              }
              value={form.fieldType}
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
              onChange={(event) =>
                onFormChange({
                  valueFormat: event.currentTarget.value as StoryProfileField['valueFormat'],
                })
              }
              value={form.valueFormat}
            >
              {valueFormatOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.formField}>
            <span>Для пола</span>
            <select
              onChange={(event) =>
                onFormChange({
                  genderScope: event.currentTarget.value as StoryProfileField['genderScope'],
                })
              }
              value={form.genderScope}
            >
              {genderScopeOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.formField}>
            <span>Видимость по умолчанию</span>
            <select
              onChange={(event) =>
                onFormChange({
                  defaultVisibility: event.currentTarget
                    .value as StoryProfileField['defaultVisibility'],
                })
              }
              value={form.defaultVisibility}
            >
              {defaultVisibilityOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <TemplateTypeSettings form={form} onSettingsChange={onSettingsChange} />

        <label className={styles.formField}>
          <span>Описание</span>
          <textarea
            onChange={(event) => onFormChange({ description: event.currentTarget.value })}
            placeholder="Что хранится в этом поле и как его заполнять."
            rows={2}
            value={form.description}
          />
        </label>
        <label className={styles.formField}>
          <span>Подсказка AI</span>
          <textarea
            onChange={(event) => onFormChange({ promptHint: event.currentTarget.value })}
            placeholder="Опциональная инструкция для ассистентов."
            rows={2}
            value={form.promptHint}
          />
        </label>

        <div className={styles.formToggles}>
          <label className={styles.toggle}>
            <input
              checked={form.includeInContext}
              onChange={(event) => onFormChange({ includeInContext: event.currentTarget.checked })}
              type="checkbox"
            />
            <span>Добавлять в контекст</span>
          </label>
          <label className={styles.toggle}>
            <input
              checked={form.isRequired}
              onChange={(event) => onFormChange({ isRequired: event.currentTarget.checked })}
              type="checkbox"
            />
            <span>Обязательное</span>
          </label>
          <label className={styles.toggle}>
            <input
              checked={form.isNsfw}
              onChange={(event) => onFormChange({ isNsfw: event.currentTarget.checked })}
              type="checkbox"
            />
            <span>18+ (NSFW)</span>
          </label>
        </div>

        <div className={styles.formActions}>
          <Button disabled={saveStatus === 'saving'} type="submit" variant="primary">
            <Save size={16} aria-hidden="true" />
            {isEditMode ? 'Сохранить шаблон' : 'Создать шаблон'}
          </Button>
          <Button disabled={saveStatus === 'saving'} onClick={onCancel}>
            Отмена
          </Button>
        </div>
      </form>
    </aside>
  );
}

function TemplateTypeSettings({
  form,
  onSettingsChange,
}: {
  readonly form: LibraryTemplateForm;
  readonly onSettingsChange: (patch: Partial<NewProfileFieldSettingsForm>) => void;
}): JSX.Element | null {
  if (form.fieldType === 'select') {
    return (
      <label className={styles.formField}>
        <span>Варианты выбора</span>
        <textarea
          onChange={(event) => onSettingsChange({ selectOptionsText: event.currentTarget.value })}
          placeholder="Фехтование&#10;Магия&#10;Переговоры"
          rows={4}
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
            inputMode="decimal"
            onChange={(event) => onSettingsChange({ numberMin: event.currentTarget.value })}
            placeholder="0"
            value={form.settings.numberMin}
          />
        </label>
        <label className={styles.formField}>
          <span>Максимум</span>
          <input
            inputMode="decimal"
            onChange={(event) => onSettingsChange({ numberMax: event.currentTarget.value })}
            placeholder="100"
            value={form.settings.numberMax}
          />
        </label>
        <label className={styles.formField}>
          <span>Шаг</span>
          <input
            inputMode="decimal"
            onChange={(event) => onSettingsChange({ numberStep: event.currentTarget.value })}
            placeholder="1"
            value={form.settings.numberStep}
          />
        </label>
        <label className={styles.formField}>
          <span>Единица</span>
          <input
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
          onChange={(event) => onSettingsChange({ tagSeparator: event.currentTarget.value })}
          placeholder="; "
          value={form.settings.tagSeparator}
        />
      </label>
    );
  }

  return null;
}
