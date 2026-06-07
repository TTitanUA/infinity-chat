import { useEffect, useMemo, useState, type FormEvent, type JSX } from 'react';
import {
  ArrowLeft,
  Bot,
  Check,
  Eye,
  MapPin,
  Save,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { selectActiveOverlay, useUiStore } from '@app/state';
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
import { StoryCharacterAssistantDrawer } from './StoryCharacterAssistantDrawer';
import styles from './StoryCharacterScreen.module.css';
import type { LocationProfilePatchToolCall } from './story-location-assistant-tools';
import {
  applyLocationProposalChange,
  createActiveProfileFieldDefinitions,
  createAssistantProfile,
  createLocationAssistantChatKey,
  createLocationAttributes,
  createLocationForm,
  createLocationProfileProposal,
  describeProfileStatus,
  describeVisibility,
  findLocationEntity,
  getErrorMessage,
  getSourceNodeId,
  profileStatusOptions,
  sortProfileFields,
  type LocationAttributesDraft,
  type LocationEntity,
  type LocationForm,
  type LocationProfileProposal,
  type LocationProfileProposalChange,
  type LocationProfileStatus,
  type LocationProposalField,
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
  readonly projectId: string;
};

export function StoryLocationScreen({
  locationId,
  onBackToProject,
  onOpenProfileFields,
  projectId,
}: StoryLocationScreenProps): JSX.Element {
  const activeOverlay = useUiStore(selectActiveOverlay);
  const closeOverlay = useUiStore((state) => state.closeOverlay);
  const openOverlay = useUiStore((state) => state.openOverlay);
  const [entity, setEntity] = useState<LocationEntity | null>(null);
  const [form, setForm] = useState<LocationForm | null>(null);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteErrorMessage, setDeleteErrorMessage] = useState('');
  const [deleteStatus, setDeleteStatus] = useState<DeleteStatus>('idle');
  const [profileFields, setProfileFields] = useState<readonly ProfileFieldSchema[]>([]);
  const [profileProposal, setProfileProposal] = useState<LocationProfileProposal | null>(null);
  const [project, setProject] = useState<StoryProject | null>(null);
  const [saveErrorMessage, setSaveErrorMessage] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const sourceNodeId = getSourceNodeId(entity?.attributes) ?? locationId;
  const title = form?.name.trim() || form?.label.trim() || 'Локация';
  const screenTitle = 'Редактор локации';
  const assistantOpen = activeOverlay === 'storyLocationAssistant';
  const assistantChatKey = useMemo(
    () => createLocationAssistantChatKey(sourceNodeId),
    [sourceNodeId],
  );
  const activeProfileFieldDefinitions = useMemo(
    () => createActiveProfileFieldDefinitions(profileFields),
    [profileFields],
  );
  const assistantProfile = useMemo(
    () =>
      form === null
        ? null
        : createAssistantProfile(
            form,
            sourceNodeId,
            entity?.refSlug ?? 'UNRESOLVED_REF',
            activeProfileFieldDefinitions,
          ),
    [activeProfileFieldDefinitions, entity?.refSlug, form, sourceNodeId],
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
        setProfileProposal(null);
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

  useEffect(() => {
    return () => {
      if (useUiStore.getState().activeOverlay === 'storyLocationAssistant') {
        useUiStore.getState().closeOverlay();
      }
    };
  }, []);

  useEffect(() => {
    if (
      (loadStatus === 'template-required' ||
        loadStatus === 'not-found' ||
        loadStatus === 'error') &&
      assistantOpen
    ) {
      closeOverlay();
    }
  }, [assistantOpen, closeOverlay, loadStatus]);

  async function handleSaveLocation(): Promise<void> {
    if (form === null || loadStatus !== 'loaded' || saveStatus === 'saving') {
      return;
    }

    const name = form.name.trim();
    const label = form.label.trim() || name;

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
    if (assistantOpen) {
      closeOverlay();
    }

    void onBackToProject();
  }

  function handleAssistantToggle(): void {
    if (assistantOpen) {
      closeOverlay();
      return;
    }

    openOverlay('storyLocationAssistant');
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

      if (assistantOpen) {
        closeOverlay();
      }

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
            attributes: {
              ...current.attributes,
              ...patch,
            },
          },
    );
    setSaveStatus('idle');
  }

  function handleProfileProposal(toolCall: LocationProfilePatchToolCall): void {
    if (form === null) {
      return;
    }

    const proposal = createLocationProfileProposal(toolCall, form, activeProfileFieldDefinitions);

    if (proposal !== null) {
      setProfileProposal(proposal);
    }
  }

  function handleProposalChangeStatus(changeId: string, accepted: boolean): void {
    if (profileProposal === null) {
      return;
    }

    const change = profileProposal.changes.find((item) => item.id === changeId);

    if (!change) {
      return;
    }

    if (accepted) {
      applyProposalChange(change);
    }

    setProfileProposal((current) =>
      current === null
        ? null
        : {
            ...current,
            changes: current.changes.filter((item) => item.id !== changeId),
          },
    );
  }

  function handleAllProposalChanges(accepted: boolean): void {
    if (profileProposal === null) {
      return;
    }

    if (accepted) {
      profileProposal.changes.forEach((change) => applyProposalChange(change));
    }

    setProfileProposal(null);
  }

  function applyProposalChange(change: LocationProfileProposalChange): void {
    setForm((current) =>
      current === null ? current : applyLocationProposalChange(current, change),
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
          <IconButton
            aria-expanded={assistantOpen}
            disabled={loadStatus !== 'loaded'}
            label="AI ассистент"
            onClick={handleAssistantToggle}
          >
            <Bot size={17} aria-hidden="true" />
          </IconButton>
          <IconButton
            disabled={loadStatus !== 'loaded' || entity === null || deleteStatus === 'deleting'}
            label="Удалить локацию"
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

      {assistantOpen && loadStatus === 'loaded' && project !== null && assistantProfile !== null ? (
        <StoryCharacterAssistantDrawer
          assistantKind="location"
          characterId={sourceNodeId}
          chatKey={assistantChatKey}
          onClose={closeOverlay}
          onProfileProposal={(toolCall) =>
            handleProfileProposal(toolCall as LocationProfilePatchToolCall)
          }
          profile={assistantProfile}
          project={project}
          projectId={projectId}
        />
      ) : null}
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
      <main className={styles.layout}>
        <form className={styles.form} onSubmit={handleSubmit}>
          {profileProposal !== null ? (
            <LocationProfileProposalPreview
              onAllChangesStatus={handleAllProposalChanges}
              onChangeStatus={handleProposalChangeStatus}
              proposal={profileProposal}
            />
          ) : null}

          <section className={styles.block}>
            <header>
              <h2>Карточка</h2>
              <p>Минимальная шапка локации: UI-метка, название, статус и описание.</p>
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
                {renderInlineProposal('name')}
              </label>
            </div>
            <div className={styles.twoColumns}>
              <label className={styles.field}>
                <span>Статус</span>
                <select
                  aria-label="Статус"
                  onChange={(event) =>
                    updateAttributes({
                      status: event.currentTarget.value as LocationProfileStatus,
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
                {renderInlineProposal('status')}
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
                {renderInlineProposal('visibility')}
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
              {renderInlineProposal('summary')}
            </label>
          </section>

          <section className={styles.block}>
            <header>
              <h2>Профиль</h2>
              <p>
                Поля локации. Визуальные блоки пишутся compact tag-list через «; », чтобы лучше
                работать в промптах и SD-подобных описаниях.
              </p>
            </header>
            {activeProfileFieldDefinitions.map((field) => (
              <label className={styles.field} key={field.key}>
                <span>{field.label}</span>
                <small>{field.description}</small>
                <textarea
                  aria-label={field.key}
                  onChange={(event) => updateAttributes({ [field.key]: event.currentTarget.value })}
                  rows={field.rows ?? 2}
                  value={form.attributes[field.key]}
                />
                {renderInlineProposal(field.key)}
              </label>
            ))}
          </section>
        </form>

        <aside aria-label="Сводка локации" className={styles.sidebar}>
          <section className={styles.sideBlock}>
            <span className={styles.kicker}>
              <Eye size={15} aria-hidden="true" />
              Snapshot
            </span>
            <h2>{screenTitle}</h2>
            <dl className={styles.summaryList}>
              <SummaryRow label="Статус" value={describeProfileStatus(form.attributes.status)} />
              <SummaryRow label="Тип" value={form.attributes.type || 'не задано'} />
              <SummaryRow label="Функция" value={form.attributes.function || 'не задано'} />
              <SummaryRow label="Видимость" value={describeVisibility(form.visibility)} />
              <SummaryRow
                label="Источник"
                value={entity === null ? 'кандидат карты' : 'кодекс истории'}
              />
            </dl>
          </section>

          <section className={styles.sideBlock}>
            <span className={styles.kicker}>
              <Bot size={15} aria-hidden="true" />
              AI
            </span>
            <h2>Ассистент локации</h2>
            <p>{form.summary || 'Описание локации пока не задано.'}</p>
          </section>

          <section className={styles.sideBlock}>
            <h2>Связи</h2>
            <p>{form.attributes.relations_summary || 'Связи пока не заданы.'}</p>
          </section>
        </aside>
      </main>
    );
  }

  function renderInlineProposal(field: LocationProposalField): JSX.Element | null {
    const change = profileProposal?.changes.find((item) => item.field === field);

    if (!change) {
      return null;
    }

    return (
      <span className={styles.inlineProposal}>
        <span>{change.nextValue}</span>
        <button
          aria-label={`Принять поле ${field}`}
          onClick={() => handleProposalChangeStatus(change.id, true)}
          type="button"
        >
          <Check size={14} aria-hidden="true" />
        </button>
        <button
          aria-label={`Отклонить поле ${field}`}
          onClick={() => handleProposalChangeStatus(change.id, false)}
          type="button"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </span>
    );
  }
}

function DeleteLocationDialog({
  errorMessage,
  isDeleting,
  locationTitle,
  onCancel,
  onConfirm,
}: {
  readonly errorMessage: string;
  readonly isDeleting: boolean;
  readonly locationTitle: string;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}): JSX.Element {
  return (
    <ModalBackdrop>
      <ModalDialog labelledBy="delete-location-title">
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onCancel}
          title="Удалить локацию?"
          titleId="delete-location-title"
        />
        <ModalBody>
          <p>
            Локация <strong>{locationTitle}</strong> будет архивирована и исчезнет из активной карты
            истории.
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

function LocationProfileProposalPreview({
  onAllChangesStatus,
  onChangeStatus,
  proposal,
}: {
  readonly onAllChangesStatus: (accepted: boolean) => void;
  readonly onChangeStatus: (changeId: string, accepted: boolean) => void;
  readonly proposal: LocationProfileProposal;
}): JSX.Element {
  if (proposal.changes.length === 0) {
    return (
      <section
        aria-label="Предложенные правки профиля локации"
        className={styles.proposal}
        role="region"
      >
        <p>Все предложенные правки разобраны.</p>
      </section>
    );
  }

  return (
    <section
      aria-label="Предложенные правки профиля локации"
      className={styles.proposal}
      role="region"
    >
      <header>
        <div>
          <span className={styles.kicker}>AI правка</span>
          <h2>{proposal.summary}</h2>
        </div>
        <div className={styles.proposalActions}>
          <Button onClick={() => onAllChangesStatus(false)} type="button" variant="ghost">
            Отклонить
          </Button>
          <Button onClick={() => onAllChangesStatus(true)} type="button" variant="primary">
            <Check size={16} aria-hidden="true" />
            Принять
          </Button>
        </div>
      </header>
      <ol className={styles.proposalList}>
        {proposal.changes.map((change) => (
          <li key={change.id}>
            <div>
              <strong>{change.label}</strong>
              <p>
                <span>- {change.previousValue || 'пусто'}</span>
                <span>+ {change.nextValue}</span>
              </p>
            </div>
            <div className={styles.proposalFieldActions}>
              <IconButton
                label={`Отклонить поле ${change.field}`}
                onClick={() => onChangeStatus(change.id, false)}
              >
                <X size={15} aria-hidden="true" />
              </IconButton>
              <IconButton
                label={`Принять поле ${change.field}`}
                onClick={() => onChangeStatus(change.id, true)}
              >
                <Check size={15} aria-hidden="true" />
              </IconButton>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
