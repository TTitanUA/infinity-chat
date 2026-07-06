import { useEffect, useMemo, useState, type JSX, type KeyboardEvent } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Database,
  Lock,
  Pencil,
  Plus,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { IpcResponse } from '@shared/ipc';
import type { StoryEntityKindId } from '@shared/story-codex';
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
import styles from './StoryProfileFieldsScreen.module.css';
import {
  buildDeleteGroupConfirmText,
  countFieldsInGroup,
  describeFieldType,
  describeProfileFieldGenderScope,
  describeProfileFieldValueFormat,
  getProfileFieldsErrorMessage,
  getProfileFieldsKindLabel,
  normalizeProfileFieldsKindId,
  sortProfileFieldGroups,
  sortProfileFields,
  STORY_PROFILE_FIELDS_KIND_OPTIONS,
  type StoryProfileField,
  type StoryProfileFieldGroup,
} from './story-profile-fields-screen-model';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type LoadStatus = 'loading' | 'loaded' | 'template-required' | 'not-found' | 'error';
type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

// Виды с собственной вики-страницей (см. FIELD_GROUP_KIND_IDS в StoryProfileFieldCreateScreen.tsx) —
// только для них справочник категорий вообще имеет смысл (остальные виды пока без вики-страницы).
const FIELD_GROUP_KIND_IDS: ReadonlySet<string> = new Set([
  'character',
  'location',
  'faction',
  'rule',
  'quest',
]);

type StoryProfileFieldsScreenProps = {
  readonly kindId: string;
  readonly onBackToProject: () => Promise<void> | void;
  readonly onCreateField: () => Promise<void> | void;
  readonly onEditField: (fieldId: string) => Promise<void> | void;
  readonly onSelectKind: (kindId: StoryEntityKindId) => Promise<void> | void;
  readonly projectId: string;
};

