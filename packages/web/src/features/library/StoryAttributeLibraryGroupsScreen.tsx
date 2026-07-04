import { useEffect, useMemo, useState, type JSX, type KeyboardEvent } from 'react';
import { ChevronDown, ChevronUp, Library, Lock, Pencil, Plus, X } from 'lucide-react';
import {
  Button,
  IconButton,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  TextInput,
} from '@shared/ui';
import {
  selectCopilotAppliedSeq,
  useCopilotPanelController,
} from '@features/story/copilot/copilot-panel-controller';
import { LIBRARY_TEMPLATE_KIND } from './story-attribute-library-screen-model';
import {
  buildDeleteLibraryGroupConfirmText,
  countTemplatesInGroup,
  getLibraryGroupsErrorMessage,
  sortLibraryGroups,
  type StoryAttributeLibraryGroup,
  type StoryAttributeLibraryTemplateForGroupCount,
} from './story-attribute-library-groups-screen-model';
import { LibraryNav } from './LibraryNav';
import styles from '@features/story/StoryProfileFieldsScreen.module.css';
import libraryStyles from './StoryAttributeLibraryScreen.module.css';

type LoadStatus = 'loading' | 'loaded' | 'error';
type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export type StoryAttributeLibraryGroupsScreenProps = {
  readonly onOpenAttributes: () => void;
};

/**
 * Экран CRUD глобальных категорий библиотеки («Категории» — второй раздел навигации библиотеки).
 * Функциональная копия блока «Категории вики» на StoryProfileFieldsScreen (проектные категории),
 * но: (а) без projectId — глобальный справочник (storyLibrary:*Groups, таблица
 * story_attribute_library_groups), (б) на всю ширину экрана (не боковая панель — единственный
 * контент экрана, а не довесок к списку полей).
 */
