import type { JSX } from 'react';
import type { JsonValue } from '@shared/ipc';
import {
  Button,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
} from '@shared/ui';
import type { RelationExtractionCandidate } from './story-relation-ai-tools';
import type { ExtractedRelationPerspective } from './story-project-hub-relation-profile-parser';
import type { CharacterExtractionCandidate } from './story-project-hub-layer-parsers';
import {
  getStoryHubExtractionDialogCopy,
  type StoryHubExtractionDialogScope,
} from './story-project-hub-extraction-dialog-model';
import styles from './story-project-hub-extraction-dialogs.module.css';

export type CharacterExtractionProfile = {
  readonly attributes: Record<string, JsonValue>;
  readonly candidateId: string;
  readonly label: string;
  readonly profileProse: string;
  readonly summary: string;
};

export type RelationExtractionProfile = {
  readonly attributes: Record<string, JsonValue>;
  readonly candidateId: string;
  readonly label: string;
  readonly profileProse: string;
  readonly relationType: string;
  readonly sourceEntityId: string;
  readonly sourcePerspective: ExtractedRelationPerspective | null;
  readonly strength: number;
  readonly summary: string;
  readonly targetEntityId: string;
  readonly targetPerspective: ExtractedRelationPerspective | null;
  readonly visibility: 'assistant-visible' | 'user-visible' | 'private';
};

export type CharacterExtractionPipelineState =
  | {
      readonly stage: 'error';
      readonly message: string;
    }
  | {
      readonly stage: 'expanding';
      readonly candidates: readonly CharacterExtractionCandidate[];
      readonly currentLabel: string;
      readonly done: number;
      readonly selectedIds: readonly string[];
      readonly total: number;
    }
  | {
      readonly stage: 'finding';
      readonly message: string;
    }
  | {
      readonly stage: 'review';
      readonly profiles: readonly CharacterExtractionProfile[];
      readonly selectedIds: readonly string[];
    }
  | {
      readonly stage: 'selecting';
      readonly candidates: readonly CharacterExtractionCandidate[];
      readonly selectedIds: readonly string[];
    };

export type RelationExtractionPipelineState =
  | {
      readonly stage: 'error';
      readonly message: string;
    }
  | {
      readonly stage: 'expanding';
      readonly candidates: readonly RelationExtractionCandidate[];
      readonly currentLabel: string;
      readonly done: number;
      readonly selectedIds: readonly string[];
      readonly total: number;
    }
  | {
      readonly stage: 'finding';
      readonly message: string;
    }
  | {
      readonly stage: 'review';
      readonly profiles: readonly RelationExtractionProfile[];
      readonly selectedIds: readonly string[];
    }
  | {
      readonly stage: 'selecting';
      readonly candidates: readonly RelationExtractionCandidate[];
      readonly selectedIds: readonly string[];
    };

type ExtractionPipelineState = CharacterExtractionPipelineState | RelationExtractionPipelineState;

type ExtractionDialogBinding<TState> = {
  readonly isBusy: boolean;
  readonly onCandidateSelectionChange: (candidateId: string, selected: boolean) => void;
  readonly onClose: () => void;
  readonly onContinue: () => void;
  readonly onCreateSelected: () => void;
  readonly onProfileSelectionChange: (candidateId: string, selected: boolean) => void;
  readonly state: TState | null;
};

type GenericExtractionDialogBinding<TState extends ExtractionPipelineState> =
  ExtractionDialogBinding<TState> & {
    readonly scope: StoryHubExtractionDialogScope;
  };

export function StoryProjectHubExtractionDialogs({
  canon,
  character,
  group,
  location,
  relation,
  storyline,
}: {
  readonly canon: ExtractionDialogBinding<CharacterExtractionPipelineState>;
  readonly character: ExtractionDialogBinding<CharacterExtractionPipelineState>;
  readonly group: ExtractionDialogBinding<CharacterExtractionPipelineState>;
  readonly location: ExtractionDialogBinding<CharacterExtractionPipelineState>;
  readonly relation: ExtractionDialogBinding<RelationExtractionPipelineState>;
  readonly storyline: ExtractionDialogBinding<CharacterExtractionPipelineState>;
}): JSX.Element {
  return (
    <>
      {character.state ? (
        <CharacterExtractionDialog {...character} state={character.state} />
      ) : null}
      <GenericExtractionDialog {...location} scope="locations" />
      <GenericExtractionDialog {...group} scope="groups" />
      <GenericExtractionDialog {...canon} scope="canon" />
      <GenericExtractionDialog {...storyline} scope="storylines" />
      <GenericExtractionDialog {...relation} scope="relations" />
    </>
  );
}

export function CharacterExtractionDialog({
  isBusy,
  onCandidateSelectionChange,
  onClose,
  onContinue,
  onCreateSelected,
  onProfileSelectionChange,
  state,
}: {
  readonly isBusy: boolean;
  readonly onCandidateSelectionChange: (candidateId: string, selected: boolean) => void;
  readonly onClose: () => void;
  readonly onContinue: () => void;
  readonly onCreateSelected: () => void;
  readonly onProfileSelectionChange: (candidateId: string, selected: boolean) => void;
  readonly state: CharacterExtractionPipelineState;
}): JSX.Element {
  const copy = getStoryHubExtractionDialogCopy('characters');

  return (
    <ExtractionDialog
      entityNoun={copy.entityNoun}
      entityProfileNoun={copy.entityProfileNoun}
      isBusy={isBusy}
      onCandidateSelectionChange={onCandidateSelectionChange}
      onClose={onClose}
      onContinue={onContinue}
      onCreateSelected={onCreateSelected}
      onProfileSelectionChange={onProfileSelectionChange}
      state={state}
      title={copy.title}
      titleId={copy.titleId}
    />
  );
}

