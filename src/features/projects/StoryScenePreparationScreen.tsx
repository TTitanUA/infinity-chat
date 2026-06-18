import { useMemo, useState, type ChangeEvent, type JSX, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import {
  Button,
  Field,
  FormActions,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  StatusChip,
  TextInput,
} from '@shared/ui';
import { storyScenePreparationSessionQueryKey } from './story-scene-query-keys';
import {
  buildStoryScenePreparationPayload,
  deriveStoryScenePreparationDraft,
  parseStorySceneTextList,
  resolveStoryScenePresentEntities,
  validateStoryScenePreparationDraft,
  type StoryScenePreparationDraft,
  type StoryScenePreparationValidationCode,
  type StoryScenePreparationValidationErrors,
  type StoryScenePresentEntity,
} from './story-scene-preparation-model';
import styles from './StoryScenePreparationScreen.module.css';

type Session = NonNullable<IpcResponse<'sessions:get'>>;
type FileDto = IpcResponse<'files:listProjectFiles'>[number];
type CharacterAgent = IpcResponse<'storyCharacterAgents:list'>[number];
type ValidationField = keyof StoryScenePreparationValidationErrors;
type ConfirmPreparationSnapshot = {
  readonly preparation: ReturnType<typeof buildStoryScenePreparationPayload>;
  readonly sessionId: string;
};

const validationTranslationKeys: Record<StoryScenePreparationValidationCode, string> = {
  locationRequired: 'storySession.validation.locationRequired',
  npcAgentsUnknownReference: 'storySession.validation.unknownStoryEntityReference',
  openingSituationRequired: 'storySession.validation.openingSituationRequired',
  participantsRequired: 'storySession.validation.participantsRequired',
  participantsUnknownReference: 'storySession.validation.unknownStoryEntityReference',
  storyEntityReferencesUnavailable: 'storySession.validation.storyEntityReferencesUnavailable',
};

type StoryScenePreparationScreenProps = {
  readonly onBackToProject?: (() => Promise<void> | void) | undefined;
  readonly projectId: string;
  readonly sessionId: string;
};

export function StoryScenePreparationScreen({
  onBackToProject,
  projectId,
  sessionId,
}: StoryScenePreparationScreenProps): JSX.Element {
  return (
    <StoryScenePreparationSession
      key={sessionId}
      onBackToProject={onBackToProject}
      projectId={projectId}
      sessionId={sessionId}
    />
  );
}

function StoryScenePreparationSession({
  onBackToProject,
  projectId,
  sessionId,
}: StoryScenePreparationScreenProps): JSX.Element {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [draftOverride, setDraftOverride] = useState<StoryScenePreparationDraft | null>(null);
  const [errors, setErrors] = useState<StoryScenePreparationValidationErrors>({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmSnapshot, setConfirmSnapshot] = useState<ConfirmPreparationSnapshot | null>(null);

  const sessionQuery = useQuery({
    queryFn: () => window.infinity.sessions.get({ id: sessionId }),
    queryKey: storyScenePreparationSessionQueryKey(sessionId),
  });
  const isNonEditable = isNonEditableStoryScene(sessionQuery.data ?? null);
  const filesQuery = useQuery({
    enabled: sessionQuery.isSuccess && !isNonEditable,
    queryFn: () => window.infinity.files.listProjectFiles({ projectId }),
    queryKey: ['story-scene-preparation-files', projectId],
  });
  const characterAgentsQuery = useQuery({
    enabled: sessionQuery.isSuccess && !isNonEditable,
    queryFn: () => window.infinity.storyCharacterAgents.list({ projectId }),
    queryKey: ['story-character-agents', projectId],
  });
  const characterEntitiesQuery = useQuery({
    enabled: sessionQuery.isSuccess && !isNonEditable,
    queryFn: () => window.infinity.storyCodex.listEntities({ projectId, kindId: 'character' }),
    queryKey: ['story-scene-preparation-character-entities', projectId],
  });
  const confirmMutation = useMutation({
    mutationFn: async (snapshot: ConfirmPreparationSnapshot) => {
      await ensureSelectedCharacterAgentsEnabled({
        agents: characterAgentsQuery.data ?? [],
        projectId,
        selectedEntityIds: getSelectedCharacterAgentEntityIds(snapshot.preparation),
      });
      await window.infinity.storyScenes.updatePreparation(snapshot);
      return window.infinity.storyScenes.confirmPreparation({ sessionId: snapshot.sessionId });
    },
    onSuccess: (updatedSession, snapshot) => {
      queryClient.setQueryData(
        storyScenePreparationSessionQueryKey(snapshot.sessionId),
        updatedSession,
      );
      setConfirmOpen(false);
      setConfirmSnapshot(null);
    },
  });
  const draftGoalsMutation = useMutation({
    mutationFn: (input: IpcRequest<'storyScenes:draftInitialGoals'>) =>
      window.infinity.storyScenes.draftInitialGoals(input),
    onSuccess: (result) => {
      setDraftOverride((current) => {
        const base = current ?? serverDraft;
        const merged = { ...base.sceneGoalsByEntityId };

        for (const [entityId, goals] of Object.entries(result.goalsByEntityId)) {
          if (goals.length > 0) {
            merged[entityId] = goals.join('\n');
          }
        }

        return { ...base, sceneGoalsByEntityId: merged };
      });
    },
  });
  const storyEntityReferencesLoaded = characterEntitiesQuery.isSuccess;
  const isPreparationFormBlocked = !storyEntityReferencesLoaded;
  const entityReferences = useMemo(
    () => characterEntitiesQuery.data ?? [],
    [characterEntitiesQuery.data],
  );
  const serverDraft = storyEntityReferencesLoaded
    ? deriveStoryScenePreparationDraft(sessionQuery.data ?? null, entityReferences)
    : maskStoryEntityReferenceDraft(
        deriveStoryScenePreparationDraft(sessionQuery.data ?? null, entityReferences),
      );
  const draft = draftOverride ?? serverDraft;

  const fileIds = useMemo(() => new Set(draft.referenceFileIds), [draft.referenceFileIds]);
  const selectedAgentRefs = useMemo(
    () => new Set(parseStorySceneTextList(draft.npcAgentsText)),
    [draft.npcAgentsText],
  );
  const presentEntities = useMemo(
    () => resolveStoryScenePresentEntities(draft, entityReferences),
    [draft, entityReferences],
  );

  if (sessionQuery.isPending) {
    return (
      <SceneShell onBackToProject={onBackToProject}>
        <p className={styles.statusText}>{t('storySession.loading')}</p>
      </SceneShell>
    );
  }

  if (sessionQuery.isError || !sessionQuery.data) {
    return (
      <SceneShell onBackToProject={onBackToProject}>
        <StatusChip dotLabel={t('storySession.loadError')} role="alert" tone="warning">
          {t('storySession.loadError')}
        </StatusChip>
      </SceneShell>
    );
  }

  if (isNonEditable) {
    return (
      <SceneShell onBackToProject={onBackToProject}>
        <ReadyPlaceholder />
      </SceneShell>
    );
  }

  const updateDraft = (
    patch: Partial<StoryScenePreparationDraft>,
    changedValidationField?: ValidationField,
  ): void => {
    setDraftOverride((current) => ({ ...(current ?? serverDraft), ...patch }));

    if (!changedValidationField) {
      return;
    }

    setErrors((current) => {
      if (!current[changedValidationField]) {
        return current;
      }

      const nextErrors = { ...current };
      delete nextErrors[changedValidationField];

      return nextErrors;
    });
  };

  const handleSubmit = (): void => {
    if (!storyEntityReferencesLoaded) {
      setErrors({
        npcAgentsText: 'storyEntityReferencesUnavailable',
        participantsText: 'storyEntityReferencesUnavailable',
      });
      confirmMutation.reset();
      return;
    }

    const nextErrors = validateStoryScenePreparationDraft(draft, entityReferences, {
      storyEntityReferencesLoaded,
    });

    setErrors(nextErrors);
    confirmMutation.reset();

    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    setConfirmSnapshot({
      preparation: buildStoryScenePreparationPayload(draft, entityReferences, {
        storyEntityReferencesLoaded,
      }),
      sessionId,
    });
    setConfirmOpen(true);
  };

  const handleFileToggle = (fileId: string, checked: boolean): void => {
    const nextFileIds = new Set(draft.referenceFileIds);

    if (checked) {
      nextFileIds.add(fileId);
    } else {
      nextFileIds.delete(fileId);
    }

    updateDraft({ referenceFileIds: [...nextFileIds] });
  };

  const handleSceneGoalsChange = (entityId: string, value: string): void => {
    updateDraft({ sceneGoalsByEntityId: { ...draft.sceneGoalsByEntityId, [entityId]: value } });
  };

  const handleGenerateGoals = (): void => {
    if (presentEntities.length === 0) {
      return;
    }

    const summaryByEntityId = new Map(entityReferences.map((entity) => [entity.id, entity.summary]));

    draftGoalsMutation.mutate({
      projectId,
      sessionId,
      location: draft.location,
      openingSituation: draft.openingSituation,
      characters: presentEntities.map((entity) => ({
        entityId: entity.entityId,
        label: entity.label,
        summary: summaryByEntityId.get(entity.entityId) ?? '',
      })),
    });
  };

  const handleCharacterAgentToggle = (entityRef: string, checked: boolean): void => {
    const nextAgentRefs = new Set(parseStorySceneTextList(draft.npcAgentsText));

    if (checked) {
      nextAgentRefs.add(entityRef);
    } else {
      nextAgentRefs.delete(entityRef);
    }

    updateDraft({ npcAgentsText: [...nextAgentRefs].join('\n') });
  };

  return (
    <SceneShell onBackToProject={onBackToProject}>
      <div className={styles.content}>
        <header className={styles.header}>
          <h1 id="story-scene-preparation-title">{t('storySession.title')}</h1>
          <p>{t('storySession.description')}</p>
        </header>
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            handleSubmit();
          }}
        >
          {!storyEntityReferencesLoaded ? (
            <StatusChip
              dotLabel={
                characterEntitiesQuery.isError
                  ? t('storySession.entityReferences.error')
                  : t('storySession.validation.storyEntityReferencesUnavailable')
              }
              role="alert"
              tone="warning"
            >
              {characterEntitiesQuery.isError
                ? t('storySession.entityReferences.error')
                : t('storySession.validation.storyEntityReferencesUnavailable')}
            </StatusChip>
          ) : null}
          <div className={styles.grid}>
            <Field
              error={translateValidationError(t, errors.location)}
              label={t('storySession.fields.location')}
            >
              <TextInput
                aria-label={t('storySession.fields.location')}
                disabled={isPreparationFormBlocked}
                onChange={(event: ChangeEvent<HTMLInputElement>) =>
                  updateDraft({ location: event.target.value }, 'location')
                }
                value={draft.location}
              />
            </Field>
            <Field
              error={translateValidationError(t, errors.participantsText)}
              label={t('storySession.fields.participants')}
            >
              <textarea
                aria-label={t('storySession.fields.participants')}
                className={styles.textarea}
                disabled={isPreparationFormBlocked}
                onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
                  updateDraft({ participantsText: event.target.value }, 'participantsText')
                }
                value={draft.participantsText}
              />
            </Field>
            <Field
              error={translateValidationError(t, errors.npcAgentsText)}
              label={t('storySession.fields.npcAgents')}
            >
              <textarea
                aria-label={t('storySession.fields.npcAgents')}
                className={styles.textarea}
                disabled={isPreparationFormBlocked}
                onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
                  updateDraft({ npcAgentsText: event.target.value }, 'npcAgentsText')
                }
                value={draft.npcAgentsText}
              />
            </Field>
            <Field
              className={styles.fullWidth}
              error={translateValidationError(t, errors.openingSituation)}
              label={t('storySession.fields.openingSituation')}
            >
              <textarea
                aria-label={t('storySession.fields.openingSituation')}
                className={styles.textarea}
                disabled={isPreparationFormBlocked}
                onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
                  updateDraft({ openingSituation: event.target.value }, 'openingSituation')
                }
                value={draft.openingSituation}
              />
            </Field>
            <Field
              className={styles.fullWidth}
              label={t('storySession.fields.possibleDevelopments')}
            >
              <textarea
                aria-label={t('storySession.fields.possibleDevelopments')}
                className={styles.textarea}
                disabled={isPreparationFormBlocked}
                onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
                  updateDraft({ possibleDevelopmentsText: event.target.value })
                }
                value={draft.possibleDevelopmentsText}
              />
            </Field>
            <Field label={t('storySession.fields.softLengthTarget')}>
              <TextInput
                aria-label={t('storySession.fields.softLengthTarget')}
                disabled={isPreparationFormBlocked}
                min={0}
                onChange={(event: ChangeEvent<HTMLInputElement>) =>
                  updateDraft({ softLengthValue: event.target.value })
                }
                type="number"
                value={draft.softLengthValue}
              />
            </Field>
            <Field label={t('storySession.fields.softLengthNote')}>
              <TextInput
                aria-label={t('storySession.fields.softLengthNote')}
                disabled={isPreparationFormBlocked}
                onChange={(event: ChangeEvent<HTMLInputElement>) =>
                  updateDraft({ softLengthNote: event.target.value })
                }
                value={draft.softLengthNote}
              />
            </Field>
          </div>
          <CharacterAgentSelector
            agents={characterAgentsQuery.data ?? []}
            disabled={isPreparationFormBlocked}
            isError={characterAgentsQuery.isError}
            isPending={characterAgentsQuery.isPending}
            onToggle={handleCharacterAgentToggle}
            selectedAgentRefs={selectedAgentRefs}
          />
          <SceneGoalsEditor
            disabled={isPreparationFormBlocked}
            entities={presentEntities}
            goalsByEntityId={draft.sceneGoalsByEntityId}
            isGenerating={draftGoalsMutation.isPending}
            generateError={draftGoalsMutation.isError}
            onChange={handleSceneGoalsChange}
            onGenerate={handleGenerateGoals}
          />
          <FileReferenceSelector
            disabled={isPreparationFormBlocked}
            files={filesQuery.data ?? []}
            isError={filesQuery.isError}
            isPending={filesQuery.isPending}
            onToggle={handleFileToggle}
            selectedFileIds={fileIds}
          />
          <FormActions className={styles.actions}>
            <Button
              disabled={confirmMutation.isPending || isPreparationFormBlocked}
              type="submit"
              variant="primary"
            >
              {t('storySession.startAction')}
            </Button>
          </FormActions>
        </form>
      </div>
      {confirmOpen ? (
        <ConfirmationDialog
          errorMessage={confirmMutation.isError ? t('storySession.confirm.error') : null}
          isPending={confirmMutation.isPending}
          onCancel={() => setConfirmOpen(false)}
          onConfirm={() => {
            if (confirmSnapshot) {
              confirmMutation.mutate(confirmSnapshot);
            }
          }}
        />
      ) : null}
    </SceneShell>
  );
}

