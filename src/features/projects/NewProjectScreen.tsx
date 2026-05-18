import type { ChangeEvent, JSX } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { projectSessionPath, routePaths } from '@app/routing/routePaths';
import type { IpcResponse } from '@shared/ipc';
import { Button, ModalSurface, StatusChip, TextInput } from '@shared/ui';
import {
  findDefaultModels,
  getEnabledProviders,
  parseTagsInput,
  validateProjectTitle,
  type ProviderListItem,
  type ProviderModelListItem,
} from './new-project-wizard-model';
import styles from './NewProjectScreen.module.css';

type WizardStep = 'type' | 'details' | 'provider' | 'settings' | 'confirm';

type ProviderLoadState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly providers: readonly ProviderListItem[] }
  | { readonly status: 'error' };

type ModelsLoadState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading'; readonly providerId: string }
  | {
      readonly status: 'ready';
      readonly providerId: string;
      readonly models: readonly ProviderModelListItem[];
    }
  | { readonly status: 'error'; readonly providerId: string };

const wizardSteps: readonly WizardStep[] = ['type', 'details', 'provider', 'settings', 'confirm'];

export function NewProjectScreen(): JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [currentStep, setCurrentStep] = useState<WizardStep>('type');
  const [title, setTitle] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [nsfw, setNsfw] = useState(false);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [providerLoadState, setProviderLoadState] = useState<ProviderLoadState>({
    status: 'idle',
  });
  const [modelsLoadState, setModelsLoadState] = useState<ModelsLoadState>({ status: 'idle' });
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null);
  const [chatModelId, setChatModelId] = useState<string | null>(null);
  const [embeddingModelId, setEmbeddingModelId] = useState<string | null>(null);
  const [externalNoticeAccepted, setExternalNoticeAccepted] = useState(false);
  const [providerStepError, setProviderStepError] = useState<string | null>(null);
  const [memoryEnabled, setMemoryEnabled] = useState(true);
  const [filesEnabled, setFilesEnabled] = useState(true);
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const isMountedRef = useRef(false);
  const isCreatingRef = useRef(false);
  const selectedProviderIdRef = useRef<string | null>(null);
  const modelRequestIdRef = useRef(0);

  const currentStepIndex = wizardSteps.indexOf(currentStep);
  const canGoBack = currentStepIndex > 0 && !isCreating;
  const providers =
    providerLoadState.status === 'ready' ? providerLoadState.providers : ([] as ProviderListItem[]);
  const enabledProviders = getEnabledProviders(providers);
  const selectedProvider =
    selectedProviderId === null
      ? null
      : (enabledProviders.find((provider) => provider.id === selectedProviderId) ?? null);
  const models =
    modelsLoadState.status === 'ready' && modelsLoadState.providerId === selectedProviderId
      ? modelsLoadState.models
      : ([] as ProviderModelListItem[]);
  const chatModels = models.filter((model) => model.modelType === 'chat');
  const embeddingModels = models.filter(
    (model) => model.modelType === 'embedding' || model.supportsEmbeddings,
  );
  const parsedTags = parseTagsInput(tagsInput);
  const requiresExternalNotice = selectedProvider?.kind === 'openai-compatible';
  const canAdvanceFromProvider = !requiresExternalNotice || externalNoticeAccepted;
  const nextDisabled = isCreating || (currentStep === 'provider' && !canAdvanceFromProvider);

  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
    };
  }, []);

  function loadProvidersIfNeeded(): void {
    if (providerLoadState.status !== 'idle') {
      return;
    }

    setProviderLoadState({ status: 'loading' });

    window.infinity.providers
      .list()
      .then((loadedProviders) => {
        if (isMountedRef.current) {
          setProviderLoadState({ providers: loadedProviders, status: 'ready' });
        }
      })
      .catch(() => {
        if (isMountedRef.current) {
          setProviderLoadState({ status: 'error' });
        }
      });
  }

  function moveToStep(stepIndex: number): void {
    const targetStep = wizardSteps[stepIndex] ?? 'confirm';

    setCreateError(null);
    setProviderStepError(null);

    if (targetStep === 'provider') {
      loadProvidersIfNeeded();
    }

    setCurrentStep(targetStep);
  }

  function goBack(): void {
    moveToStep(Math.max(currentStepIndex - 1, 0));
  }

  function goNext(): void {
    if (currentStep === 'details') {
      const validationError = validateProjectTitle(title);

      if (validationError === 'required') {
        setTitleError(t('routes.newProject.validation.titleRequired'));
        return;
      }

      setTitleError(null);
    }

    if (currentStep === 'provider') {
      if (!canAdvanceFromProvider) {
        setProviderStepError(t('providers.externalNotice'));
        return;
      }

      if (!canUseSelectedProviderModels()) {
        setProviderStepError(t('routes.newProject.modelRequired'));
        return;
      }
    }

    moveToStep(Math.min(currentStepIndex + 1, wizardSteps.length - 1));
  }

  function handleProviderSelect(providerId: string | null): void {
    setCreateError(null);
    setProviderStepError(null);
    setExternalNoticeAccepted(false);
    setSelectedProviderId(providerId);
    selectedProviderIdRef.current = providerId;
    setChatModelId(null);
    setEmbeddingModelId(null);
    modelRequestIdRef.current += 1;

    if (providerId === null) {
      setModelsLoadState({ status: 'idle' });
      return;
    }

    const requestId = modelRequestIdRef.current;

    setModelsLoadState({ providerId, status: 'loading' });

    window.infinity.providers
      .listModels({ providerId })
      .then((loadedModels) => {
        const defaults = findDefaultModels(loadedModels);

        if (
          isMountedRef.current &&
          selectedProviderIdRef.current === providerId &&
          modelRequestIdRef.current === requestId
        ) {
          setModelsLoadState({ models: loadedModels, providerId, status: 'ready' });
          setChatModelId(defaults.chatModelId);
          setEmbeddingModelId(defaults.embeddingModelId);
        }
      })
      .catch(() => {
        if (
          isMountedRef.current &&
          selectedProviderIdRef.current === providerId &&
          modelRequestIdRef.current === requestId
        ) {
          setModelsLoadState({ providerId, status: 'error' });
        }
      });
  }

  async function handleCreate(): Promise<void> {
    if (!canUseSelectedProviderModels()) {
      setCurrentStep('provider');
      setProviderStepError(t('routes.newProject.modelRequired'));
      return;
    }

    if (isCreatingRef.current) {
      return;
    }

    isCreatingRef.current = true;
    setIsCreating(true);
    setCreateError(null);

    try {
      const result: IpcResponse<'projects:createChat'> = await window.infinity.projects.createChat({
        chatModelId,
        embeddingModelId,
        language: 'ru',
        nsfw,
        providerId: selectedProviderId,
        settings: {
          filesEnabled,
          memoryEnabled,
        },
        tags: parsedTags,
        title: title.trim(),
      });

      const destination = projectSessionPath(result.project.id, result.defaultSession.id);
      await navigate({ to: destination });
    } catch (error) {
      if (isMountedRef.current) {
        setCreateError(toErrorMessage(error, t('routes.newProject.createError')));
      }
    } finally {
      isCreatingRef.current = false;

      if (isMountedRef.current) {
        setIsCreating(false);
      }
    }
  }

  return (
    <div className={styles.screen}>
      <ModalSurface className={styles.surface} labelledBy="new-project-title">
        <header className={styles.header}>
          <h1 id="new-project-title">{t('routes.newProject.title')}</h1>
          <p>{t('routes.newProject.description')}</p>
        </header>

        <ol className={styles.stepper} aria-label={t('routes.newProject.title')}>
          {wizardSteps.map((step) => (
            <li className={step === currentStep ? styles.stepActive : undefined} key={step}>
              {t(`routes.newProject.steps.${step}`)}
            </li>
          ))}
        </ol>

        <div className={styles.stepBody}>{renderStep()}</div>

        {createError ? (
          <StatusChip dotLabel={createError} tone="warning">
            {createError}
          </StatusChip>
        ) : null}

        <footer className={styles.actions}>
          {canGoBack ? <Button onClick={goBack}>{t('routes.newProject.back')}</Button> : null}
          <Link className={styles.cancelLink} to={routePaths.projects}>
            {t('common.cancel')}
          </Link>
          {currentStep === 'confirm' ? (
            <Button disabled={isCreating} onClick={() => void handleCreate()} variant="primary">
              {isCreating ? t('routes.newProject.creating') : t('routes.newProject.create')}
            </Button>
          ) : (
            <Button disabled={nextDisabled} onClick={goNext} variant="primary">
              {t('routes.newProject.next')}
            </Button>
          )}
        </footer>
      </ModalSurface>
    </div>
  );

  function renderStep(): JSX.Element {
    if (currentStep === 'type') {
      return (
        <fieldset className={styles.fieldset}>
          <legend>{t('routes.newProject.typeTitle')}</legend>
          <div
            className={styles.choiceGrid}
            role="radiogroup"
            aria-label={t('routes.newProject.typeTitle')}
          >
            <label className={styles.choice}>
              <input type="radio" name="project-type" value="chat" checked readOnly />
              <span>{t('routes.newProject.types.chat')}</span>
            </label>
            <label className={`${styles.choice} ${styles.choiceDisabled}`}>
              <input type="radio" name="project-type" value="story" disabled />
              <span>{t('routes.newProject.types.story')}</span>
            </label>
            <label className={`${styles.choice} ${styles.choiceDisabled}`}>
              <input type="radio" name="project-type" value="roleplay" disabled />
              <span>{t('routes.newProject.types.roleplay')}</span>
            </label>
          </div>
        </fieldset>
      );
    }

    if (currentStep === 'details') {
      return (
        <div className={styles.formGrid}>
          <label className={styles.field}>
            <span>{t('routes.newProject.fields.title')}</span>
            <TextInput
              aria-invalid={titleError ? true : undefined}
              aria-describedby={titleError ? 'new-project-title-error' : undefined}
              onChange={(event: ChangeEvent<HTMLInputElement>) => {
                setTitle(event.target.value);
                setTitleError(null);
              }}
              value={title}
            />
          </label>
          {titleError ? (
            <span className={styles.fieldError} id="new-project-title-error">
              {titleError}
            </span>
          ) : null}
          <label className={styles.field}>
            <span>{t('routes.newProject.fields.tags')}</span>
            <TextInput
              onChange={(event: ChangeEvent<HTMLInputElement>) => setTagsInput(event.target.value)}
              value={tagsInput}
            />
          </label>
          <div className={styles.valueRow}>
            <span>{t('routes.newProject.fields.language')}</span>
            <strong>{t('routes.newProject.languageValue')}</strong>
          </div>
          <label className={styles.checkRow}>
            <input
              checked={nsfw}
              onChange={(event: ChangeEvent<HTMLInputElement>) => setNsfw(event.target.checked)}
              type="checkbox"
            />
            <span>{t('routes.newProject.fields.nsfw')}</span>
          </label>
        </div>
      );
    }

    if (currentStep === 'provider') {
      return (
        <div className={styles.providerStep}>
          <fieldset className={styles.fieldset}>
            <legend>{t('routes.newProject.providerTitle')}</legend>
            {providerLoadState.status === 'loading' ? (
              <StatusChip dotLabel={t('routes.newProject.providerLoading')} tone="info">
                {t('routes.newProject.providerLoading')}
              </StatusChip>
            ) : null}
            {providerLoadState.status === 'error' ? (
              <StatusChip dotLabel={t('routes.newProject.providerLoadError')} tone="warning">
                {t('routes.newProject.providerLoadError')}
              </StatusChip>
            ) : null}
            <div
              className={styles.choiceGrid}
              role="radiogroup"
              aria-label={t('routes.newProject.providerTitle')}
            >
              <label className={styles.choice}>
                <input
                  checked={selectedProviderId === null}
                  name="provider"
                  onChange={() => handleProviderSelect(null)}
                  type="radio"
                />
                <span>{t('routes.newProject.providerSkip')}</span>
              </label>
              {providerLoadState.status === 'ready'
                ? providers.map((provider) => (
                    <label
                      className={`${styles.choice} ${provider.enabled ? '' : styles.choiceDisabled}`}
                      key={provider.id}
                    >
                      <input
                        checked={selectedProviderId === provider.id}
                        disabled={!provider.enabled}
                        name="provider"
                        onChange={() => handleProviderSelect(provider.id)}
                        type="radio"
                      />
                      <span>{provider.name}</span>
                    </label>
                  ))
                : null}
            </div>
          </fieldset>

          {requiresExternalNotice ? (
            <div className={styles.noticeBlock}>
              <p className={styles.notice}>{t('providers.externalNotice')}</p>
              <label className={styles.noticeCheck}>
                <input
                  checked={externalNoticeAccepted}
                  onChange={(event: ChangeEvent<HTMLInputElement>) =>
                    setExternalNoticeAccepted(event.target.checked)
                  }
                  type="checkbox"
                />
                <span>{t('providers.externalNoticeAccept')}</span>
              </label>
            </div>
          ) : null}

          {modelsLoadState.status === 'loading' ? (
            <StatusChip dotLabel={t('routes.newProject.modelsLoading')} tone="info">
              {t('routes.newProject.modelsLoading')}
            </StatusChip>
          ) : null}
          {modelsLoadState.status === 'error' ? (
            <StatusChip dotLabel={t('routes.newProject.modelsLoadError')} tone="warning">
              {t('routes.newProject.modelsLoadError')}
            </StatusChip>
          ) : null}
          {providerStepError ? (
            <StatusChip dotLabel={providerStepError} tone="warning">
              {providerStepError}
            </StatusChip>
          ) : null}
          {modelsLoadState.status === 'ready' && models.length > 0 ? (
            <div className={styles.formGrid}>
              {chatModels.length > 0 ? (
                <label className={styles.field}>
                  <span>{t('routes.newProject.fields.chatModel')}</span>
                  <select
                    className={styles.select}
                    onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                      setChatModelId(event.target.value || null)
                    }
                    value={chatModelId ?? ''}
                  >
                    {chatModels.map((model) => (
                      <option key={model.id} value={model.id}>
                        {model.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {embeddingModels.length > 0 ? (
                <label className={styles.field}>
                  <span>{t('routes.newProject.fields.embeddingModel')}</span>
                  <select
                    className={styles.select}
                    onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                      setEmbeddingModelId(event.target.value || null)
                    }
                    value={embeddingModelId ?? ''}
                  >
                    {embeddingModels.map((model) => (
                      <option key={model.id} value={model.id}>
                        {model.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>
          ) : null}
        </div>
      );
    }

    if (currentStep === 'settings') {
      return (
        <div className={styles.formGrid}>
          <label className={styles.checkRow}>
            <input
              checked={memoryEnabled}
              onChange={(event: ChangeEvent<HTMLInputElement>) =>
                setMemoryEnabled(event.target.checked)
              }
              type="checkbox"
            />
            <span>{t('routes.newProject.settings.memory')}</span>
          </label>
          <label className={styles.checkRow}>
            <input
              checked={filesEnabled}
              onChange={(event: ChangeEvent<HTMLInputElement>) =>
                setFilesEnabled(event.target.checked)
              }
              type="checkbox"
            />
            <span>{t('routes.newProject.settings.files')}</span>
          </label>
        </div>
      );
    }

    return (
      <div className={styles.summary} aria-label={t('routes.newProject.confirmTitle')}>
        <h2>{t('routes.newProject.confirmTitle')}</h2>
        <span>
          {t('routes.newProject.summary.title')}: {title.trim()}
        </span>
        <span>
          {t('routes.newProject.summary.tags')}:{' '}
          {parsedTags.length > 0 ? parsedTags.join(', ') : t('routes.newProject.noTags')}
        </span>
        <span>
          {t('routes.newProject.summary.provider')}:{' '}
          {selectedProvider?.name ?? t('routes.newProject.providerSkip')}
        </span>
        <span>
          {t('routes.newProject.summary.settings')}:{' '}
          {[
            memoryEnabled ? t('routes.newProject.settings.memory') : null,
            filesEnabled ? t('routes.newProject.settings.files') : null,
          ]
            .filter(Boolean)
            .join(', ')}
        </span>
      </div>
    );
  }

  function canUseSelectedProviderModels(): boolean {
    if (selectedProviderId === null) {
      return true;
    }

    return (
      modelsLoadState.status === 'ready' &&
      modelsLoadState.providerId === selectedProviderId &&
      chatModelId !== null &&
      chatModels.some((model) => model.id === chatModelId)
    );
  }
}

function toErrorMessage(error: unknown, fallback: string): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    'userFacing' in error &&
    typeof error.userFacing === 'object' &&
    error.userFacing !== null &&
    'message' in error.userFacing &&
    typeof error.userFacing.message === 'string'
  ) {
    return error.userFacing.message;
  }

  return fallback;
}