function GenericExtractionDialog<TState extends ExtractionPipelineState>({
  isBusy,
  onCandidateSelectionChange,
  onClose,
  onContinue,
  onCreateSelected,
  onProfileSelectionChange,
  scope,
  state,
}: GenericExtractionDialogBinding<TState>): JSX.Element | null {
  if (state === null) {
    return null;
  }

  const copy = getStoryHubExtractionDialogCopy(scope);

  return (
    <ExtractionDialog
      entityNoun={copy.entityNoun}
      entityProfileNoun={copy.entityProfileNoun}
      isBusy={isBusy}
      onCandidateSelectionChange={onCandidateSelectionChange}
      onClose={onClose}
      onContinue={onContinue}
      onCreateSelected={onCreateSelected}
      onProfileSelectionChange={onProfileSelectionChange}
      state={state}
      title={copy.title}
      titleId={copy.titleId}
    />
  );
}

export function ExtractionDialog({
  entityNoun,
  entityProfileNoun,
  isBusy,
  onCandidateSelectionChange,
  onClose,
  onContinue,
  onCreateSelected,
  onProfileSelectionChange,
  state,
  title,
  titleId,
}: {
  readonly entityNoun: string;
  readonly entityProfileNoun: string;
  readonly isBusy: boolean;
  readonly onCandidateSelectionChange: (candidateId: string, selected: boolean) => void;
  readonly onClose: () => void;
  readonly onContinue: () => void;
  readonly onCreateSelected: () => void;
  readonly onProfileSelectionChange: (candidateId: string, selected: boolean) => void;
  readonly state: ExtractionPipelineState;
  readonly title: string;
  readonly titleId: string;
}): JSX.Element {
  const closeDisabled = state.stage === 'finding' || state.stage === 'expanding';

  return (
    <ModalBackdrop>
      <ModalDialog className={styles.extractionDialog} labelledBy={titleId}>
        <ModalHeader
          closeLabel="Закрыть"
          onClose={closeDisabled ? () => undefined : onClose}
          title={title}
          titleId={titleId}
        />
        <ModalBody className={styles.extractionBody}>{renderExtractionBody()}</ModalBody>
        <ModalFooter>
          <Button disabled={closeDisabled || isBusy} onClick={onClose} variant="ghost">
            Закрыть
          </Button>
          {state.stage === 'selecting' ? (
            <Button
              disabled={state.selectedIds.length === 0 || isBusy}
              onClick={onContinue}
              variant="primary"
            >
              Продолжить с выбранными
            </Button>
          ) : null}
          {state.stage === 'review' ? (
            <Button
              disabled={state.selectedIds.length === 0 || isBusy}
              onClick={onCreateSelected}
              variant="primary"
            >
              Добавить выбранных
            </Button>
          ) : null}
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );

  function renderExtractionBody(): JSX.Element {
    switch (state.stage) {
      case 'finding':
        return (
          <div className={styles.extractionProgress} role="status">
            <h3>Поиск кандидатов</h3>
            <p>{state.message}</p>
          </div>
        );
      case 'selecting':
        return (
          <>
            <div className={styles.extractionProgress}>
              <h3>Выбор кандидатов</h3>
              <p>Оставьте только те, кому нужен отдельный профиль {entityProfileNoun}.</p>
            </div>
            <div className={styles.extractionList}>
              {state.candidates.map((candidate) => (
                <label className={styles.extractionChoice} key={candidate.id}>
                  <input
                    aria-label={`Добавить ${candidate.label}`}
                    checked={state.selectedIds.includes(candidate.id)}
                    onChange={(event) =>
                      onCandidateSelectionChange(candidate.id, event.currentTarget.checked)
                    }
                    type="checkbox"
                  />
                  <span>
                    <strong>{candidate.label}</strong>
                    <small>{candidate.evidence}</small>
                  </span>
                </label>
              ))}
            </div>
          </>
        );
      case 'expanding':
        return (
          <div className={styles.extractionProgress} role="status">
            <h3>Профилирование</h3>
            <p>
              {state.currentLabel}: {state.done + 1} из {state.total}
            </p>
          </div>
        );
      case 'review':
        return (
          <>
            <div className={styles.extractionProgress}>
              <h3>Проверка перед добавлением</h3>
              <p>
                Финальный список выбранных {entityNoun} после творческого профиля и строгой
                нормализации.
              </p>
            </div>
            <div className={styles.extractionList}>
              {state.profiles.map((profile) => (
                <label className={styles.extractionChoice} key={profile.candidateId}>
                  <input
                    aria-label={`Добавить карточку ${profile.label}`}
                    checked={state.selectedIds.includes(profile.candidateId)}
                    onChange={(event) =>
                      onProfileSelectionChange(profile.candidateId, event.currentTarget.checked)
                    }
                    type="checkbox"
                  />
                  <span>
                    <strong>{profile.label}</strong>
                    <small>{profile.summary}</small>
                  </span>
                </label>
              ))}
            </div>
          </>
        );
      case 'error':
        return (
          <div className={styles.extractionProgress} role="alert">
            <h3>Не удалось завершить пайплайн</h3>
            <p>{state.message}</p>
          </div>
        );
    }
  }
}