type SceneShellProps = {
  readonly children: ReactNode;
  readonly onBackToProject?: (() => Promise<void> | void) | undefined;
};

function SceneShell({ children, onBackToProject }: SceneShellProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <section className={styles.screen} aria-label={t('storySession.title')}>
      {onBackToProject ? (
        <div className={styles.topActions}>
          <Button className={styles.backButton} onClick={onBackToProject}>
            <ArrowLeft size={16} aria-hidden="true" />
            {t('routes.session.backToProject')}
          </Button>
        </div>
      ) : null}
      {children}
    </section>
  );
}

function ReadyPlaceholder(): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className={styles.readyPanel}>
      <h1 id="story-scene-preparation-title">{t('storySession.ready.title')}</h1>
      <p>{t('storySession.ready.description')}</p>
    </div>
  );
}

type FileReferenceSelectorProps = {
  readonly disabled: boolean;
  readonly files: readonly FileDto[];
  readonly isError: boolean;
  readonly isPending: boolean;
  readonly onToggle: (fileId: string, checked: boolean) => void;
  readonly selectedFileIds: ReadonlySet<string>;
};

type CharacterAgentSelectorProps = {
  readonly agents: readonly CharacterAgent[];
  readonly disabled: boolean;
  readonly isError: boolean;
  readonly isPending: boolean;
  readonly onToggle: (entityRef: string, checked: boolean) => void;
  readonly selectedAgentRefs: ReadonlySet<string>;
};