export function StoryProfileFieldsScreen({
  kindId,
  onBackToProject,
  onCreateField,
  onEditField,
  onSelectKind,
  projectId,
}: StoryProfileFieldsScreenProps): JSX.Element {
  const normalizedKindId = useMemo(() => normalizeProfileFieldsKindId(kindId), [kindId]);
  const [fields, setFields] = useState<readonly StoryProfileField[]>([]);
  const [groups, setGroups] = useState<readonly StoryProfileFieldGroup[]>([]);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [project, setProject] = useState<StoryProject | null>(null);
  const [saveErrorMessage, setSaveErrorMessage] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [deleteConfirmGroup, setDeleteConfirmGroup] = useState<StoryProfileFieldGroup | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [newGroupLabel, setNewGroupLabel] = useState('');
  const [creatingGroup, setCreatingGroup] = useState(false);
  const kindLabel = getProfileFieldsKindLabel(normalizedKindId);
  const enabledCount = fields.filter((field) => field.isEnabled).length;
  const showFieldGroups = normalizedKindId !== null && FIELD_GROUP_KIND_IDS.has(normalizedKindId);
  const sortedGroups = useMemo(() => sortProfileFieldGroups(groups), [groups]);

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

        const [loadedFields, loadedGroups] = await Promise.all([
          window.infinity.storyCodex.listProfileFields({
            projectId,
            kindId: normalizedKindId,
            includeDisabled: true,
          }),
          FIELD_GROUP_KIND_IDS.has(normalizedKindId)
            ? window.infinity.storyCodex.listProfileFieldGroups({
                projectId,
                kindId: normalizedKindId,
              })
            : Promise.resolve([]),
        ]);

        if (cancelled) {
          return;
        }

        setFields(sortProfileFields(loadedFields));
        setGroups(loadedGroups);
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

  function handleCreateOpen(): void {
    void onCreateField();
  }

  function handleEditOpen(fieldId: string): void {
    void onEditField(fieldId);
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

  async function handleMoveGroup(groupId: string, direction: -1 | 1): Promise<void> {
    if (normalizedKindId === null || saveStatus === 'saving') {
      return;
    }

    const currentIndex = sortedGroups.findIndex((group) => group.id === groupId);
    const swapIndex = currentIndex + direction;

    if (currentIndex === -1 || swapIndex < 0 || swapIndex >= sortedGroups.length) {
      return;
    }

    const reorderedIds = sortedGroups.map((group) => group.id);
    const [moved] = reorderedIds.splice(currentIndex, 1);

    reorderedIds.splice(swapIndex, 0, moved!);

    setSaveStatus('saving');
    setSaveErrorMessage('');

    try {
      const reorderedGroups = await window.infinity.storyCodex.reorderProfileFieldGroups({
        projectId,
        kindId: normalizedKindId,
        orderedGroupIds: reorderedIds,
      });

      setGroups(reorderedGroups);
      setSaveStatus('saved');
    } catch (error) {
      setSaveErrorMessage(getProfileFieldsErrorMessage(error));
      setSaveStatus('error');
    }
  }

  function handleRenameOpen(group: StoryProfileFieldGroup): void {
    setRenamingGroupId(group.id);
    setRenameDraft(group.label);
    setSaveErrorMessage('');
  }

  function handleRenameCancel(): void {
    setRenamingGroupId(null);
    setRenameDraft('');
  }

  async function handleRenameConfirm(groupId: string): Promise<void> {
    if (saveStatus === 'saving') {
      return;
    }

    setSaveStatus('saving');
    setSaveErrorMessage('');

    try {
      const renamedGroup = await window.infinity.storyCodex.renameProfileFieldGroup({
        projectId,
        groupId,
        label: renameDraft,
      });

      setGroups((current) =>
        current.map((group) => (group.id === renamedGroup.id ? renamedGroup : group)),
      );
      setRenamingGroupId(null);
      setRenameDraft('');
      setSaveStatus('saved');
    } catch (error) {
      setSaveErrorMessage(getProfileFieldsErrorMessage(error));
      setSaveStatus('error');
    }
  }

  function handleRenameKeyDown(event: KeyboardEvent<HTMLInputElement>, groupId: string): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      handleRenameCancel();
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      void handleRenameConfirm(groupId);
    }
  }

  function handleDeleteRequest(group: StoryProfileFieldGroup): void {
    setSaveErrorMessage('');
    setDeleteConfirmGroup(group);
  }

  function handleDeleteCancel(): void {
    if (deleting) {
      return;
    }

    setDeleteConfirmGroup(null);
  }

  async function handleDeleteConfirm(): Promise<void> {
    if (deleteConfirmGroup === null || deleting || normalizedKindId === null) {
      return;
    }

    setDeleting(true);
    setSaveErrorMessage('');

    try {
      await window.infinity.storyCodex.deleteProfileFieldGroup({
        projectId,
        groupId: deleteConfirmGroup.id,
      });

      // Поля категории уехали в «Прочее» на сервере (settings.group вычищен транзакционно) — сам
      // список полей нужно перезагрузить, а не патчить локально: их settings изменились на сервере.
      const [refreshedFields, refreshedGroups] = await Promise.all([
        window.infinity.storyCodex.listProfileFields({
          projectId,
          kindId: normalizedKindId,
          includeDisabled: true,
        }),
        window.infinity.storyCodex.listProfileFieldGroups({ projectId, kindId: normalizedKindId }),
      ]);

      setFields(sortProfileFields(refreshedFields));
      setGroups(refreshedGroups);
      setDeleteConfirmGroup(null);
      setDeleting(false);
    } catch (error) {
      setDeleting(false);
      setSaveErrorMessage(getProfileFieldsErrorMessage(error));
      setSaveStatus('error');
    }
  }

  async function handleCreateGroup(): Promise<void> {
    if (normalizedKindId === null || newGroupLabel.trim().length === 0 || creatingGroup) {
      return;
    }

    setCreatingGroup(true);
    setSaveErrorMessage('');

    try {
      const createdGroup = await window.infinity.storyCodex.createProfileFieldGroup({
        projectId,
        kindId: normalizedKindId,
        label: newGroupLabel,
      });

      setGroups((current) =>
        current.some((group) => group.id === createdGroup.id) ? current : [...current, createdGroup],
      );
      setNewGroupLabel('');
      setCreatingGroup(false);
      setSaveStatus('saved');
    } catch (error) {
      setCreatingGroup(false);
      setSaveErrorMessage(getProfileFieldsErrorMessage(error));
      setSaveStatus('error');
    }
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
            <Button onClick={handleCreateOpen}>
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

      <nav aria-label="Вид сущности" className={styles.kindSwitcher}>
        {STORY_PROFILE_FIELDS_KIND_OPTIONS.map((option) => (
          <button
            aria-current={option.id === normalizedKindId ? 'page' : undefined}
            className={
              option.id === normalizedKindId
                ? `${styles.kindTab} ${styles.kindTabActive}`
                : styles.kindTab
            }
            key={option.id}
            onClick={() => {
              if (option.id !== normalizedKindId) {
                void onSelectKind(option.id);
              }
            }}
            type="button"
          >
            {option.label}
          </button>
        ))}
      </nav>

      {saveStatus === 'error' && saveErrorMessage.length > 0 ? (
        <p className={styles.saveError} role="alert">
          {saveErrorMessage}
        </p>
      ) : null}

      {renderContent()}

      {deleteConfirmGroup !== null ? (
        <ModalBackdrop>
          <ModalDialog labelledBy="story-profile-field-group-delete-title">
            <ModalHeader
              closeLabel="Закрыть"
              onClose={handleDeleteCancel}
              title="Удалить категорию?"
              titleId="story-profile-field-group-delete-title"
            />
            <ModalBody>
              <p>
                {buildDeleteGroupConfirmText({
                  label: deleteConfirmGroup.label,
                  fieldCount: countFieldsInGroup(fields, deleteConfirmGroup.key),
                })}
              </p>
            </ModalBody>
            <ModalFooter>
              <Button disabled={deleting} onClick={handleDeleteCancel} variant="ghost">
                Отмена
              </Button>
              <Button disabled={deleting} onClick={() => void handleDeleteConfirm()} variant="primary">
                <X size={16} aria-hidden="true" />
                {deleting ? 'Удаляю...' : 'Удалить'}
              </Button>
            </ModalFooter>
          </ModalDialog>
        </ModalBackdrop>
      ) : null}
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
          <section aria-label="Список полей профиля" className={styles.fieldGrid}>
            {fields.map((field) => (
              <ProfileFieldCard
                disabled={saveStatus === 'saving'}
                field={field}
                key={field.id}
                onEdit={() => handleEditOpen(field.id)}
                onEnabledChange={(isEnabled) => void handleFieldEnabledChange(field, isEnabled)}
              />
            ))}
          </section>
        </div>

        <div className={styles.sidePanels}>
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

          {showFieldGroups ? (
            <aside aria-label="Категории вики" className={styles.summaryPanel}>
              <span className={styles.kicker}>
                <SlidersHorizontal size={15} aria-hidden="true" />
                Категории вики
              </span>
              <ul className={styles.groupList}>
                {sortedGroups.map((group, index) => (
                  <ProfileFieldGroupRow
                    disabled={saveStatus === 'saving'}
                    group={group}
                    isFirst={index === 0}
                    isLast={index === sortedGroups.length - 1}
                    isRenaming={renamingGroupId === group.id}
                    key={group.id}
                    onDelete={() => handleDeleteRequest(group)}
                    onMoveDown={() => void handleMoveGroup(group.id, 1)}
                    onMoveUp={() => void handleMoveGroup(group.id, -1)}
                    onRenameCancel={handleRenameCancel}
                    onRenameChange={setRenameDraft}
                    onRenameConfirm={() => void handleRenameConfirm(group.id)}
                    onRenameKeyDown={(event) => handleRenameKeyDown(event, group.id)}
                    onRenameOpen={() => handleRenameOpen(group)}
                    renameValue={renameDraft}
                  />
                ))}
              </ul>
              {sortedGroups.length === 0 ? (
                <p>Категорий пока нет — поля этого вида падают в «Прочее».</p>
              ) : null}
              <div className={styles.groupCreateRow}>
                <TextInput
                  aria-label="Название новой категории"
                  disabled={creatingGroup}
                  onChange={(event) => setNewGroupLabel(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      void handleCreateGroup();
                    }
                  }}
                  placeholder="Название категории"
                  value={newGroupLabel}
                />
                <Button
                  disabled={creatingGroup || newGroupLabel.trim().length === 0}
                  onClick={() => void handleCreateGroup()}
                >
                  <Plus size={15} aria-hidden="true" />
                  Категория
                </Button>
              </div>
            </aside>
          ) : null}
        </div>
      </main>
    );
  }
}

