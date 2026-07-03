import type { ChangeEvent, JSX } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import {
  BookOpen,
  Bot,
  Check,
  Database,
  FileText,
  FolderPlus,
  Languages,
  MessageSquare,
  Paperclip,
  PlugZap,
  Settings2,
  ShieldAlert,
  Sparkles,
  Tags,
  Wand2,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { projectPath, projectSessionPath, projectStoryDraftPath, routePaths } from '@app/routing/routePaths';
import { useCopilotPanelController } from '@features/story/copilot/copilot-panel-controller';
import type { IpcResponse } from '@shared/ipc';
import { storyParameterPresets } from '@shared/story-settings';
import { Button, SegmentedControl, StatusChip, TextInput } from '@shared/ui';
import {
  buildSimpleStartPrompt,
  buildSimpleStartTitle,
  getEnabledProviders,
  parseTagsInput,
  validateProjectTitle,
  type ProviderListItem,
  type ProviderModelListItem,
} from './new-project-wizard-model';
import styles from './NewProjectScreen.module.css';

type WizardStep = 'type' | 'details' | 'provider' | 'model' | 'settings' | 'confirm';
type StepDirection = 'forward' | 'backward';
type ProviderLocation = 'local' | 'external';
type CreatableProjectType = 'chat' | 'interactive-story';
// Ф8: режим шага 'details' для story-типа — «Симпл» (от идеи, автопанель соавтора) или «Мануал»
// (текущая форма руками, без изменений).
type StoryStartMode = 'simple' | 'manual';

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

type DefaultSelectionLoadState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly selection: IpcResponse<'models:getDefaultSelection'> }
  | { readonly status: 'error' };

const wizardSteps: readonly WizardStep[] = [
  'type',
  'details',
  'provider',
  'model',
  'settings',
  'confirm',
];
const storyWizardSteps: readonly WizardStep[] = ['type', 'details'];

const stepIcons = {
  confirm: Check,
  details: FileText,
  model: MessageSquare,
  provider: PlugZap,
  settings: Settings2,
  type: MessageSquare,
} satisfies Record<WizardStep, LucideIcon>;