function CharacterAgentSelector({
  agents,
  disabled,
  isError,
  isPending,
  onToggle,
  selectedAgentRefs,
}: CharacterAgentSelectorProps): JSX.Element | null {
  if (!isPending && !isError && agents.length === 0) {
    return null;
  }

  return (
    <section className={styles.agentPanel} aria-labelledby="story-character-agents-title">
      <h2 id="story-character-agents-title">Агенты персонажей</h2>
      {isPending ? <p className={styles.statusText}>Загрузка агентов</p> : null}
      {isError ? (
        <StatusChip dotLabel="Не удалось загрузить агентов" role="alert" tone="warning">
          Не удалось загрузить агентов
        </StatusChip>
      ) : null}
      {agents.length > 0 ? (
        <div className={styles.agentList}>
          {agents.map((agent) => {
            const label = agent.displayName || agent.characterName;
            const formattedLabel = `${label} (${agent.refSlug})`;
            const canSelect = agent.enabled || agent.id === null;

            return (
              <label className={styles.agentOption} key={agent.entityId}>
                <input
                  aria-label={`Подключить агента ${formattedLabel}`}
                  checked={selectedAgentRefs.has(agent.refSlug)}
                  disabled={disabled || !canSelect}
                  onChange={(event) => onToggle(agent.refSlug, event.target.checked)}
                  type="checkbox"
                />
                <span className={styles.agentName}>{formattedLabel}</span>
                {agent.publicPersona ? (
                  <span className={styles.agentPersona}>{agent.publicPersona}</span>
                ) : null}
                {!agent.enabled ? (
                  <StatusChip dotLabel={canSelect ? 'Будет включен' : 'Отключен'} tone="info">
                    {canSelect ? 'Будет включен' : 'Отключен'}
                  </StatusChip>
                ) : null}
              </label>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}

type SceneGoalsEditorProps = {
  readonly disabled: boolean;
  readonly entities: readonly StoryScenePresentEntity[];
  readonly goalsByEntityId: Readonly<Record<string, string>>;
  readonly isGenerating: boolean;
  readonly generateError: boolean;
  readonly onChange: (entityId: string, value: string) => void;
  readonly onGenerate: () => void;
};

function SceneGoalsEditor({
  disabled,
  entities,
  goalsByEntityId,
  isGenerating,
  generateError,
  onChange,
  onGenerate,
}: SceneGoalsEditorProps): JSX.Element | null {
  const { t } = useTranslation();

  if (entities.length === 0) {
    return null;
  }

  return (
    <section className={styles.agentPanel} aria-labelledby="story-scene-goals-title">
      <h2 id="story-scene-goals-title">{t('storySession.sceneGoals.title')}</h2>
      <p className={styles.statusText}>{t('storySession.sceneGoals.description')}</p>
      <div>
        <Button
          disabled={disabled || isGenerating}
          onClick={onGenerate}
          type="button"
        >
          {isGenerating
            ? t('storySession.sceneGoals.generating')
            : t('storySession.sceneGoals.generate')}
        </Button>
      </div>
      {generateError ? (
        <StatusChip dotLabel={t('storySession.sceneGoals.generateError')} role="alert" tone="warning">
          {t('storySession.sceneGoals.generateError')}
        </StatusChip>
      ) : null}
      <div className={styles.goalList}>
        {entities.map((entity) => (
          <Field key={entity.entityId} label={entity.label}>
            <textarea
              aria-label={t('storySession.sceneGoals.fieldLabel', { name: entity.label })}
              className={styles.textarea}
              disabled={disabled}
              onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
                onChange(entity.entityId, event.target.value)
              }
              placeholder={t('storySession.sceneGoals.placeholder')}
              value={goalsByEntityId[entity.entityId] ?? ''}
            />
          </Field>
        ))}
      </div>
    </section>
  );
}

function FileReferenceSelector({
  disabled,
  files,
  isError,
  isPending,
  onToggle,
  selectedFileIds,
}: FileReferenceSelectorProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <section className={styles.filePanel} aria-labelledby="story-file-references-title">
      <h2 id="story-file-references-title">{t('storySession.fileReferences.title')}</h2>
      {isPending ? (
        <p className={styles.statusText}>{t('storySession.fileReferences.loading')}</p>
      ) : null}
      {isError ? (
        <StatusChip dotLabel={t('storySession.fileReferences.error')} role="alert" tone="warning">
          {t('storySession.fileReferences.error')}
        </StatusChip>
      ) : null}
      {!isPending && !isError && files.length === 0 ? (
        <p className={styles.statusText}>{t('storySession.fileReferences.empty')}</p>
      ) : null}
      {files.length > 0 ? (
        <div className={styles.fileList}>
          {files.map((file) => (
            <label className={styles.fileOption} key={file.id}>
              <input
                aria-label={t('storySession.fileReferences.fileLabel', {
                  name: file.originalName,
                })}
                checked={selectedFileIds.has(file.id)}
                disabled={disabled}
                onChange={(event) => onToggle(file.id, event.target.checked)}
                type="checkbox"
              />
              <span className={styles.fileName}>{file.originalName}</span>
            </label>
          ))}
        </div>
      ) : null}
    </section>
  );
}

type ConfirmationDialogProps = {
  readonly errorMessage: string | null;
  readonly isPending: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
};

function ConfirmationDialog({
  errorMessage,
  isPending,
  onCancel,
  onConfirm,
}: ConfirmationDialogProps): JSX.Element {
  const { t } = useTranslation();
  const titleId = 'story-scene-confirm-title';

  return (
    <ModalBackdrop>
      <ModalDialog labelledBy={titleId}>
        <ModalHeader
          closeLabel={t('storySession.confirm.close')}
          onClose={onCancel}
          title={t('storySession.confirm.title')}
          titleId={titleId}
        />
        <ModalBody>
          <p className={styles.modalText}>{t('storySession.confirm.description')}</p>
          {errorMessage ? (
            <StatusChip dotLabel={errorMessage} role="alert" tone="warning">
              {errorMessage}
            </StatusChip>
          ) : null}
        </ModalBody>
        <ModalFooter>
          <Button disabled={isPending} onClick={onCancel}>
            {t('common.cancel')}
          </Button>
          <Button disabled={isPending} onClick={onConfirm} variant="primary">
            {t('storySession.confirm.action')}
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}

function translateValidationError(
  t: ReturnType<typeof useTranslation>['t'],
  code: StoryScenePreparationValidationCode | undefined,
): string | undefined {
  return code ? t(validationTranslationKeys[code]) : undefined;
}

function maskStoryEntityReferenceDraft(
  draft: StoryScenePreparationDraft,
): StoryScenePreparationDraft {
  return {
    ...draft,
    npcAgentsText: '',
    participantsText: '',
    playerRoleEntityId: null,
  };
}

async function ensureSelectedCharacterAgentsEnabled(input: {
  readonly agents: readonly CharacterAgent[];
  readonly projectId: string;
  readonly selectedEntityIds: readonly string[];
}): Promise<void> {
  const selectedEntityIds = new Set(input.selectedEntityIds);
  const agentsToEnable = input.agents.filter(
    (agent) => selectedEntityIds.has(agent.entityId) && !agent.enabled && agent.id === null,
  );

  await Promise.all(
    agentsToEnable.map((agent) =>
      window.infinity.storyCharacterAgents.update({
        projectId: input.projectId,
        entityId: agent.entityId,
        config: {
          enabled: true,
          displayName: agent.displayName || agent.characterName,
          publicPersona: agent.publicPersona || agent.characterSummary,
          privateNotes: '',
          goals: agent.goals,
          boundaries: agent.boundaries,
        },
      }),
    ),
  );
}

function getSelectedCharacterAgentEntityIds(
  preparation: ConfirmPreparationSnapshot['preparation'],
): string[] {
  const selectedEntityIds = new Set<string>();

  for (const actor of preparation.actors ?? []) {
    if (actor.controller === 'ai-personal') {
      selectedEntityIds.add(actor.entityId);
    }
  }

  for (const agent of preparation.npcAgents ?? []) {
    if (agent.enabled) {
      selectedEntityIds.add(agent.entityId);
    }
  }

  return [...selectedEntityIds];
}

function isNonEditableStoryScene(session: Session | null): boolean {
  const settings = session?.settings;

  if (!isRecord(settings) || !isRecord(settings.story)) {
    return false;
  }

  return typeof settings.story.phase === 'string' && settings.story.phase !== 'draft';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
