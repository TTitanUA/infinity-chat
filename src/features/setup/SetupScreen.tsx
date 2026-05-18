import type { ChangeEvent, JSX } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Database, Languages, PlugZap, Rocket } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import { Button, SegmentedControl, StatusChip, TextInput } from '@shared/ui';
import styles from './SetupScreen.module.css';

type SetupScreenProps = {
  readonly onCompleted?: () => void;
};

type SetupStep = 'welcome' | 'locale' | 'data' | 'provider' | 'confirm';
type ProviderMode = NonNullable<IpcRequest<'setup:complete'>['providerMode']>;
type OpenAiCompatibleProviderInput = NonNullable<
  Extract<IpcRequest<'setup:complete'>, { providerMode: 'openai-compatible' }>['openAiCompatibleProvider']
>;
type ProviderLocation = 'local' | 'external';
type StepDirection = 'forward' | 'backward';
type ToastState = {
  readonly id: number;
  readonly message: string;
};

type LoadState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly setup: IpcResponse<'setup:getStatus'> }
  | { readonly status: 'error' };

const steps: readonly SetupStep[] = ['welcome', 'locale', 'data', 'provider', 'confirm'];

const stepIcons = {
  confirm: Check,
  data: Database,
  locale: Languages,
  provider: PlugZap,
  welcome: Rocket,
} satisfies Record<SetupStep, typeof Rocket>;