export function StoryAttributeLibraryGroupsScreen({
  onOpenAttributes,
}: StoryAttributeLibraryGroupsScreenProps): JSX.Element {
  const [groups, setGroups] = useState<readonly StoryAttributeLibraryGroup[]>([]);
  const [templates, setTemplates] = useState<readonly StoryAttributeLibraryTemplateForGroupCount[]>(
    [],
  );
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [saveErrorMessage, setSaveErrorMessage] = useState('');
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [deleteConfirmGroup, setDeleteConfirmGroup] = useState<StoryAttributeLibraryGroup | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);
  const [newGroupLabel, setNewGroupLabel] = useState('');
  const [creatingGroup, setCreatingGroup] = useState(false);
  const sortedGroups = useMemo(() => sortLibraryGroups(groups), [groups]);
  // «Принять» в панели соавтора создаёт шаблон — счётчики шаблонов в confirm-текстах удаления
  // категорий должны считаться по свежему списку, без F5.
  const appliedTemplateSeq = useCopilotPanelController(
    selectCopilotAppliedSeq('attribute-template.create'),
  );

  useEffect(() => {
    let cancelled = false;

    async function loadGroups(): Promise<void> {
      setLoadStatus('loading');
      setSaveErrorMessage('');
      setSaveStatus('idle');

      try {
        const [loadedGroups, loadedTemplates] = await Promise.all([
          window.infinity.storyLibrary.listGroups({ kindId: LIBRARY_TEMPLATE_KIND }),
          window.infinity.storyLibrary.listTemplates({
            kindId: LIBRARY_TEMPLATE_KIND,
            includeNsfw: true,
          }),
        ]);

        if (cancelled) {
          return;
        }

        setGroups(loadedGroups);
        setTemplates(loadedTemplates);
        setLoadStatus('loaded');
      } catch {
        if (!cancelled) {
          setLoadStatus('error');
        }
      }
    }

    void loadGroups();

    return () => {
      cancelled = true;
    };
  }, [appliedTemplateSeq]);

  async function handleMoveGroup(groupId: string, direction: -1 | 1): Promise<void> {
    if (saveStatus === 'saving') {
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
      const reorderedGroups = await window.infinity.storyLibrary.reorderGroups({
        kindId: LIBRARY_TEMPLATE_KIND,
        orderedGroupIds: reorderedIds,
      });

      setGroups(reorderedGroups);
      setSaveStatus('saved');
    } catch (error) {
      setSaveErrorMessage(getLibraryGroupsErrorMessage(error));
      setSaveStatus('error');
    }
  }

  function handleRenameOpen(group: StoryAttributeLibraryGroup): void {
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
      const renamedGroup = await window.infinity.storyLibrary.renameGroup({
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
      setSaveErrorMessage(getLibraryGroupsErrorMessage(error));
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

  function handleDeleteRequest(group: StoryAttributeLibraryGroup): void {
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
    if (deleteConfirmGroup === null || deleting) {
      return;
    }

    setDeleting(true);
    setSaveErrorMessage('');

    try {
      await window.infinity.storyLibrary.deleteGroup({ groupId: deleteConfirmGroup.id });

      // Шаблоны категории потеряли settings.group транзакционно на сервере — список шаблонов нужно
      // перезагрузить, а не патчить локально: их settings изменились на сервере.
      const [refreshedGroups, refreshedTemplates] = await Promise.all([
        window.infinity.storyLibrary.listGroups({ kindId: LIBRARY_TEMPLATE_KIND }),
        window.infinity.storyLibrary.listTemplates({
          kindId: LIBRARY_TEMPLATE_KIND,
          includeNsfw: true,
        }),
      ]);

      setGroups(refreshedGroups);
      setTemplates(refreshedTemplates);
      setDeleteConfirmGroup(null);
      setDeleting(false);
    } catch (error) {
      setDeleting(false);
      setSaveErrorMessage(getLibraryGroupsErrorMessage(error));
      setSaveStatus('error');
    }
  }

  async function handleCreateGroup(): Promise<void> {
    if (newGroupLabel.trim().length === 0 || creatingGroup) {
      return;
    }

    setCreatingGroup(true);
    setSaveErrorMessage('');

    try {
      const createdGroup = await window.infinity.storyLibrary.createGroup({
        kindId: LIBRARY_TEMPLATE_KIND,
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
      setSaveErrorMessage(getLibraryGroupsErrorMessage(error));
      setSaveStatus('error');
    }
  }

  return (
    <div className={libraryStyles.screen}>
      <section aria-labelledby="library-groups-title" className={libraryStyles.surface}>
        <header className={libraryStyles.header}>
          <div className={libraryStyles.headingGroup}>
            <span className={libraryStyles.kicker}>
              <Library size={16} aria-hidden="true" />
              Глобальная библиотека
            </span>
            <h1 id="library-groups-title">Категории атрибутов</h1>
          </div>
        </header>

        <LibraryNav active="groups" onSelectAttributes={onOpenAttributes} onSelectGroups={() => {}} />

        <p className={libraryStyles.intro}>
          Категории группируют шаблоны атрибутов в библиотеке и переносятся в проект вместе с
          шаблоном (по названию). Системные категории защищены от переименования и удаления.
        </p>

        {saveErrorMessage.length > 0 ? (
          <p className={libraryStyles.saveError} role="alert">
            {saveErrorMessage}
          </p>
        ) : null}

        {renderContent()}
      </section>

      {deleteConfirmGroup !== null ? (
        <ModalBackdrop>
          <ModalDialog labelledBy="library-group-delete-title">
            <ModalHeader
              closeLabel="Закрыть"
              onClose={handleDeleteCancel}
              title="Удалить категорию?"
              titleId="library-group-delete-title"
            />
            <ModalBody>
              <p>
                {buildDeleteLibraryGroupConfirmText({
                  label: deleteConfirmGroup.label,
                  templateCount: countTemplatesInGroup(templates, deleteConfirmGroup.key),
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
    </div>
  );

  function renderContent(): JSX.Element {
    if (loadStatus === 'loading') {
      return <p className={libraryStyles.message}>Загружаем категории...</p>;
    }

    if (loadStatus === 'error') {
      return <p className={libraryStyles.message}>Не удалось загрузить категории библиотеки.</p>;
    }

    return (
      <>
        <ul className={styles.groupList}>
          {sortedGroups.map((group, index) => (
            <LibraryGroupRow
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
        {sortedGroups.length === 0 ? <p className={libraryStyles.message}>Категорий пока нет.</p> : null}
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
      </>
    );
  }
}

function LibraryGroupRow({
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
  readonly group: StoryAttributeLibraryGroup;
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
          // Автофокус обязателен: узел инлайн-инпута заменяет узел текста label в том же месте DOM
          // (тот же паттерн, что и ProfileFieldGroupRow на StoryProfileFieldsScreen).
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
