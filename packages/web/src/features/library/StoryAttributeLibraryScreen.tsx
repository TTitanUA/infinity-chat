import { useEffect, useMemo, useState, type JSX } from 'react';
import { ArrowLeft, Library, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button, IconButton } from '@shared/ui';
import {
  selectCopilotAppliedSeq,
  useCopilotPanelController,
} from '@features/story/copilot/copilot-panel-controller';
import {
  describeFieldType,
  describeProfileFieldValueFormat,
} from '@features/story/story-profile-fields-screen-model';
import {
  describeLibraryFieldGroup,
  getLibraryErrorMessage,
  LIBRARY_TEMPLATE_KIND,
  sortLibraryTemplates,
  type StoryAttributeLibraryTemplate,
} from './story-attribute-library-screen-model';
import type { StoryAttributeLibraryGroup } from './story-attribute-library-groups-screen-model';
import { LibraryNav } from './LibraryNav';
import styles from './StoryAttributeLibraryScreen.module.css';

type LoadStatus = 'loading' | 'loaded' | 'error';

export type StoryAttributeLibraryScreenProps = {
  readonly onBack?: (() => void) | undefined;
  readonly onCreate: () => void;
  readonly onEdit: (templateId: string) => void;
  readonly onOpenGroups: () => void;
};

export function StoryAttributeLibraryScreen({
  onBack,
  onCreate,
  onEdit,
  onOpenGroups,
}: StoryAttributeLibraryScreenProps): JSX.Element {
  const [templates, setTemplates] = useState<readonly StoryAttributeLibraryTemplate[]>([]);
  const [groups, setGroups] = useState<readonly StoryAttributeLibraryGroup[]>([]);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState('');

  const sortedTemplates = useMemo(() => sortLibraryTemplates(templates), [templates]);
  // Применение предложения соавтора («Принять» в панели) должно сразу отражаться в списке — иначе
  // созданный шаблон невидим до F5 и apply выглядит как «ничего не произошло».
  const appliedTemplateSeq = useCopilotPanelController(
    selectCopilotAppliedSeq('attribute-template.create'),
  );

  useEffect(() => {
    let cancelled = false;

    async function loadLibrary(): Promise<void> {
      setLoadStatus('loading');

      try {
        const [loadedTemplates, loadedGroups] = await Promise.all([
          window.infinity.storyLibrary.listTemplates({
            kindId: LIBRARY_TEMPLATE_KIND,
            includeNsfw: true,
          }),
          window.infinity.storyLibrary.listGroups({ kindId: LIBRARY_TEMPLATE_KIND }),
        ]);

        if (!cancelled) {
          setTemplates(loadedTemplates);
          setGroups(loadedGroups);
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
  }, [appliedTemplateSeq]);

  async function handleDelete(id: string): Promise<void> {
    setDeleteError('');

    try {
      await window.infinity.storyLibrary.deleteTemplate({ id });
      setTemplates((current) => current.filter((template) => template.id !== id));
      setPendingDeleteId(null);
    } catch (error) {
      setDeleteError(getLibraryErrorMessage(error));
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
          <Button onClick={onCreate} variant="primary">
            <Plus size={16} aria-hidden="true" />
            Новый шаблон
          </Button>
        </header>

        <LibraryNav active="attributes" onSelectAttributes={() => {}} onSelectGroups={onOpenGroups} />

        <p className={styles.intro}>
          Готовые шаблоны атрибутов персонажей. Их можно добавить в любой проект на экране полей
          профиля. Шаблоны с меткой 18+ скрыты в обычных проектах и доступны только во взрослых.
        </p>

        {deleteError.length > 0 ? (
          <p className={styles.saveError} role="alert">
            {deleteError}
          </p>
        ) : null}

        {renderContent()}
      </section>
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
                {describeLibraryFieldGroup(template, groups) === null
                  ? null
                  : ` · ${describeLibraryFieldGroup(template, groups)}`}
              </p>
              {template.description.length > 0 ? (
                <p className={styles.cardDescription}>{template.description}</p>
              ) : null}
            </div>
            <div className={styles.cardActions}>
              <IconButton
                label={`Редактировать «${template.label}»`}
                onClick={() => onEdit(template.id)}
              >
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
