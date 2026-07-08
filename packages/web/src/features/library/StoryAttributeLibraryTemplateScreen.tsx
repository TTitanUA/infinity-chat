import { useEffect, useState, type FormEvent, type JSX } from 'react';
import { ArrowLeft, Bot, Database, Library, Save } from 'lucide-react';
import { Button, IconButton, StatusChip } from '@shared/ui';
import {
  selectCopilotStagedLibraryTemplateDraft,
  useCopilotPanelController,
} from '@features/story/copilot/copilot-panel-controller';
import styles from '@features/story/StoryProfileFieldsScreen.module.css';
import {
  createProfileFieldFormWithFieldType,
  createProfileFieldKeySuggestion,
  defaultVisibilityOptions,
  fieldTypeOptions,
  genderScopeOptions,
  getValueFormatOptionsForFieldType,
  type NewProfileFieldSettingsForm,
  type StoryProfileField,
} from '@features/story/story-profile-fields-screen-model';
import {
  buildLibraryTemplateSettings,
  createEmptyLibraryTemplateForm,
  createLibraryTemplateFormFromCopilotDraft,
  createLibraryTemplateFormFromTemplate,
  getLibraryErrorMessage,
  getLibraryFieldGroupOptions,
  LIBRARY_TEMPLATE_KIND,
  validateLibraryTemplateForm,
  type LibraryTemplateForm,
  type StoryAttributeLibraryTemplate,
} from './story-attribute-library-screen-model';
import type { StoryAttributeLibraryGroup } from './story-attribute-library-groups-screen-model';

type LoadStatus = 'loading' | 'loaded' | 'not-found' | 'error';
type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export type StoryAttributeLibraryTemplateScreenProps = {
  readonly templateId?: string;
  readonly onBack: () => Promise<void> | void;
  readonly onSaved: () => Promise<void> | void;
};

