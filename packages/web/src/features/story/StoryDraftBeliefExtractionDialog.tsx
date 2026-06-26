import { useEffect, useRef, useState, type JSX } from 'react';
import { Check, Sparkles, X } from 'lucide-react';
import type { IpcResponse } from '@shared/ipc';
import {
  Button,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
} from '@shared/ui';
import { buildStoryAssistantRuntimeSettings } from './story-assistant-model-settings';
import styles from './StoryDraftBeliefExtractionDialog.module.css';
import {
  buildDraftBeliefExtractionPrompt,
  parseDraftBeliefCandidates,
  type DraftBeliefCandidate,
  type DraftBeliefRosterEntry,
} from './story-draft-belief-extraction';

type StoryCodexEntity = IpcResponse<'storyCodex:listEntities'>[number];
type ExtractionStatus = 'extracting' | 'ready' | 'empty' | 'error' | 'saving';

const DRAFT_BELIEF_CHAT_KEY = 'story-draft-beliefs';

export function StoryDraftBeliefExtractionDialog({
  holderEntityId,
  holderLabel,
  onClose,
  onPersisted,
  projectTitle,
  projectId,
}: {
  /** When set, scope extraction to beliefs HELD BY this one character. */
  readonly holderEntityId?: string;
  readonly holderLabel?: string;
  readonly onClose: () => void;
  readonly onPersisted?: () => void;
  readonly projectTitle: string;
  readonly projectId: string;
}): JSX.Element {
  const [status, setStatus] = useState<ExtractionStatus>('extracting');
  const [candidates, setCandidates] = useState<readonly DraftBeliefCandidate[]>([]);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const [errorMessage, setErrorMessage] = useState('');
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) {
      return;
    }

    startedRef.current = true;
    void runExtraction();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function runExtraction(): Promise<void> {
    setStatus('extracting');
    setErrorMessage('');

    let extractionSessionId: string | null = null;

    try {
      const [project, entities, settings] = await Promise.all([
        window.infinity.projects.get({ id: projectId }),
        window.infinity.storyCodex.listEntities({ projectId, kindId: 'character' }),
        window.infinity.projectAiChats.getSettings({ projectId, chatKey: DRAFT_BELIEF_CHAT_KEY }),
      ]);
      const draftMarkdown = project?.storySetup?.draftMarkdown ?? '';
      const roster = entities.map(toRosterEntry);
      const systemPrompt = buildDraftBeliefExtractionPrompt({
        draftMarkdown,
        roster,
        ...(holderLabel === undefined ? {} : { holderLabel }),
      });
      const session = await window.infinity.sessions.create({
        projectId,
        title: 'Извлечение убеждений из черновика',
        settings: {
          createdBy: 'story-draft-belief-extraction',
          prompts: { systemPrompt },
          settingsVersion: 1,
        },
      });
      extractionSessionId = session.id;
      const runtimeSettings = buildStoryAssistantRuntimeSettings(settings);
      const result = await window.infinity.chatRuntime.sendMessage({
        projectId,
        sessionId: session.id,
        content: 'Извлеки устойчивые убеждения персонажей друг о друге из черновика.',
        ...(runtimeSettings === undefined ? {} : { runtimeSettings }),
      });
      const parsed = parseDraftBeliefCandidates(result.assistantMessage.content, roster).filter(
        (candidate) =>
          holderEntityId === undefined || candidate.holderEntityId === holderEntityId,
      );

      setCandidates(parsed);
      setSelectedIds(new Set());
      setStatus(parsed.length === 0 ? 'empty' : 'ready');
    } catch {
      setStatus('error');
      setErrorMessage('Не удалось извлечь убеждения из черновика.');
    } finally {
      if (extractionSessionId !== null) {
        // Извлечение разовое — чистим временную сессию, чтобы не копить чаты.
        await window.infinity.sessions.delete({ id: extractionSessionId }).catch(() => undefined);
      }
    }
  }

  function toggle(id: string): void {
    setSelectedIds((current) => {
      const next = new Set(current);

      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }

      return next;
    });
  }

  async function handleSave(): Promise<void> {
    const selected = candidates.filter((candidate) => selectedIds.has(candidate.id));

    if (selected.length === 0) {
      onClose();
      return;
    }

    setStatus('saving');
    setErrorMessage('');

    try {
      for (const candidate of selected) {
        await window.infinity.storyCodex.authorCharacterBelief({
          projectId,
          holderEntityId: candidate.holderEntityId,
          targetEntityId: candidate.targetEntityId,
          aboutAttribute: candidate.aboutAttribute,
          summary: candidate.belief,
          confidence: candidate.confidence,
        });
      }

      onPersisted?.();
      onClose();
    } catch {
      setStatus('ready');
      setErrorMessage('Не удалось сохранить выбранные убеждения.');
    }
  }

  const selectedCount = selectedIds.size;
  const busy = status === 'extracting' || status === 'saving';

  return (
    <ModalBackdrop>
      <ModalDialog labelledBy="draft-belief-title">
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onClose}
          title={
            holderLabel === undefined
              ? 'Убеждения из черновика (T3)'
              : `Убеждения «${holderLabel}» из черновика (T3)`
          }
          titleId="draft-belief-title"
        />
        <ModalBody>
          <p className={styles.intro}>
            {holderLabel === undefined
              ? `AI ищет в черновике «${projectTitle}» устойчивые мнения персонажей друг о друге.`
              : `AI ищет в черновике «${projectTitle}», что «${holderLabel}» думает о других персонажах.`}{' '}
            Отметьте те, что хотите записать как durable-убеждения (T3). По умолчанию ничего не
            выбрано.
          </p>

          {status === 'extracting' ? (
            <p className={styles.message}>Извлекаю убеждения из черновика…</p>
          ) : null}

          {status === 'empty' ? (
            <p className={styles.message}>AI не нашёл устойчивых убеждений в черновике.</p>
          ) : null}

          {status === 'error' ? (
            <p className={styles.error} role="alert">
              {errorMessage}
            </p>
          ) : null}

          {candidates.length > 0 ? (
            <ul className={styles.list}>
              {candidates.map((candidate) => (
                <li className={styles.item} key={candidate.id}>
                  <label className={styles.itemLabel}>
                    <input
                      checked={selectedIds.has(candidate.id)}
                      disabled={busy}
                      onChange={() => toggle(candidate.id)}
                      type="checkbox"
                    />
                    <span className={styles.itemBody}>
                      <span className={styles.itemHead}>
                        <strong>
                          {candidate.holderLabel} → {candidate.targetLabel}
                        </strong>
                        <span className={styles.tier}>убеждение · T3</span>
                        {candidate.aboutAttribute === null ? null : (
                          <span className={styles.attr}>атрибут «{candidate.aboutAttribute}»</span>
                        )}
                        {renderVerdict(candidate)}
                      </span>
                      <span className={styles.belief}>{candidate.belief}</span>
                      {candidate.provenance.length > 0 ? (
                        <span className={styles.provenance}>Источник: {candidate.provenance}</span>
                      ) : null}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          ) : null}

          {errorMessage.length > 0 && status !== 'error' ? (
            <p className={styles.error} role="alert">
              {errorMessage}
            </p>
          ) : null}
        </ModalBody>
        <ModalFooter>
          <Button disabled={busy} onClick={onClose} variant="ghost">
            <X size={16} aria-hidden="true" />
            Закрыть
          </Button>
          <Button
            disabled={status === 'extracting' || status === 'error'}
            onClick={() => void runExtraction()}
            variant="secondary"
          >
            <Sparkles size={16} aria-hidden="true" />
            Перезапустить
          </Button>
          <Button disabled={busy || selectedCount === 0} onClick={() => void handleSave()} variant="primary">
            <Check size={16} aria-hidden="true" />
            {status === 'saving' ? 'Сохраняю…' : `Записать выбранные (${selectedCount})`}
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}

function renderVerdict(candidate: DraftBeliefCandidate): JSX.Element | null {
  if (candidate.verdict === 'correct') {
    return <span className={styles.verdictOk}>верно</span>;
  }

  if (candidate.verdict === 'wrong') {
    return <span className={styles.verdictWrong}>неверно</span>;
  }

  if (candidate.verdict === 'partial') {
    return <span className={styles.verdictPartial}>частично</span>;
  }

  return null;
}

function toRosterEntry(entity: StoryCodexEntity): DraftBeliefRosterEntry {
  return {
    id: entity.id,
    label: entity.label,
    refSlug: entity.refSlug,
    name: entity.name ?? null,
    attributes: entity.attributes,
  };
}