function ProfileFieldGroupRow({
  disabled,
  group,
  isFirst,
  isLast,
  isRenaming,
  onDelete,
  onMoveDown,
  onMoveUp,
  onRenameCancel,
  onRenameChange,
  onRenameConfirm,
  onRenameKeyDown,
  onRenameOpen,
  renameValue,
}: {
  readonly disabled: boolean;
  readonly group: StoryProfileFieldGroup;
  readonly isFirst: boolean;
  readonly isLast: boolean;
  readonly isRenaming: boolean;
  readonly onDelete: () => void;
  readonly onMoveDown: () => void;
  readonly onMoveUp: () => void;
  readonly onRenameCancel: () => void;
  readonly onRenameChange: (value: string) => void;
  readonly onRenameConfirm: () => void;
  readonly onRenameKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  readonly onRenameOpen: () => void;
  readonly renameValue: string;
}): JSX.Element {
  return (
    <li className={styles.groupRow}>
      <span className={styles.groupOrderButtons}>
        <IconButton
          disabled={disabled || isFirst}
          label={`Поднять категорию «${group.label}»`}
          onClick={onMoveUp}
        >
          <ChevronUp size={14} aria-hidden="true" />
        </IconButton>
        <IconButton
          disabled={disabled || isLast}
          label={`Опустить категорию «${group.label}»`}
          onClick={onMoveDown}
        >
          <ChevronDown size={14} aria-hidden="true" />
        </IconButton>
      </span>

      {isRenaming ? (
        <TextInput
          aria-label={`Новое название категории «${group.label}»`}
          // Автофокус обязателен: узел инлайн-инпута заменяет узел текста label в том же месте DOM,
          // без autoFocus фокус упал бы на body и Enter/Escape не сработали бы (тот же паттерн, что
          // StoryWikiSegmentEditor/StoryWikiLeadEditor на вики-экране).
          autoFocus
          className={styles.groupRenameInput}
          disabled={disabled}
          onChange={(event) => onRenameChange(event.currentTarget.value)}
          onKeyDown={onRenameKeyDown}
          value={renameValue}
        />
      ) : (
        <span className={styles.groupLabel}>{group.label}</span>
      )}

      <span className={styles.groupRowActions}>
        {group.isSystem ? (
          <span className={styles.groupSystemBadge} title="Системная категория">
            <Lock size={13} aria-hidden="true" />
          </span>
        ) : isRenaming ? (
          <>
            <IconButton disabled={disabled} label="Сохранить название" onClick={onRenameConfirm}>
              <Pencil size={14} aria-hidden="true" />
            </IconButton>
            <IconButton disabled={disabled} label="Отменить переименование" onClick={onRenameCancel}>
              <X size={14} aria-hidden="true" />
            </IconButton>
          </>
        ) : (
          <>
            <IconButton
              disabled={disabled}
              label={`Переименовать категорию «${group.label}»`}
              onClick={onRenameOpen}
            >
              <Pencil size={14} aria-hidden="true" />
            </IconButton>
            <IconButton
              disabled={disabled}
              label={`Удалить категорию «${group.label}»`}
              onClick={onDelete}
              tone="danger"
            >
              <X size={14} aria-hidden="true" />
            </IconButton>
          </>
        )}
      </span>
    </li>
  );
}

