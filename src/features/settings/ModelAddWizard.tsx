import type { FormEvent, JSX, KeyboardEvent } from 'react';
import { useId, useMemo, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button, IconButton, ModalSurface, TextInput } from '@shared/ui';
import {
  DEFAULT_MODEL_TOKEN_LIMIT,
  createAddProviderModelInput,
  createModelDraftFromInput,
  filterModelCandidates,
  getTokenLimitHelp,
  getTokenLimitLabel,
  isModelCandidateVisibleForType,
  type ModelSettingsTab,
  type ProviderModelCandidate,
} from './model-settings-model';
import styles from './SettingsScreen.module.css';

type ModelAddWizardProps = {
  readonly candidates: readonly ProviderModelCandidate[];
  readonly modelType: ModelSettingsTab;
  readonly onClose: () => void;
  readonly onSubmit: (input: {
    readonly providerId: string;
    readonly providerModelId: string;
    readonly displayName: string;
    readonly modelType: ModelSettingsTab;
    readonly tokenLimit: number;
  }) => void;
  readonly pending: boolean;
  readonly providerId: string;
};

export function ModelAddWizard({
  candidates,
  modelType,
  onClose,
  onSubmit,
  pending,
  providerId,
}: ModelAddWizardProps): JSX.Element {
  const { t } = useTranslation();
  const suggestionsListboxId = useId();
  const [step, setStep] = useState<1 | 2>(1);
  const [candidateValue, setCandidateValue] = useState('');
  const [providerModelId, setProviderModelId] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [tokenLimit, setTokenLimit] = useState(String(DEFAULT_MODEL_TOKEN_LIMIT));
  const [error, setError] = useState<string | null>(null);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1);
  const compatibleCandidates = useMemo(
    () => candidates.filter((candidate) => isModelCandidateVisibleForType(candidate, modelType)),
    [candidates, modelType],
  );
  const hasCandidateQuery = candidateValue.trim().length > 0;
  const suggestions = useMemo(
    () => (hasCandidateQuery ? filterModelCandidates(compatibleCandidates, candidateValue).slice(0, 6) : []),
    [compatibleCandidates, candidateValue, hasCandidateQuery],
  );
  const activeSuggestion =
    activeSuggestionIndex >= 0 && activeSuggestionIndex < suggestions.length
      ? suggestions[activeSuggestionIndex]
      : undefined;

  function getSuggestionOptionId(candidate: ProviderModelCandidate): string {
    return `${suggestionsListboxId}-option-${candidate.id}`;
  }

  function selectSuggestion(candidate: ProviderModelCandidate): void {
    setCandidateValue(candidate.providerModelId);
    setActiveSuggestionIndex(-1);
    setError(null);
  }

  function continueToDetails(): void {
    const draft = createModelDraftFromInput(compatibleCandidates, candidateValue);

    if (!draft) {
      setError(t('routes.settings.modelWizardModelRequired'));
      return;
    }

    setError(null);
    setProviderModelId(draft.providerModelId);
    setDisplayName(draft.displayName);
    setStep(2);
  }

  function handleCandidateKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveSuggestionIndex((currentIndex) =>
        suggestions.length === 0 ? -1 : (currentIndex + 1) % suggestions.length,
      );
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveSuggestionIndex((currentIndex) =>
        suggestions.length === 0
          ? -1
          : (currentIndex - 1 + suggestions.length) % suggestions.length,
      );
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();

      if (activeSuggestion) {
        selectSuggestion(activeSuggestion);
        return;
      }

      continueToDetails();
    }
  }

  function handleWizardKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (event.key !== 'Escape') {
      return;
    }

    event.preventDefault();
    onClose();
  }

  function submitForm(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();

    const input = createAddProviderModelInput({
      displayName,
      modelType,
      providerId,
      providerModelId,
      tokenLimit: Number(tokenLimit),
    });

    if (!input) {
      setError(t('routes.settings.modelWizardInvalidDetails'));
      return;
    }

    setError(null);
    onSubmit(input);
  }

  return (
    <div className={styles.modelWizardBackdrop}>
      <ModalSurface
        aria-modal="true"
        className={styles.modelWizardSurface}
        labelledBy="model-add-wizard-title"
        onKeyDown={handleWizardKeyDown}
        role="dialog"
      >
        <header className={styles.modelWizardHeader}>
          <div>
            <h2 id="model-add-wizard-title">{t('routes.settings.modelAdd')}</h2>
            <span>{t('routes.settings.modelWizardStep', { step })}</span>
          </div>
          <IconButton label={t('common.cancel')} onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </IconButton>
        </header>

        {step === 1 ? (
          <div className={styles.modelWizardBody}>
            <label className={styles.modelSearchField}>
              <Search size={16} aria-hidden="true" />
              <TextInput
                aria-label={t('routes.settings.modelWizardProviderModelId')}
                aria-activedescendant={activeSuggestion ? getSuggestionOptionId(activeSuggestion) : undefined}
                aria-autocomplete="list"
                aria-controls={hasCandidateQuery ? suggestionsListboxId : undefined}
                aria-expanded={suggestions.length > 0}
                autoFocus
                onChange={(event) => {
                  setCandidateValue(event.currentTarget.value);
                  setActiveSuggestionIndex(-1);
                  setError(null);
                }}
                onKeyDown={handleCandidateKeyDown}
                role="combobox"
                value={candidateValue}
              />
            </label>
            <div className={styles.modelSuggestionsPanel}>
              {hasCandidateQuery ? (
                <ul className={styles.modelSuggestions} id={suggestionsListboxId} role="listbox">
                  {suggestions.map((candidate) => (
                    <li
                      aria-selected={activeSuggestion?.id === candidate.id}
                      id={getSuggestionOptionId(candidate)}
                      key={candidate.id}
                      onClick={() => {
                        selectSuggestion(candidate);
                      }}
                      role="option"
                      title={candidate.providerModelId}
                    >
                      <span className={styles.modelSuggestionKey}>
                        {candidate.providerModelId}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.modelSuggestionsEmpty}>
                  {t('routes.settings.modelWizardSearchDescription')}
                </p>
              )}
            </div>
          </div>
        ) : (
          <form
            className={`${styles.modelWizardBody} ${styles.modelWizardForm}`}
            onSubmit={submitForm}
          >
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{t('routes.settings.modelWizardDisplayName')}</span>
              <TextInput
                aria-label={t('routes.settings.modelWizardDisplayName')}
                onChange={(event) => {
                  setDisplayName(event.currentTarget.value);
                  setError(null);
                }}
                value={displayName}
              />
              <span className={styles.fieldHelp}>{t('routes.settings.modelWizardDisplayNameHelp')}</span>
            </label>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{getTokenLimitLabel(modelType)}</span>
              <TextInput
                aria-label={getTokenLimitLabel(modelType)}
                inputMode="numeric"
                onChange={(event) => {
                  setTokenLimit(event.currentTarget.value);
                  setError(null);
                }}
                type="number"
                value={tokenLimit}
              />
              <span className={styles.fieldHelp}>{getTokenLimitHelp(modelType)}</span>
            </label>
            <div className={styles.modelWizardActions}>
              <Button onClick={() => setStep(1)}>{t('common.back')}</Button>
              <Button disabled={pending} type="submit" variant="primary">
                <Check size={15} aria-hidden="true" />
                {t('routes.settings.modelAddSubmit')}
              </Button>
            </div>
          </form>
        )}

        {error ? <strong className={styles.fieldError}>{error}</strong> : null}
        {step === 1 ? (
          <div className={styles.modelWizardActions}>
            <Button onClick={onClose}>{t('common.cancel')}</Button>
            <Button disabled={pending} onClick={continueToDetails} variant="primary">
              {t('common.next')}
            </Button>
          </div>
        ) : null}
      </ModalSurface>
    </div>
  );
}
