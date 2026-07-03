import { useEffect, useMemo, useState, type FormEvent, type JSX } from 'react';
import {
  Archive,
  ArrowLeft,
  BookOpen,
  MapPin,
  Save,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { Button, IconButton, StatusChip } from '@shared/ui';
import { useCopilotPanelController } from './copilot/copilot-panel-controller';
import styles from './StoryCharacterScreen.module.css';
import { DeleteLocationDialog, StoryLocationScreenContent } from './story-location-screen-ui';
import {
  createActiveProfileFieldDefinitions,
  createLocationAttributes,
  createLocationForm,
  findLocationEntity,
  getErrorMessage,
  getSourceNodeId,
  sortProfileFields,
  type LocationAttributesDraft,
  type LocationEntity,
  type LocationForm,
  type ProfileFieldSchema,
  type StoryProject,
} from './story-location-screen-model';

type LoadStatus = 'error' | 'loaded' | 'loading' | 'not-found' | 'template-required';
type DeleteStatus = 'deleting' | 'error' | 'idle';
type SaveStatus = 'error' | 'idle' | 'saved' | 'saving';

type StoryLocationScreenProps = {
  readonly locationId: string;
  readonly onBackToProject: () => Promise<void> | void;
  readonly onOpenProfileFields?: () => Promise<void> | void;
  readonly onOpenWiki?: () => Promise<void> | void;
  readonly projectId: string;
};

export function StoryLocationScreen({
  locationId,
  onBackToProject,
  onOpenProfileFields,
  onOpenWiki,
  projectId,
}: StoryLocationScreenProps): JSX.Element {
  const openCopilotPanel = useCopilotPanelController((state) => state.open);
  const [entity, setEntity] = useState<LocationEntity | null>(null);
  const [form, setForm] = useState<LocationForm | null>(null);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteErrorMessage, setDeleteErrorMessage] = useState('');
  const [deleteStatus, setDeleteStatus] = useState<DeleteStatus>('idle');
  const [profileFields, setProfileFields] = useState<readonly ProfileFieldSchema[]>([]);
  const [project, setProject] = useState<StoryProject | null>(null);
  const [saveErrorMessage, setSaveErrorMessage] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const sourceNodeId = getSourceNodeId(entity?.attributes) ?? locationId;
  const title = form?.name.trim() || form?.label.trim() || 'Локация';
  const screenTitle = 'Редактор локации';
  const activeProfileFieldDefinitions = useMemo(
    () => createActiveProfileFieldDefinitions(profileFields),
    [profileFields],
  );

  useEffect(() => {
    let cancelled = false;

    async function loadLocationScreen(): Promise<void> {
      setLoadStatus('loading');
      setSaveErrorMessage('');
      setSaveStatus('idle');

      try {
        const [loadedProject, loadedLocations, loadedProfileFields] = await Promise.all([
          window.infinity.projects.get({ id: projectId }),
          window.infinity.storyCodex.listEntities({ projectId, kindId: 'location' }),
          window.infinity.storyCodex.listProfileFields({ projectId, kindId: 'location' }),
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

        const loadedEntity = findLocationEntity(loadedLocations, locationId);

        if (!loadedEntity) {
          setProject(loadedProject);
          setLoadStatus('not-found');
          return;
        }

        setEntity(loadedEntity);
        setForm(createLocationForm(loadedEntity));
        setProfileFields(sortProfileFields(loadedProfileFields));
        setProject(loadedProject);
        setLoadStatus('loaded');
      } catch {
        if (!cancelled) {
          setLoadStatus('error');
        }
      }
    }

    void loadLocationScreen();

    return () => {
      cancelled = true;
    };
  }, [locationId, projectId]);

  async function handleSaveLocation(): Promise<void> {
    if (form === null || loadStatus !== 'loaded' || saveStatus === 'saving') {
      return;
    }

    const name = form.name.trim();
    const label = name;

    if (name.length === 0) {
      setSaveErrorMessage('Название локации обязательно.');
      setSaveStatus('error');
      return;
    }

    setSaveErrorMessage('');
    setSaveStatus('saving');

    try {
      const attributes = createLocationAttributes({
        draft: form.attributes,
        existingAttributes: entity?.attributes,
        name,
        sourceNodeId,
      });
      const savedEntity =
        entity === null
          ? await window.infinity.storyCodex.createEntity({
              projectId,
              kindId: 'location',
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
    void handleSaveLocation();
  }

  function handleBack(): void {
    void onBackToProject();
  }

  function handleDiscussWithCopilot(): void {
    openCopilotPanel({
      scope: { type: 'entity', id: sourceNodeId },
      threadTitle: `Обсудить: ${title}`,
      prompt: `Обсудим локацию «${title}».`,
    });
  }

  function handleOpenProfileFields(): void {
    void onOpenProfileFields?.();
  }

  function handleOpenWiki(): void {
    void onOpenWiki?.();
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

  function updateForm(patch: Partial<LocationForm>): void {
    setForm((current) => (current === null ? current : { ...current, ...patch }));
    setSaveStatus('idle');
  }

  function updateAttributes(patch: Partial<LocationAttributesDraft>): void {
    setForm((current) =>
      current === null
        ? current
        : {
            ...current,
            attributes: mergeAttributePatch(current.attributes, patch),
          },
    );
    setSaveStatus('idle');
  }

  return (
    <section aria-labelledby="story-location-title" className={styles.screen}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <MapPin size={16} aria-hidden="true" />
            Story location
          </span>
          <h1 id="story-location-title">{title}</h1>
          <p>{project?.title ?? screenTitle}</p>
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
          {onOpenWiki ? (
            <IconButton
              disabled={loadStatus !== 'loaded' || entity === null}
              label="Вики"
              onClick={handleOpenWiki}
            >
              <BookOpen size={17} aria-hidden="true" />
            </IconButton>
          ) : null}
          <IconButton
            disabled={loadStatus !== 'loaded'}
            label="Обсудить с соавтором"
            onClick={handleDiscussWithCopilot}
          >
            <Sparkles size={17} aria-hidden="true" />
          </IconButton>
          <IconButton
            disabled={loadStatus !== 'loaded' || entity === null || deleteStatus === 'deleting'}
            label="Вывести локацию из игры"
            onClick={handleDeleteRequest}
          >
            <Archive size={17} aria-hidden="true" />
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
            onClick={() => void handleSaveLocation()}
            variant="primary"
          >
            <Save size={16} aria-hidden="true" />
            Сохранить локацию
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
        <DeleteLocationDialog
          errorMessage={deleteErrorMessage}
          isDeleting={deleteStatus === 'deleting'}
          locationTitle={title}
          onCancel={handleDeleteCancel}
          onConfirm={() => void handleDeleteConfirm()}
        />
      ) : null}
    </section>
  );

  function renderContent(): JSX.Element {
    if (loadStatus === 'loading') {
      return <p className={styles.message}>Загружаем локацию...</p>;
    }

    if (loadStatus === 'template-required') {
      return <p className={styles.message}>Сначала выберите шаблон истории.</p>;
    }

    if (loadStatus === 'not-found') {
      return <p className={styles.message}>Локация не найдена.</p>;
    }

    if (loadStatus === 'error' || form === null) {
      return <p className={styles.message}>Не удалось открыть экран локации.</p>;
    }

    return (
      <StoryLocationScreenContent
        activeProfileFieldDefinitions={activeProfileFieldDefinitions}
        entity={entity}
        form={form}
        onAttributesChange={updateAttributes}
        onFormChange={updateForm}
        onSubmit={handleSubmit}
        screenTitle={screenTitle}
      />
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