function ProfileFieldCard({
  disabled,
  field,
  onEdit,
  onEnabledChange,
}: {
  readonly disabled: boolean;
  readonly field: StoryProfileField;
  readonly onEdit: () => void;
  readonly onEnabledChange: (isEnabled: boolean) => void;
}): JSX.Element {
  return (
    <article className={styles.fieldCard} data-enabled={field.isEnabled}>
      <header className={styles.fieldHeader}>
        <div className={styles.fieldTitle}>
          <span className={styles.fieldKey}>{field.key}</span>
          <h2>{field.label}</h2>
        </div>
        <div className={styles.fieldCardActions}>
          <IconButton disabled={disabled} label={`Редактировать ${field.label}`} onClick={onEdit}>
            <Pencil size={15} aria-hidden="true" />
          </IconButton>
          <label
            className={styles.fieldCardToggle}
            title={field.isEnabled ? 'Отключить поле' : 'Включить поле'}
          >
            <input
              aria-label={`${field.isEnabled ? 'Отключить' : 'Включить'} ${field.label}`}
              checked={field.isEnabled}
              disabled={field.isSystem || disabled}
              onChange={(event) => onEnabledChange(event.currentTarget.checked)}
              type="checkbox"
            />
          </label>
        </div>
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
        {field.kindId === 'character' ? (
          <span>{describeProfileFieldGenderScope(field.genderScope)}</span>
        ) : null}
        {field.includeInContext ? <span>контекст</span> : null}
        {field.defaultVisibility === 'private' ? <span>приватно</span> : null}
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