export function StoryAttributeLibraryTemplateScreen({
  templateId,
  onBack,
  onSaved,
}: StoryAttributeLibraryTemplateScreenProps): JSX.Element {
  const openCopilotPanel = useCopilotPanelController((state) => state.open);
  // Направление «Принять заполняет форму»: apply в панели соавтора больше не пишет шаблон в БД —
  // вместо этого кладёт черновик сюда, а экран подставляет его в левую форму на ревью.
  const stagedLibraryTemplateDraft = useCopilotPanelController(
    selectCopilotStagedLibraryTemplateDraft,
  );
  const consumeStagedLibraryTemplateDraft = useCopilotPanelController(
    (state) => state.consumeStagedLibraryTemplateDraft,
  );
  const [templates, setTemplates] = useState<readonly StoryAttributeLibraryTemplate[]>([]);
  const [groups, setGroups] = useState<readonly StoryAttributeLibraryGroup[]>([]);
  const [form, setForm] = useState<LibraryTemplateForm>(() => createEmptyLibraryTemplateForm());
  const [isKeyTouched, setIsKeyTouched] = useState(false);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [saveError, setSaveError] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const isEditMode = templateId !== undefined;
  const valueFormatOptions = getValueFormatOptionsForFieldType(form.fieldType);
  const baseGroupOptions = getLibraryFieldGroupOptions(groups);
  // Легаси/рукописный ключ категории у существующего шаблона (не из справочника): показываем его
  // отдельным пунктом, чтобы сохранение без смены категории не затирало значение молча — тот же
  // паттерн, что в проектном редакторе поля.
  const groupOptions = baseGroupOptions.some((option) => option.value === form.group)
    ? baseGroupOptions
    : [
        { label: `(неизвестная категория: ${form.group})`, value: form.group },
        ...baseGroupOptions,
      ];

  useEffect(() => {
    let cancelled = false;

    async function loadTemplate(): Promise<void> {
      setLoadStatus('loading');
      setSaveError('');
      setSaveStatus('idle');

      try {
        const [loaded, loadedGroups] = await Promise.all([
          window.infinity.storyLibrary.listTemplates({
            kindId: LIBRARY_TEMPLATE_KIND,
            includeNsfw: true,
          }),
          window.infinity.storyLibrary.listGroups({ kindId: LIBRARY_TEMPLATE_KIND }),
        ]);

        if (cancelled) {
          return;
        }

        setTemplates(loaded);
        setGroups(loadedGroups);

        if (templateId === undefined) {
          setForm(createEmptyLibraryTemplateForm());
          setIsKeyTouched(false);
          setLoadStatus('loaded');
          return;
        }

        const templateToEdit = loaded.find((template) => template.id === templateId);

        if (templateToEdit === undefined) {
          setLoadStatus('not-found');
          return;
        }

        setForm(createLibraryTemplateFormFromTemplate(templateToEdit));
        setIsKeyTouched(true);
        setLoadStatus('loaded');
      } catch {
        if (!cancelled) {
          setLoadStatus('error');
        }
      }
    }

    void loadTemplate();

    return () => {
      cancelled = true;
    };
  }, [templateId]);

  // Направление «Принять заполняет форму»: staged-черновик из панели подставляем в левую форму —
  // но только в режиме создания (в режиме редактирования уже открыт конкретный существующий
  // шаблон, черновик предложения его подменять не должен). В любом режиме черновик потребляется
  // ровно один раз, чтобы он не завис в контроллере и не подставился повторно при ремоунте экрана.
  useEffect(() => {
    if (stagedLibraryTemplateDraft === null) {
      return;
    }

    if (templateId === undefined) {
      // Легитимный one-shot приём внешнего сигнала стора (staged-черновик соавтора) в локальную
      // форму — не каскадная синхронизация: consumeStagedLibraryTemplateDraft ниже гасит источник,
      // эффект не зациклится. Тот же осознанный disable, что и в StorySceneScreen (scene.patch → форма).
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setForm(createLibraryTemplateFormFromCopilotDraft(stagedLibraryTemplateDraft));
      setIsKeyTouched(true);
      setSaveError('');
      setSaveStatus('idle');
    }

    consumeStagedLibraryTemplateDraft();
  }, [stagedLibraryTemplateDraft, templateId, consumeStagedLibraryTemplateDraft]);

  function handleBack(): void {
    void onBack();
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

  // Ф7c: AI-предложение шаблона теперь идёт через панель соавтора (attribute-template.create) —
  // предложенный шаблон создаётся отдельным действием автора (apply), а не подставляется в этот
  // черновик формы, как это делал снесённый drawer.
  function handleOpenCopilot(): void {
    openCopilotPanel({ prompt: 'Предложи шаблон атрибута: ' });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (saveStatus === 'saving') {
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
      if (templateId !== undefined) {
        await window.infinity.storyLibrary.updateTemplate({
          id: templateId,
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
      } else {
        await window.infinity.storyLibrary.createTemplate({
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
      }

      setSaveStatus('saved');
      void onSaved();
    } catch (error) {
      setSaveError(getLibraryErrorMessage(error));
      setSaveStatus('error');
    }
  }

  return (
    <section aria-labelledby="story-attribute-library-template-title" className={styles.screen}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <Library size={16} aria-hidden="true" />
            Глобальная библиотека
          </span>
          <h1 id="story-attribute-library-template-title">
            {isEditMode ? 'Редактирование шаблона' : 'Создание шаблона'}
          </h1>
          <p>Шаблон атрибута персонажа</p>
        </div>
        <div className={styles.actions}>
          {loadStatus === 'loaded' ? (
            <Button onClick={handleOpenCopilot}>
              <Bot size={16} aria-hidden="true" />
              Соавтор
            </Button>
          ) : null}
          <IconButton label="Назад к библиотеке" onClick={handleBack}>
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
              title={saveError || 'Не сохранено'}
              tone="warning"
            >
              Не сохранено
            </StatusChip>
          ) : null}
        </div>
      </header>

      {saveStatus === 'error' && saveError.length > 0 ? (
        <p className={styles.saveError} role="alert">
          {saveError}
        </p>
      ) : null}

      {renderContent()}
    </section>
  );

  function renderContent(): JSX.Element {
    if (loadStatus === 'loading') {
      return <p className={styles.message}>Загружаем шаблон...</p>;
    }

    if (loadStatus === 'not-found') {
      return <p className={styles.message}>Шаблон атрибута не найден.</p>;
    }

    if (loadStatus === 'error') {
      return <p className={styles.message}>Не удалось открыть редактор шаблона.</p>;
    }

    return (
      <main className={styles.layout}>
        <form
          aria-label={isEditMode ? 'Редактирование шаблона' : 'Новый шаблон'}
          className={styles.createFieldForm}
          onSubmit={(event) => void handleSubmit(event)}
        >
          <header>
            <div>
              <span className={styles.kicker}>library template</span>
              <h2>{isEditMode ? 'Редактировать шаблон' : 'Новый шаблон'}</h2>
            </div>
          </header>
          <div className={styles.formGrid}>
            <label className={styles.formField}>
              <span>Название</span>
              <input
                onChange={(event) => handleLabelChange(event.currentTarget.value)}
                placeholder="Например: Боевой стиль"
                value={form.label}
              />
            </label>
            <label className={styles.formField}>
              <span>Ключ</span>
              <input
                disabled={isEditMode}
                onChange={(event) => {
                  const { value } = event.currentTarget;

                  setIsKeyTouched(true);
                  setForm((current) => ({ ...current, key: value }));
                }}
                placeholder="combat_style"
                value={form.key}
              />
            </label>
            <label className={styles.formField}>
              <span>Тип</span>
              <select
                onChange={(event) => {
                  const fieldType = event.currentTarget.value as StoryProfileField['fieldType'];

                  setForm((current) => ({
                    ...createProfileFieldFormWithFieldType(current, fieldType),
                    isNsfw: current.isNsfw,
                  }));
                }}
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
                onChange={(event) => {
                  const value = event.currentTarget.value as StoryProfileField['valueFormat'];

                  setForm((current) => ({ ...current, valueFormat: value }));
                }}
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
                onChange={(event) => {
                  const value = event.currentTarget.value as StoryProfileField['genderScope'];

                  setForm((current) => ({ ...current, genderScope: value }));
                }}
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
                onChange={(event) => {
                  const value = event.currentTarget.value as StoryProfileField['defaultVisibility'];

                  setForm((current) => ({ ...current, defaultVisibility: value }));
                }}
                value={form.defaultVisibility}
              >
                {defaultVisibilityOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <small className={styles.fieldHint}>
                Атрибут из этого шаблона у персонажа будет таким по умолчанию. На самом персонаже
                видимость можно переопределить.
              </small>
            </label>
            <label className={styles.formField}>
              <span>Категория</span>
              <select
                onChange={(event) => {
                  const { value } = event.currentTarget;

                  setForm((current) => ({ ...current, group: value }));
                }}
                value={form.group}
              >
                {groupOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <small className={styles.fieldHint}>
                Секция вики, куда попадёт поле при добавлении шаблона в проект. Доступны только
                стандартные категории: свои категории живут внутри проектов.
              </small>
            </label>
          </div>

          <TemplateTypeSettings form={form} onSettingsChange={handleSettingsChange} />

          <label className={styles.formField}>
            <span>Описание</span>
            <textarea
              onChange={(event) => {
                const { value } = event.currentTarget;

                setForm((current) => ({ ...current, description: value }));
              }}
              placeholder="Что хранится в этом поле и как его заполнять."
              rows={3}
              value={form.description}
            />
          </label>
          <label className={styles.formField}>
            <span>Подсказка AI</span>
            <textarea
              onChange={(event) => {
                const { value } = event.currentTarget;

                setForm((current) => ({ ...current, promptHint: value }));
              }}
              placeholder="Опциональная инструкция для ассистентов."
              rows={2}
              value={form.promptHint}
            />
          </label>
          <div className={styles.formToggles}>
            <label className={styles.toggle}>
              <input
                checked={form.includeInContext}
                onChange={(event) => {
                  const { checked } = event.currentTarget;

                  setForm((current) => ({ ...current, includeInContext: checked }));
                }}
                type="checkbox"
              />
              <span>Добавлять в контекст</span>
            </label>
            <label className={styles.toggle}>
              <input
                checked={form.isRequired}
                onChange={(event) => {
                  const { checked } = event.currentTarget;

                  setForm((current) => ({ ...current, isRequired: checked }));
                }}
                type="checkbox"
              />
              <span>Обязательное</span>
            </label>
            <label className={styles.toggle}>
              <input
                checked={form.isNsfw}
                onChange={(event) => {
                  const { checked } = event.currentTarget;

                  setForm((current) => ({ ...current, isNsfw: checked }));
                }}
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
            <Button disabled={saveStatus === 'saving'} onClick={handleBack}>
              Отмена
            </Button>
          </div>
        </form>

        <aside aria-label="Сводка библиотеки" className={styles.summaryPanel}>
          <span className={styles.kicker}>
            <Database size={15} aria-hidden="true" />
            Library
          </span>
          <h2>Шаблоны атрибутов</h2>
          <dl className={styles.summaryList}>
            <SummaryRow label="Всего шаблонов" value={String(templates.length)} />
            <SummaryRow
              label="18+"
              value={String(templates.filter((template) => template.isNsfw).length)}
            />
            <SummaryRow
              label="Приватные"
              value={String(
                templates.filter((template) => template.defaultVisibility === 'private').length,
              )}
            />
          </dl>
          <p>
            {isEditMode
              ? 'Ключ шаблона остаётся прежним. Изменения применяются только к будущим добавлениям в проекты.'
              : 'Шаблон станет доступен на экране полей профиля персонажа во всех проектах.'}
          </p>
        </aside>
      </main>
    );
  }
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