export function NewProjectScreen(): JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [currentStep, setCurrentStep] = useState<WizardStep>('type');
  const [stepDirection, setStepDirection] = useState<StepDirection>('forward');
  const [projectType, setProjectType] = useState<CreatableProjectType>('chat');
  const [title, setTitle] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [nsfw, setNsfw] = useState(false);
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [titleError, setTitleError] = useState<string | null>(null);
  // Ф8: симпл-старт («от идеи») — второй путь на шаге 'details' для story-типа, наравне с мануалом.
  const [storyStartMode, setStoryStartMode] = useState<StoryStartMode>('simple');
  const [idea, setIdea] = useState('');
  const [simpleTrustMode, setSimpleTrustMode] = useState(false);
  const [providerLoadState, setProviderLoadState] = useState<ProviderLoadState>({
    status: 'idle',
  });
  const [defaultSelectionLoadState, setDefaultSelectionLoadState] =
    useState<DefaultSelectionLoadState>({ status: 'idle' });
  const [modelsLoadState, setModelsLoadState] = useState<ModelsLoadState>({ status: 'idle' });
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null);
  const [chatModelId, setChatModelId] = useState<string | null>(null);
  const [externalNoticeAccepted, setExternalNoticeAccepted] = useState(false);
  const [providerStepError, setProviderStepError] = useState<string | null>(null);
  const [memoryEnabled, setMemoryEnabled] = useState(true);
  const [filesEnabled, setFilesEnabled] = useState(true);
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const isMountedRef = useRef(false);
  const isCreatingRef = useRef(false);
  const selectedProviderIdRef = useRef<string | null>(null);
  const userSelectedProviderRef = useRef(false);
  const modelRequestIdRef = useRef(0);
  const providersRef = useRef<readonly ProviderListItem[] | null>(null);
  const defaultSelectionRef = useRef<IpcResponse<'models:getDefaultSelection'> | null>(null);

  const isStoryProject = projectType === 'interactive-story';
  // Ф8: финальный шаг story-мастера — 'details' (см. storyWizardSteps ниже) — ветвится на две
  // независимые кнопки футера в зависимости от режима (симпл/мануал), см. рендер футера ниже.
  const isSimpleStoryStart = isStoryProject && storyStartMode === 'simple';
  const activeWizardSteps = isStoryProject ? storyWizardSteps : wizardSteps;
  const currentStepIndex = activeWizardSteps.indexOf(currentStep);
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
  const parsedTags = parseTagsInput(tagsInput);
  const requiresExternalNotice =
    selectedProvider !== null && getProviderLocation(selectedProvider) === 'external';
  const canAdvanceFromProvider = !requiresExternalNotice || externalNoticeAccepted;
  const nextDisabled =
    isCreating ||
    (currentStep === 'provider' && !canAdvanceFromProvider) ||
    (currentStep === 'model' &&
      selectedProviderId !== null &&
      modelsLoadState.status === 'loading');

  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const applyProviderSelection = useCallback((providerId: string | null): void => {
    setCreateError(null);
    setProviderStepError(null);
    setExternalNoticeAccepted(false);
    setSelectedProviderId(providerId);
    selectedProviderIdRef.current = providerId;
    setChatModelId(null);
    modelRequestIdRef.current += 1;

    if (providerId === null) {
      setModelsLoadState({ status: 'idle' });
      return;
    }

    const requestId = modelRequestIdRef.current;

    setModelsLoadState({ providerId, status: 'loading' });

    window.infinity.models
      .getProviderSelections({ providerId })
      .then((selection) => {
        const defaultChatModel =
          selection.selectedModels.find(
            (model) => model.id === selection.defaultChatModelId && model.modelType === 'chat',
          ) ?? null;

        if (
          isMountedRef.current &&
          selectedProviderIdRef.current === providerId &&
          modelRequestIdRef.current === requestId
        ) {
          setModelsLoadState({ models: selection.selectedModels, providerId, status: 'ready' });
          setChatModelId(defaultChatModel?.id ?? null);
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
  }, []);

  function applyDefaultProviderSelectionIfReady(
    providers: readonly ProviderListItem[] | null,
    defaultSelection: IpcResponse<'models:getDefaultSelection'> | null,
  ): void {
    if (
      userSelectedProviderRef.current ||
      selectedProviderIdRef.current !== null ||
      providers === null ||
      defaultSelection === null ||
      defaultSelection.providerId === null
    ) {
      return;
    }

    const defaultProvider = getEnabledProviders(providers).find(
      (provider) => provider.id === defaultSelection.providerId,
    );

    if (!defaultProvider) {
      return;
    }

    applyProviderSelection(defaultProvider.id);
  }

  function loadProvidersIfNeeded(): void {
    if (providerLoadState.status !== 'idle') {
      return;
    }

    setProviderLoadState({ status: 'loading' });

    window.infinity.providers
      .list()
      .then((loadedProviders) => {
        providersRef.current = loadedProviders;

        if (isMountedRef.current) {
          setProviderLoadState({ providers: loadedProviders, status: 'ready' });
          applyDefaultProviderSelectionIfReady(loadedProviders, defaultSelectionRef.current);
        }
      })
      .catch(() => {
        providersRef.current = null;

        if (isMountedRef.current) {
          setProviderLoadState({ status: 'error' });
        }
      });
  }

  function loadDefaultSelectionIfNeeded(): void {
    if (defaultSelectionLoadState.status !== 'idle') {
      return;
    }

    setDefaultSelectionLoadState({ status: 'loading' });

    window.infinity.models
      .getDefaultSelection()
      .then((selection) => {
        defaultSelectionRef.current = selection;

        if (isMountedRef.current) {
          setDefaultSelectionLoadState({ selection, status: 'ready' });
          applyDefaultProviderSelectionIfReady(providersRef.current, selection);
        }
      })
      .catch(() => {
        defaultSelectionRef.current = null;

        if (isMountedRef.current) {
          setDefaultSelectionLoadState({ status: 'error' });
        }
      });
  }

  function moveToStep(stepIndex: number): void {
    const targetStep = activeWizardSteps[stepIndex] ?? 'confirm';

    setCreateError(null);
    setProviderStepError(null);
    setStepDirection(stepIndex > currentStepIndex ? 'forward' : 'backward');

    if (targetStep === 'provider') {
      loadProvidersIfNeeded();
      loadDefaultSelectionIfNeeded();
    }

    if (targetStep === 'details' && isStoryProject) {
      loadDefaultSelectionIfNeeded();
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
    }

    if (currentStep === 'model') {
      if (!canUseSelectedProviderModels()) {
        setProviderStepError(t('routes.newProject.modelRequired'));
        return;
      }
    }

    moveToStep(Math.min(currentStepIndex + 1, activeWizardSteps.length - 1));
  }

  function handleProviderSelect(providerId: string | null): void {
    userSelectedProviderRef.current = true;
    applyProviderSelection(providerId);
  }

  async function handleCreate(): Promise<void> {
    if (projectType === 'interactive-story') {
      const validationError = validateProjectTitle(title);

      if (validationError === 'required') {
        setTitleError(t('routes.newProject.validation.titleRequired'));
        return;
      }

      setTitleError(null);
    } else if (!canUseSelectedProviderModels()) {
      setCurrentStep('model');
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
      if (projectType === 'interactive-story') {
        const result = await window.infinity.projects.createStory({
          language: 'ru',
          nsfw,
          tags: parsedTags,
          title: title.trim(),
        });
        const selectedPreset =
          storyParameterPresets.find((preset) => preset.id === selectedPresetId) ?? null;

        if (selectedPreset !== null) {
          try {
            await window.infinity.projects.updateStoryParameters({
              projectId: result.project.id,
              parameters: selectedPreset.parameters,
            });
          } catch {
            // Пресет — удобство, а не блокер: при ошибке всё равно открываем проект.
          }
        }

        await navigate({ to: projectPath(result.project.id) });
        return;
      }

      const result = await window.infinity.projects.createChat({
        chatModelId,
        embeddingModelId: null,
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

      await navigate({ to: projectSessionPath(result.project.id, result.defaultSession.id) });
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

  // Ф8: симпл-старт — отдельный от handleCreate поток (title необязателен, нет пресета/провайдера
  // на этом шаге). createStory({title, nsfw}) → опционально copilotTrustMode через
  // projects:updateStoryDraft (единственный подходящий канал ранней фазы драфтинга) → навигация на
  // экран черновика → открытие панели соавтора с автоотправкой ПОСЛЕ навигации (панель живёт в
  // AppShell и переживает переход, поэтому open можно звать сразу после await navigate).
  async function handleSimpleCreate(): Promise<void> {
    const trimmedIdea = idea.trim();

    if (trimmedIdea.length === 0 || isCreatingRef.current) {
      return;
    }

    isCreatingRef.current = true;
    setIsCreating(true);
    setCreateError(null);

    try {
      const resolvedTitle = title.trim().length > 0 ? title.trim() : buildSimpleStartTitle(trimmedIdea);
      const result = await window.infinity.projects.createStory({
        language: 'ru',
        nsfw,
        tags: [],
        title: resolvedTitle,
      });

      if (simpleTrustMode) {
        try {
          await window.infinity.projects.updateStoryDraft({
            projectId: result.project.id,
            draftMarkdown: '',
            copilotTrustMode: true,
          });
        } catch {
          // Доверенный режим — удобство симпл-старта, а не блокер: без него проект и черновик
          // всё равно создались, автор просто увидит обычные карточки предложений на подтверждение.
        }
      }

      await navigate({ to: projectStoryDraftPath(result.project.id) });
      useCopilotPanelController.getState().open({
        threadTitle: 'Черновик из идеи',
        prompt: buildSimpleStartPrompt(trimmedIdea),
        autoSend: true,
      });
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
      <section
        className={styles.content}
        data-layout="setup-like"
        data-testid="new-project-wizard"
        aria-labelledby="new-project-title"
      >
        <header className={styles.header}>
          <FolderPlus size={28} aria-hidden="true" />
          <h1 id="new-project-title">{t('routes.newProject.title')}</h1>
          <p>{t('routes.newProject.description')}</p>
        </header>

        <Stepper currentStep={currentStep} steps={activeWizardSteps} />

        <div className={styles.stepFrame}>
          <div
            className={`${styles.stepBody} ${
              stepDirection === 'backward' ? styles.stepBackward : styles.stepForward
            }`}
            key={currentStep}
          >
            {renderStep()}
          </div>
        </div>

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
          {currentStepIndex === activeWizardSteps.length - 1 ? (
            isSimpleStoryStart ? (
              <Button
                disabled={isCreating || idea.trim().length === 0}
                onClick={() => void handleSimpleCreate()}
                variant="primary"
              >
                <Wand2 aria-hidden="true" size={14} />
                {isCreating
                  ? t('routes.newProject.creating')
                  : t('routes.newProject.simple.expandButton')}
              </Button>
            ) : (
              <Button disabled={isCreating} onClick={() => void handleCreate()} variant="primary">
                {isCreating
                  ? t('routes.newProject.creating')
                  : isStoryProject
                    ? t('routes.newProject.createStory')
                    : t('routes.newProject.create')}
              </Button>
            )
          ) : (
            <Button disabled={nextDisabled} onClick={goNext} variant="primary">
              {t('routes.newProject.next')}
            </Button>
          )}
        </footer>
      </section>
    </div>
  );

  function renderStep(): JSX.Element {
    if (currentStep === 'type') {
      return (
        <>
          <StepIntro
            icon={MessageSquare}
            title={t('routes.newProject.typeTitle')}
            description={t('routes.newProject.typeDescription')}
          />
          <fieldset className={styles.fieldset}>
            <legend className={styles.srOnly}>{t('routes.newProject.typeTitle')}</legend>
            <div
              className={styles.choiceGrid}
              role="radiogroup"
              aria-label={t('routes.newProject.typeTitle')}
            >
              <label className={styles.choice}>
                <input
                  aria-label={t('routes.newProject.types.chat')}
                  type="radio"
                  name="project-type"
                  value="chat"
                  checked={projectType === 'chat'}
                  onChange={() => setProjectType('chat')}
                />
                <MessageSquare className={styles.choiceIcon} size={18} aria-hidden="true" />
                <span className={styles.choiceText}>
                  <strong>{t('routes.newProject.types.chat')}</strong>
                  <span>{t('routes.newProject.types.chatDescription')}</span>
                </span>
              </label>
              <label className={styles.choice}>
                <input
                  aria-label={t('routes.newProject.types.story')}
                  type="radio"
                  name="project-type"
                  value="interactive-story"
                  checked={projectType === 'interactive-story'}
                  onChange={() => setProjectType('interactive-story')}
                />
                <BookOpen className={styles.choiceIcon} size={18} aria-hidden="true" />
                <span className={styles.choiceText}>
                  <strong>{t('routes.newProject.types.story')}</strong>
                  <span>{t('routes.newProject.types.storyDescription')}</span>
                </span>
              </label>
              <label className={`${styles.choice} ${styles.choiceDisabled}`}>
                <input
                  aria-label={t('routes.newProject.types.roleplay')}
                  type="radio"
                  name="project-type"
                  value="roleplay"
                  disabled
                />
                <Bot className={styles.choiceIcon} size={18} aria-hidden="true" />
                <span className={styles.choiceText}>
                  <strong>{t('routes.newProject.types.roleplay')}</strong>
                  <span>{t('routes.newProject.types.roleplayDescription')}</span>
                </span>
              </label>
            </div>
          </fieldset>
        </>
      );
    }

    if (currentStep === 'details') {
      return (
        <>
          <StepIntro
            icon={FileText}
            title={t('routes.newProject.detailsTitle')}
            description={t('routes.newProject.detailsDescription')}
          />
          {isStoryProject ? (
            <div className={styles.modeSwitchRow}>
              <SegmentedControl
                ariaLabel={t('routes.newProject.simple.modeSwitchLabel')}
                onSelect={(id) => setStoryStartMode(id as StoryStartMode)}
                segments={[
                  { id: 'simple', label: t('routes.newProject.simple.modeSimple') },
                  { id: 'manual', label: t('routes.newProject.simple.modeManual') },
                ]}
                selectedId={storyStartMode}
              />
            </div>
          ) : null}
          {isSimpleStoryStart ? (
            <div className={styles.formGrid}>
              <div className={styles.field}>
                <label className={styles.fieldLabel} htmlFor="new-project-idea-input">
                  <Sparkles size={16} aria-hidden="true" />
                  <span>{t('routes.newProject.simple.ideaLabel')}</span>
                </label>
                <textarea
                  aria-label={t('routes.newProject.simple.ideaLabel')}
                  className={styles.textarea}
                  id="new-project-idea-input"
                  maxLength={2000}
                  onChange={(event: ChangeEvent<HTMLTextAreaElement>) => setIdea(event.target.value)}
                  placeholder={t('routes.newProject.simple.ideaPlaceholder')}
                  rows={5}
                  value={idea}
                />
                <span className={styles.fieldNotice}>{t('routes.newProject.simple.ideaNote')}</span>
              </div>
              <div className={styles.field}>
                <label className={styles.fieldLabel} htmlFor="new-project-title-input">
                  <FileText size={16} aria-hidden="true" />
                  <span>{t('routes.newProject.simple.titleOptionalLabel')}</span>
                </label>
                <TextInput
                  id="new-project-title-input"
                  onChange={(event: ChangeEvent<HTMLInputElement>) => setTitle(event.target.value)}
                  value={title}
                />
                <span className={styles.fieldNotice}>
                  {t('routes.newProject.simple.titleOptionalNote')}
                </span>
              </div>
              <label className={styles.checkRow}>
                <input
                  aria-label={t('routes.newProject.fields.nsfw')}
                  checked={nsfw}
                  onChange={(event: ChangeEvent<HTMLInputElement>) => setNsfw(event.target.checked)}
                  type="checkbox"
                />
                <ShieldAlert className={styles.checkIcon} size={18} aria-hidden="true" />
                <span className={styles.checkText}>
                  <strong>{t('routes.newProject.fields.nsfw')}</strong>
                  <span>{t('routes.newProject.fields.nsfwNote')}</span>
                </span>
              </label>
              <label className={styles.checkRow}>
                <input
                  aria-label={t('routes.newProject.simple.trustMode')}
                  checked={simpleTrustMode}
                  onChange={(event: ChangeEvent<HTMLInputElement>) =>
                    setSimpleTrustMode(event.target.checked)
                  }
                  type="checkbox"
                />
                <Bot className={styles.checkIcon} size={18} aria-hidden="true" />
                <span className={styles.checkText}>
                  <strong>{t('routes.newProject.simple.trustMode')}</strong>
                  <span>{t('routes.newProject.simple.trustModeNote')}</span>
                </span>
              </label>
            </div>
          ) : (
            <div className={styles.formGrid}>
              <div className={styles.field}>
                <label className={styles.fieldLabel} htmlFor="new-project-title-input">
                  <FileText size={16} aria-hidden="true" />
                  <span>{t('routes.newProject.fields.title')}</span>
                </label>
                <TextInput
                  aria-invalid={titleError ? true : undefined}
                  aria-describedby={titleError ? 'new-project-title-error' : undefined}
                  id="new-project-title-input"
                  onChange={(event: ChangeEvent<HTMLInputElement>) => {
                    setTitle(event.target.value);
                    setTitleError(null);
                  }}
                  value={title}
                />
                <span className={styles.fieldNotice}>{t('routes.newProject.fields.titleNote')}</span>
              </div>
              {titleError ? (
                <span className={styles.fieldError} id="new-project-title-error">
                  {titleError}
                </span>
              ) : null}
              <div className={styles.field}>
                <label className={styles.fieldLabel} htmlFor="new-project-tags-input">
                  <Tags size={16} aria-hidden="true" />
                  <span>{t('routes.newProject.fields.tags')}</span>
                </label>
                <TextInput
                  id="new-project-tags-input"
                  onChange={(event: ChangeEvent<HTMLInputElement>) =>
                    setTagsInput(event.target.value)
                  }
                  value={tagsInput}
                />
                <span className={styles.fieldNotice}>{t('routes.newProject.fields.tagsNote')}</span>
              </div>
              <div className={styles.valueRow}>
                <span className={styles.valueLabel}>
                  <Languages size={16} aria-hidden="true" />
                  <span>{t('routes.newProject.fields.language')}</span>
                </span>
                <strong>{t('routes.newProject.languageValue')}</strong>
                <span className={styles.fieldNotice}>
                  {t('routes.newProject.fields.languageNote')}
                </span>
              </div>
              <label className={styles.checkRow}>
                <input
                  aria-label={t('routes.newProject.fields.nsfw')}
                  checked={nsfw}
                  onChange={(event: ChangeEvent<HTMLInputElement>) => setNsfw(event.target.checked)}
                  type="checkbox"
                />
                <ShieldAlert className={styles.checkIcon} size={18} aria-hidden="true" />
                <span className={styles.checkText}>
                  <strong>{t('routes.newProject.fields.nsfw')}</strong>
                  <span>{t('routes.newProject.fields.nsfwNote')}</span>
                </span>
              </label>
              {isStoryProject ? (
                <>
                  <fieldset className={styles.fieldset}>
                    <legend className={styles.srOnly}>
                      {t('routes.newProject.storyPreset.title')}
                    </legend>
                    <span className={styles.fieldLabel}>
                      <Sparkles size={16} aria-hidden="true" />
                      <span>{t('routes.newProject.storyPreset.title')}</span>
                    </span>
                    <span className={styles.fieldNotice}>
                      {t('routes.newProject.storyPreset.description')}
                    </span>
                    <div
                      className={styles.choiceGrid}
                      role="radiogroup"
                      aria-label={t('routes.newProject.storyPreset.title')}
                    >
                      <label className={styles.choice}>
                        <input
                          aria-label={t('routes.newProject.storyPreset.none')}
                          checked={selectedPresetId === null}
                          name="story-preset"
                          onChange={() => setSelectedPresetId(null)}
                          type="radio"
                        />
                        <Sparkles className={styles.choiceIcon} size={18} aria-hidden="true" />
                        <span className={styles.choiceText}>
                          <strong>{t('routes.newProject.storyPreset.none')}</strong>
                          <span>{t('routes.newProject.storyPreset.noneDescription')}</span>
                        </span>
                      </label>
                      {storyParameterPresets.map((preset) => (
                        <label className={styles.choice} key={preset.id}>
                          <input
                            aria-label={preset.title}
                            checked={selectedPresetId === preset.id}
                            name="story-preset"
                            onChange={() => setSelectedPresetId(preset.id)}
                            type="radio"
                          />
                          <BookOpen className={styles.choiceIcon} size={18} aria-hidden="true" />
                          <span className={styles.choiceText}>
                            <strong>{preset.title}</strong>
                            <span>{preset.tagline}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <div className={styles.noticeBlock}>
                    <p className={styles.notice}>{t('routes.newProject.storyModelsNotice')}</p>
                  </div>
                  {defaultSelectionLoadState.status === 'ready' &&
                  defaultSelectionLoadState.selection.providerId === null ? (
                    <StatusChip
                      dotLabel={t('routes.newProject.storyModelsMissingDefaults')}
                      tone="warning"
                    >
                      {t('routes.newProject.storyModelsMissingDefaults')}
                    </StatusChip>
                  ) : null}
                </>
              ) : null}
            </div>
          )}
        </>
      );
    }

    if (currentStep === 'provider') {
      return (
        <>
          <StepIntro
            icon={PlugZap}
            title={t('routes.newProject.providerTitle')}
            description={t('routes.newProject.providerDescription')}
          />
          <div className={styles.providerStep}>
            <fieldset className={styles.fieldset}>
              <legend className={styles.srOnly}>{t('routes.newProject.providerTitle')}</legend>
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
                    aria-label={t('routes.newProject.providerSkip')}
                    checked={selectedProviderId === null}
                    name="provider"
                    onChange={() => handleProviderSelect(null)}
                    type="radio"
                  />
                  <PlugZap className={styles.choiceIcon} size={18} aria-hidden="true" />
                  <span className={styles.choiceText}>
                    <strong>{t('routes.newProject.providerSkip')}</strong>
                    <span>{t('routes.newProject.providerSkipDescription')}</span>
                  </span>
                </label>
                {providerLoadState.status === 'ready'
                  ? providers.map((provider) => {
                      const location = getProviderLocation(provider);

                      return (
                        <label
                          className={`${styles.choice} ${provider.enabled ? '' : styles.choiceDisabled}`}
                          key={provider.id}
                        >
                          <input
                            aria-label={provider.name}
                            checked={selectedProviderId === provider.id}
                            disabled={!provider.enabled}
                            name="provider"
                            onChange={() => handleProviderSelect(provider.id)}
                            type="radio"
                          />
                          <Database className={styles.choiceIcon} size={18} aria-hidden="true" />
                          <span className={styles.choiceText}>
                            <strong>{provider.name}</strong>
                            <span className={styles.providerMeta}>
                              <span>{provider.baseUrl}</span>
                              <span
                                className={`${styles.locationBadge} ${
                                  location === 'external'
                                    ? styles.locationExternal
                                    : styles.locationLocal
                                }`}
                              >
                                {location === 'external'
                                  ? t('routes.newProject.providerLocationExternal')
                                  : t('routes.newProject.providerLocationLocal')}
                              </span>
                            </span>
                          </span>
                        </label>
                      );
                    })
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

            {providerStepError ? (
              <StatusChip dotLabel={providerStepError} tone="warning">
                {providerStepError}
              </StatusChip>
            ) : null}
          </div>
        </>
      );
    }

    if (currentStep === 'model') {
      return (
        <>
          <StepIntro
            icon={MessageSquare}
            title={t('routes.newProject.modelTitle')}
            description={t('routes.newProject.modelDescription')}
          />
          <div className={styles.providerStep}>
            {selectedProviderId === null ? (
              <div className={styles.noticeBlock}>
                <p className={styles.notice}>{t('routes.newProject.modelNoProvider')}</p>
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
            {modelsLoadState.status === 'ready' && selectedProviderId !== null ? (
              <div className={styles.formGrid}>
                {chatModels.length > 0 ? (
                  <div className={styles.field}>
                    <label className={styles.fieldLabel} htmlFor="new-project-chat-model">
                      <MessageSquare size={16} aria-hidden="true" />
                      <span>{t('routes.newProject.fields.chatModel')}</span>
                    </label>
                    <select
                      className={styles.select}
                      id="new-project-chat-model"
                      onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                        setChatModelId(event.target.value || null)
                      }
                      value={chatModelId ?? ''}
                    >
                      <option value="" disabled></option>
                      {chatModels.map((model) => (
                        <option key={model.id} value={model.id}>
                          {model.name}
                        </option>
                      ))}
                    </select>
                    <span className={styles.fieldNotice}>
                      {t('routes.newProject.fields.chatModelNote')}
                    </span>
                  </div>
                ) : (
                  <div className={styles.noticeBlock}>
                    <p className={styles.notice}>{t('routes.newProject.modelNoChatModels')}</p>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </>
      );
    }

    if (currentStep === 'settings') {
      return (
        <>
          <StepIntro
            icon={Settings2}
            title={t('routes.newProject.settingsTitle')}
            description={t('routes.newProject.settingsDescription')}
          />
          <div className={styles.formGrid}>
            <label className={styles.checkRow}>
              <input
                aria-label={t('routes.newProject.settings.memory')}
                checked={memoryEnabled}
                onChange={(event: ChangeEvent<HTMLInputElement>) =>
                  setMemoryEnabled(event.target.checked)
                }
                type="checkbox"
              />
              <Database className={styles.checkIcon} size={18} aria-hidden="true" />
              <span className={styles.checkText}>
                <strong>{t('routes.newProject.settings.memory')}</strong>
                <span>{t('routes.newProject.settings.memoryDescription')}</span>
              </span>
            </label>
            <label className={styles.checkRow}>
              <input
                aria-label={t('routes.newProject.settings.files')}
                checked={filesEnabled}
                onChange={(event: ChangeEvent<HTMLInputElement>) =>
                  setFilesEnabled(event.target.checked)
                }
                type="checkbox"
              />
              <Paperclip className={styles.checkIcon} size={18} aria-hidden="true" />
              <span className={styles.checkText}>
                <strong>{t('routes.newProject.settings.files')}</strong>
                <span>{t('routes.newProject.settings.filesDescription')}</span>
              </span>
            </label>
          </div>
        </>
      );
    }

    return (
      <>
        <StepIntro
          icon={Check}
          title={t('routes.newProject.confirmTitle')}
          description={t('routes.newProject.confirmDescription')}
        />
        <div className={styles.summary} aria-label={t('routes.newProject.confirmTitle')}>
          <span>
            <BookOpen size={16} aria-hidden="true" />
            <span>
              {t('routes.newProject.summary.type')}:{' '}
              {projectType === 'interactive-story'
                ? t('routes.newProject.types.story')
                : t('routes.newProject.types.chat')}
            </span>
          </span>
          <span>
            <FileText size={16} aria-hidden="true" />
            <span>
              {t('routes.newProject.summary.title')}: {title.trim()}
            </span>
          </span>
          <span>
            <Tags size={16} aria-hidden="true" />
            <span>
              {t('routes.newProject.summary.tags')}:{' '}
              {parsedTags.length > 0 ? parsedTags.join(', ') : t('routes.newProject.noTags')}
            </span>
          </span>
          <span>
            <PlugZap size={16} aria-hidden="true" />
            <span>
              {t('routes.newProject.summary.provider')}:{' '}
              {selectedProvider?.name ?? t('routes.newProject.providerSkip')}
            </span>
          </span>
          {!isStoryProject ? (
            <span>
              <Settings2 size={16} aria-hidden="true" />
              <span>
                {t('routes.newProject.summary.settings')}:{' '}
                {[
                  memoryEnabled ? t('routes.newProject.settings.memory') : null,
                  filesEnabled ? t('routes.newProject.settings.files') : null,
                ]
                  .filter(Boolean)
                  .join(', ')}
              </span>
            </span>
          ) : null}
        </div>
      </>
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

function Stepper({
  currentStep,
  steps,
}: {
  readonly currentStep: WizardStep;
  readonly steps: readonly WizardStep[];
}): JSX.Element {
  const { t } = useTranslation();

  return (
    <ol className={styles.stepper} aria-label={t('routes.newProject.title')}>
      {steps.map((step) => {
        const Icon = stepIcons[step];
        const isActive = step === currentStep;

        return (
          <li className={isActive ? styles.stepActive : undefined} key={step}>
            <Icon size={14} aria-hidden="true" />
            <span>{t(`routes.newProject.steps.${step}`)}</span>
          </li>
        );
      })}
    </ol>
  );
}

function StepIntro({
  description,
  icon: Icon,
  title,
}: {
  readonly description: string;
  readonly icon: LucideIcon;
  readonly title: string;
}): JSX.Element {
  return (
    <div className={styles.stepIntro}>
      <Icon size={20} aria-hidden="true" />
      <div>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
    </div>
  );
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

function getProviderLocation(provider: ProviderListItem): ProviderLocation {
  if (isRecord(provider.settings) && provider.settings.providerLocation === 'external') {
    return 'external';
  }

  return 'local';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
