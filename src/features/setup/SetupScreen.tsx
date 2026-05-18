import type { JSX } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Database, Languages, PlugZap, Rocket } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import { Button, SegmentedControl, StatusChip } from '@shared/ui';
import styles from './SetupScreen.module.css';

type SetupScreenProps = {
  readonly onCompleted?: () => void;
};

type SetupStep = 'welcome' | 'locale' | 'data' | 'provider' | 'confirm';
type ProviderMode = NonNullable<IpcRequest<'setup:complete'>['providerMode']>;
type StepDirection = 'forward' | 'backward';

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
  const [providerMode, setProviderMode] = useState<ProviderMode>('skip');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isMountedRef = useRef(false);
  const isSubmittingRef = useRef(false);

  const currentStepIndex = steps.indexOf(currentStep);
  const canGoBack = currentStepIndex > 0 && !isSubmitting;
  const setup = loadState.status === 'ready' ? loadState.setup : null;

  const providerSegments = useMemo(
    () => [
      { id: 'skip', label: t('routes.setup.providerSkip') },
      { id: 'mock', label: t('routes.setup.providerMock') },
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

  function moveToStep(nextStepIndex: number): void {
    setSubmitError(null);
    setStepDirection(nextStepIndex > currentStepIndex ? 'forward' : 'backward');
    setCurrentStep(steps[nextStepIndex] ?? 'confirm');
  }

  function goNext(): void {
    moveToStep(Math.min(currentStepIndex + 1, steps.length - 1));
  }

  function goBack(): void {
    moveToStep(Math.max(currentStepIndex - 1, 0));
  }

  function handleProviderSelect(value: string): void {
    if (value === 'skip' || value === 'mock') {
      setSubmitError(null);
      setProviderMode(value);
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
      await window.infinity.setup.complete({
        dataDirectoryConfirmed: true,
        locale: 'ru',
        providerMode,
      });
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
                <Button onClick={goNext} variant="primary">
                  {t('routes.setup.primaryAction')}
                </Button>
              ) : null}
              {currentStep === 'locale' || currentStep === 'provider' ? (
                <Button onClick={goNext} variant="primary">
                  {t('routes.setup.next')}
                </Button>
              ) : null}
              {currentStep === 'data' ? (
                <Button onClick={goNext} variant="primary">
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
            {providerMode === 'mock'
              ? t('routes.setup.summaryProviderMock')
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
