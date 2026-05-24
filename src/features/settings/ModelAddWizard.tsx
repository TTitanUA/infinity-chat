import type { FormEvent, JSX, KeyboardEvent } from 'react';
import { useId, useMemo, useState } from 'react';
import { Check, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Field,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  SegmentedControl,
  TextInput,
} from '@shared/ui';
import {
  DEFAULT_MODEL_TOKEN_LIMIT,
  createAddProviderModelInput,
  createModelDraftFromInput,
  filterModelCandidates,
  getTokenLimitHelp,
  getTokenLimitLabel,
  isModelCandidateVisibleForType,
  type AddProviderModelInput,
  type ModelSettingsTab,
  type ProviderModelCandidate,
  type TokenizerProfileDraft,
} from './model-settings-model';
import styles from './SettingsScreen.module.css';

type ModelAddWizardProps = {
  readonly candidates: readonly ProviderModelCandidate[];
  readonly modelType: ModelSettingsTab;
  readonly onClose: () => void;
  readonly onSubmit: (input: AddProviderModelInput) => void;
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
  const [rerankerEndpoint, setRerankerEndpoint] = useState('');
  const [rerankerApiKey, setRerankerApiKey] = useState('');
  const [rerankerModel, setRerankerModel] = useState('');
  const [tokenizerProfileDraft, setTokenizerProfileDraft] = useState<TokenizerProfileDraft>({
    mode: 'estimated',
    tokenizerId: '',
  });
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
    if (modelType === 'reranker') {
      setRerankerModel(draft.providerModelId);
    }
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
      ...(modelType === 'chat' ? { tokenizerProfile: tokenizerProfileDraft } : {}),
      ...(modelType === 'reranker'
        ? {
            rerankerSettings: {
              endpoint: rerankerEndpoint,
              apiKey: rerankerApiKey,
              model: rerankerModel,
            },
          }
        : {}),
    });

    if (!input) {
      setError(t('routes.settings.modelWizardInvalidDetails'));
      return;
    }

    setError(null);
    onSubmit(input);
  }

  return (
    <ModalBackdrop>
      <ModalDialog
        className={styles.modelWizardDialog}
        labelledBy="model-add-wizard-title"
        onKeyDown={handleWizardKeyDown}
      >
        <ModalHeader
          closeLabel={t('common.cancel')}
          onClose={onClose}
          title={t('routes.settings.modelAdd')}
          titleId="model-add-wizard-title"
        />

        {step === 1 ? (
          <ModalBody className={styles.modelWizardBody}>
            <span className={styles.modelWizardStep}>
              {t('routes.settings.modelWizardStep', { step })}
            </span>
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
            {error ? <strong className={styles.fieldError}>{error}</strong> : null}
          </ModalBody>
        ) : (
          <form
            className={styles.modelWizardForm}
            onSubmit={submitForm}
          >
            <ModalBody className={styles.modelWizardBody}>
              <span className={styles.modelWizardStep}>
                {t('routes.settings.modelWizardStep', { step })}
              </span>
              <Field
                help={t('routes.settings.modelWizardDisplayNameHelp')}
                label={t('routes.settings.modelWizardDisplayName')}
              >
                <TextInput
                  aria-label={t('routes.settings.modelWizardDisplayName')}
                  onChange={(event) => {
                    setDisplayName(event.currentTarget.value);
                    setError(null);
                  }}
                  value={displayName}
                />
              </Field>
              <Field
                help={getTokenLimitHelp(modelType)}
                label={getTokenLimitLabel(modelType)}
              >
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
              </Field>
              {modelType === 'chat' ? (
                <>
                  <div className={styles.fieldFull}>
                    <span className={styles.fieldLabel}>
                      {t('routes.settings.modelWizardTokenizerMode')}
                    </span>
                    <SegmentedControl
                      ariaLabel={t('routes.settings.modelWizardTokenizerMode')}
                      onSelect={(id) => {
                        setTokenizerProfileDraft((current) => ({
                          ...current,
                          mode: id === 'hf' ? 'hf' : 'estimated',
                        }));
                        setError(null);
                      }}
                      selectedId={tokenizerProfileDraft.mode}
                      segments={[
                        {
                          id: 'estimated',
                          label: t('routes.settings.modelWizardTokenizerEstimated'),
                        },
                        {
                          id: 'hf',
                          label: t('routes.settings.modelWizardTokenizerHf'),
                        },
                      ]}
                    />
                  </div>
                  {tokenizerProfileDraft.mode === 'hf' ? (
                    <Field label={t('routes.settings.modelWizardTokenizerId')}>
                      <TextInput
                        aria-label={t('routes.settings.modelWizardTokenizerId')}
                        onChange={(event) => {
                          const tokenizerId = event.currentTarget.value;
                          setTokenizerProfileDraft((current) => ({
                            ...current,
                            tokenizerId,
                          }));
                          setError(null);
                        }}
                        value={tokenizerProfileDraft.tokenizerId}
                      />
                    </Field>
                  ) : null}
                </>
              ) : null}
              {modelType === 'reranker' ? (
                <>
                  <Field
                    help={t('routes.settings.modelWizardRerankerEndpointHelp')}
                    label={t('routes.settings.modelWizardRerankerEndpoint')}
                  >
                    <TextInput
                      aria-label={t('routes.settings.modelWizardRerankerEndpoint')}
                      onChange={(event) => {
                        setRerankerEndpoint(event.currentTarget.value);
                        setError(null);
                      }}
                      value={rerankerEndpoint}
                    />
                  </Field>
                  <Field
                    help={t('routes.settings.modelWizardRerankerApiKeyHelp')}
                    label={t('routes.settings.modelWizardRerankerApiKey')}
                  >
                    <TextInput
                      aria-label={t('routes.settings.modelWizardRerankerApiKey')}
                      onChange={(event) => {
                        setRerankerApiKey(event.currentTarget.value);
                        setError(null);
                      }}
                      type="password"
                      value={rerankerApiKey}
                    />
                  </Field>
                  <Field
                    help={t('routes.settings.modelWizardRerankerModelHelp')}
                    label={t('routes.settings.modelWizardRerankerModel')}
                  >
                    <TextInput
                      aria-label={t('routes.settings.modelWizardRerankerModel')}
                      onChange={(event) => {
                        setRerankerModel(event.currentTarget.value);
                        setError(null);
                      }}
                      value={rerankerModel}
                    />
                  </Field>
                </>
              ) : null}
              {error ? <strong className={styles.fieldError}>{error}</strong> : null}
            </ModalBody>
            <ModalFooter className={styles.modelWizardFooter}>
              <Button onClick={() => setStep(1)}>{t('common.back')}</Button>
              <Button disabled={pending} type="submit" variant="primary">
                <Check size={15} aria-hidden="true" />
                {t('routes.settings.modelAddSubmit')}
              </Button>
            </ModalFooter>
          </form>
        )}

        {step === 1 ? (
          <ModalFooter className={styles.modelWizardFooter}>
            <Button onClick={onClose}>{t('common.cancel')}</Button>
            <Button disabled={pending} onClick={continueToDetails} variant="primary">
              {t('common.next')}
            </Button>
          </ModalFooter>
        ) : null}
      </ModalDialog>
    </ModalBackdrop>
  );
}