export function SetupScreen({ onCompleted }: SetupScreenProps): JSX.Element {
  const { t } = useTranslation();
  const [loadState, setLoadState] = useState<LoadState>({ status: 'loading' });
  const [currentStep, setCurrentStep] = useState<SetupStep>('welcome');
  const [stepDirection, setStepDirection] = useState<StepDirection>('forward');
  const [providerMode, setProviderMode] = useState<ProviderMode>('openai-compatible');
  const [providerName, setProviderName] = useState('Local OpenAI-compatible');
  const [providerBaseUrl, setProviderBaseUrl] = useState('http://127.0.0.1:1234/v1');
  const [providerApiKey, setProviderApiKey] = useState('');
  const [providerLocation, setProviderLocation] = useState<ProviderLocation>('local');
  const [externalNoticeAccepted, setExternalNoticeAccepted] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isProbingProvider, setIsProbingProvider] = useState(false);
  const isMountedRef = useRef(false);
  const isSubmittingRef = useRef(false);
  const toastIdRef = useRef(0);

  const currentStepIndex = steps.indexOf(currentStep);
  const canGoBack = currentStepIndex > 0 && !isSubmitting && !isProbingProvider;
  const setup = loadState.status === 'ready' ? loadState.setup : null;
  const normalizedProviderBaseUrl = normalizeProviderBaseUrl(providerBaseUrl);
  const chatCompletionsUrl =
    normalizedProviderBaseUrl.length > 0
      ? `${normalizedProviderBaseUrl}/chat/completions`
      : '/chat/completions';
  const isExternalProvider = providerLocation === 'external';
  const canAdvanceFromProvider =
    providerMode === 'skip' ||
    (providerName.trim().length > 0 &&
      normalizedProviderBaseUrl.length > 0 &&
      (!isExternalProvider || (providerApiKey.trim().length > 0 && externalNoticeAccepted)));

  const providerSegments = useMemo(
    () => [
      { id: 'openai-compatible', label: t('routes.setup.providerOpenAiCompatible') },
      { id: 'skip', label: t('routes.setup.providerSkip') },
    ],
    [t],
  );
  const providerLocationSegments = useMemo(
    () => [
      { id: 'local', label: t('routes.setup.providerLocationLocal') },
      { id: 'external', label: t('routes.setup.providerLocationExternal') },
    ],
    [t],
  );

  useEffect(() => {
    isMountedRef.current = true;

    async function loadSetupStatus(): Promise<void> {
      try {
        const status = await window.infinity.setup.getStatus();

        if (isMountedRef.current) {
          setLoadState({ status: 'ready', setup: status });
        }
      } catch {
        if (isMountedRef.current) {
          setLoadState({ status: 'error' });
        }
      }
    }

    void loadSetupStatus();

    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!toast) {
      return undefined;
    }

    const timerId = window.setTimeout(() => {
      setToast((currentToast) => (currentToast?.id === toast.id ? null : currentToast));
    }, 5000);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [toast]);

  function moveToStep(nextStepIndex: number): void {
    setSubmitError(null);
    setStepDirection(nextStepIndex > currentStepIndex ? 'forward' : 'backward');
    setCurrentStep(steps[nextStepIndex] ?? 'confirm');
  }

  async function goNext(): Promise<void> {
    if (currentStep === 'provider' && !canAdvanceFromProvider) {
      setSubmitError(t('providers.externalNotice'));
      return;
    }

    if (currentStep === 'provider' && providerMode === 'openai-compatible') {
      await probeProviderAndAdvance();
      return;
    }

    moveToStep(Math.min(currentStepIndex + 1, steps.length - 1));
  }

  function goBack(): void {
    moveToStep(Math.max(currentStepIndex - 1, 0));
  }

  function handleProviderSelect(value: string): void {
    if (value === 'skip' || value === 'openai-compatible') {
      setSubmitError(null);
      setProviderMode(value);
    }
  }

  function handleProviderLocationSelect(value: string): void {
    if (value === 'local' || value === 'external') {
      setSubmitError(null);
      setProviderLocation(value);

      if (value === 'local') {
        setExternalNoticeAccepted(false);
      }
    }
  }

  function handleBaseUrlChange(event: ChangeEvent<HTMLInputElement>): void {
    setProviderBaseUrl(normalizeProviderBaseUrl(event.target.value));
  }

  function showToast(message: string): void {
    toastIdRef.current += 1;
    setToast({
      id: toastIdRef.current,
      message,
    });
  }

  function buildOpenAiCompatibleProviderInput(): OpenAiCompatibleProviderInput {
    return {
      apiKey: providerApiKey.trim(),
      baseUrl: normalizedProviderBaseUrl,
      externalDataNoticeAccepted: isExternalProvider ? externalNoticeAccepted : false,
      name: providerName.trim(),
      providerLocation,
      timeoutMs: 30000,
    };
  }

  async function probeProviderAndAdvance(): Promise<void> {
    if (isProbingProvider) {
      return;
    }

    setSubmitError(null);
    setIsProbingProvider(true);

    try {
      await window.infinity.providers.probeOpenAiCompatible(buildOpenAiCompatibleProviderInput());

      if (isMountedRef.current) {
        moveToStep(Math.min(currentStepIndex + 1, steps.length - 1));
      }
    } catch (error) {
      if (isMountedRef.current) {
        showToast(toSubmitErrorMessage(error, t('routes.setup.providerProbeError')));
      }
    } finally {
      if (isMountedRef.current) {
        setIsProbingProvider(false);
      }
    }
  }

  async function handleComplete(): Promise<void> {
    if (isSubmittingRef.current) {
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);

    try {
      await window.infinity.setup.complete(
        providerMode === 'openai-compatible'
          ? {
              dataDirectoryConfirmed: true,
              locale: 'ru',
              providerMode,
              openAiCompatibleProvider: buildOpenAiCompatibleProviderInput(),
            }
          : {
              dataDirectoryConfirmed: true,
              locale: 'ru',
              providerMode,
            },
      );
      if (isMountedRef.current) {
        onCompleted?.();
      }
    } catch (error) {
      if (isMountedRef.current) {
        setSubmitError(toSubmitErrorMessage(error, t('routes.setup.completeError')));
      }
    } finally {
      isSubmittingRef.current = false;

      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  }

  return (
    <div className={styles.screen}>
      {toast ? (
        <div className={styles.toastHost} aria-live="assertive">
          <div
            className={styles.toast}
            data-toast-layout="wide"
            data-toast-placement="top-center"
            role="alert"
          >
            {toast.message}
          </div>
        </div>
      ) : null}
      <section className={styles.content} aria-labelledby="setup-title">
        <header className={styles.header}>
          <Rocket size={28} aria-hidden="true" />
          <h1 id="setup-title">{t('routes.setup.title')}</h1>
          <p>{t('routes.setup.description')}</p>
        </header>

        {loadState.status === 'loading' ? (
          <StatusChip dotLabel={t('routes.setup.loading')} tone="info">
            {t('routes.setup.loading')}
          </StatusChip>
        ) : null}

        {loadState.status === 'error' ? (
          <StatusChip dotLabel={t('routes.setup.loadError')} tone="warning">
            {t('routes.setup.loadError')}
          </StatusChip>
        ) : null}

        {loadState.status === 'ready' ? (
          <>
            <Stepper currentStep={currentStep} />
            <div className={styles.stepFrame}>
              <div
                className={`${styles.stepBody} ${
                  stepDirection === 'backward' ? styles.stepBackward : styles.stepForward
                }`}
                key={currentStep}
              >
                {renderStepContent()}
              </div>
            </div>
            {submitError ? (
              <StatusChip dotLabel={submitError} tone="warning">
                {submitError}
              </StatusChip>
            ) : null}
            <footer className={styles.actions}>
              {canGoBack ? <Button onClick={goBack}>{t('routes.setup.back')}</Button> : null}
              {currentStep === 'welcome' ? (
                <Button onClick={() => void goNext()} variant="primary">
                  {t('routes.setup.primaryAction')}
                </Button>
              ) : null}
              {currentStep === 'locale' || currentStep === 'provider' ? (
                <Button
                  disabled={
                    isProbingProvider || (currentStep === 'provider' && !canAdvanceFromProvider)
                  }
                  onClick={() => void goNext()}
                  variant="primary"
                >
                  {t('routes.setup.next')}
                </Button>
              ) : null}
              {currentStep === 'data' ? (
                <Button onClick={() => void goNext()} variant="primary">
                  {t('routes.setup.confirmDataDirectory')}
                </Button>
              ) : null}
              {currentStep === 'confirm' ? (
                <Button disabled={isSubmitting} onClick={() => void handleComplete()} variant="primary">
                  {t('routes.setup.finish')}
                </Button>
              ) : null}
            </footer>
          </>
        ) : null}
      </section>
    </div>
  );

  function renderStepContent(): JSX.Element {
    if (currentStep === 'welcome') {
      return (
        <>
          <h2>{t('routes.setup.welcomeTitle')}</h2>
          <p>{t('routes.setup.welcomeDescription')}</p>
        </>
      );
    }

    if (currentStep === 'locale') {
      return (
        <>
          <h2>{t('routes.setup.localeTitle')}</h2>
          <p>{t('routes.setup.localeDescription')}</p>
          <div className={styles.valueRow}>
            <Languages size={18} aria-hidden="true" />
            <strong>{t('routes.setup.localeValue')}</strong>
          </div>
        </>
      );
    }

    if (currentStep === 'data') {
      return (
        <>
          <h2>{t('routes.setup.dataTitle')}</h2>
          <p>{t('routes.setup.dataDescription')}</p>
          <code className={styles.pathValue}>{setup?.dataDirectory}</code>
          <span className={styles.note}>{t('routes.setup.customDataLater')}</span>
        </>
      );
    }

    if (currentStep === 'provider') {
      return (
        <>
          <h2>{t('routes.setup.providerTitle')}</h2>
          <p>{t('routes.setup.providerDescription')}</p>
          <SegmentedControl
            ariaLabel={t('routes.setup.providerTitle')}
            className={styles.providerTabs ?? ''}
            onSelect={handleProviderSelect}
            selectedId={providerMode}
            segments={providerSegments}
          />
          {providerMode === 'openai-compatible' ? (
            <div className={styles.providerForm}>
              <div className={styles.providerGrid} data-provider-grid="fields">
                <div className={styles.providerColumn}>
                  <div className={styles.field}>
                    <label htmlFor="setup-provider-name">
                      {t('routes.setup.providerFields.name')}
                    </label>
                    <TextInput
                      id="setup-provider-name"
                      onChange={(event: ChangeEvent<HTMLInputElement>) =>
                        setProviderName(event.target.value)
                      }
                      value={providerName}
                    />
                  </div>
                  <div className={styles.field}>
                    <label htmlFor="setup-provider-base-url">
                      {t('routes.setup.providerFields.baseUrl')}
                    </label>
                    <TextInput
                      aria-describedby="setup-provider-base-url-note"
                      id="setup-provider-base-url"
                      onChange={handleBaseUrlChange}
                      value={providerBaseUrl}
                    />
                    <span className={styles.fieldNotice} id="setup-provider-base-url-note">
                      {t('routes.setup.providerFields.baseUrlNote', { url: chatCompletionsUrl })}
                    </span>
                  </div>
                </div>
                <div className={styles.providerColumn}>
                  <div className={styles.field}>
                    <label htmlFor="setup-provider-api-key">
                      {t('routes.setup.providerFields.apiKey')}
                    </label>
                    <TextInput
                      aria-describedby="setup-provider-api-key-note"
                      id="setup-provider-api-key"
                      onChange={(event: ChangeEvent<HTMLInputElement>) =>
                        setProviderApiKey(event.target.value)
                      }
                      type="password"
                      value={providerApiKey}
                    />
                    <span className={styles.fieldNotice} id="setup-provider-api-key-note">
                      {t('routes.setup.providerFields.apiKeyNote')}
                    </span>
                  </div>
                  <div className={styles.locationPanel}>
                    <span className={styles.locationTitle}>
                      {t('routes.setup.providerLocationTitle')}
                    </span>
                    <SegmentedControl
                      ariaLabel={t('routes.setup.providerLocationTitle')}
                      className={styles.locationTabs ?? ''}
                      onSelect={handleProviderLocationSelect}
                      selectedId={providerLocation}
                      segments={providerLocationSegments}
                    />
                    <span className={styles.fieldNotice}>
                      {t('routes.setup.providerLocationDescription')}
                    </span>
                  </div>
                </div>
              </div>
              {isExternalProvider ? (
                <div
                  className={`${styles.noticeBlock} ${styles.fullWidthNotice}`}
                  data-provider-notice-layout="full-width"
                >
                  <p>{t('providers.externalNotice')}</p>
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
              <span className={styles.note}>{t('routes.setup.providerSyncNote')}</span>
            </div>
          ) : (
            <span className={styles.note}>{t('routes.setup.providerSkipNote')}</span>
          )}
        </>
      );
    }

    return (
      <>
        <h2>{t('routes.setup.confirmTitle')}</h2>
        <p>{t('routes.setup.confirmDescription')}</p>
        <div className={styles.summary} aria-label={t('routes.setup.confirmTitle')}>
          <span>{t('routes.setup.summaryLocale')}</span>
          <span>
            {providerMode === 'openai-compatible'
              ? t('routes.setup.summaryProviderOpenAiCompatible', { name: providerName.trim() })
              : t('routes.setup.summaryProviderSkip')}
          </span>
        </div>
      </>
    );
  }
}

function Stepper({ currentStep }: { readonly currentStep: SetupStep }): JSX.Element {
  const { t } = useTranslation();

  return (
    <ol className={styles.stepper} aria-label={t('routes.setup.title')}>
      {steps.map((step) => {
        const Icon = stepIcons[step];
        const isActive = step === currentStep;

        return (
          <li className={isActive ? styles.stepActive : undefined} key={step}>
            <Icon size={14} aria-hidden="true" />
            <span>{t(`routes.setup.steps.${step}`)}</span>
          </li>
        );
      })}
    </ol>
  );
}

function toSubmitErrorMessage(error: unknown, fallback: string): string {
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

function normalizeProviderBaseUrl(value: string): string {
  return value.trim().replace(/\/+$/, '');
}
