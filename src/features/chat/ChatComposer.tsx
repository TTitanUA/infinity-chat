import type { ChangeEvent, FormEvent, JSX, KeyboardEvent } from 'react';
import { Command, Paperclip, Send, Sparkles, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ComposerBase, IconButton } from '@shared/ui';
import { selectChatDraft, type RollbackTarget, useChatUiStore } from './state';
import styles from './ChatScreen.module.css';

type ChatComposerProps = {
  readonly sessionId: string;
  readonly disabled: boolean;
  readonly modelLabel: string;
  readonly rollbackTarget: RollbackTarget | null;
  readonly onCancelRollback: () => void;
  readonly onOpenFiles: () => void;
  readonly onOpenModelSelector: () => void;
  readonly onSend: (content: string) => void;
};

export function ChatComposer({
  sessionId,
  disabled,
  modelLabel,
  rollbackTarget,
  onCancelRollback,
  onOpenFiles,
  onOpenModelSelector,
  onSend,
}: ChatComposerProps): JSX.Element {
  const { t } = useTranslation();
  const draft = useChatUiStore(selectChatDraft(sessionId));
  const macrosOpen = useChatUiStore((state) => state.macrosOpenBySessionId[sessionId] ?? false);
  const suggestionsOpen = useChatUiStore(
    (state) => state.suggestionsOpenBySessionId[sessionId] ?? false,
  );
  const setDraft = useChatUiStore((state) => state.setDraft);
  const setMacrosOpen = useChatUiStore((state) => state.setMacrosOpen);
  const setSuggestionsOpen = useChatUiStore((state) => state.setSuggestionsOpen);
  const canSend = draft.trim().length > 0 && !disabled;

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    sendDraft();
  }

  function sendDraft(): void {
    const content = draft.trim();

    if (!content || disabled) {
      return;
    }

    onSend(content);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key !== 'Enter' || (!event.ctrlKey && !event.metaKey)) {
      return;
    }

    event.preventDefault();
    sendDraft();
  }

  return (
    <form className={styles.composerForm} onSubmit={submit}>
      {rollbackTarget ? (
        <div className={styles.rollbackBanner} role="status">
          <span>{t('chat.rollbackBanner')}</span>
          <IconButton label={t('chat.rollbackCancel')} onClick={onCancelRollback}>
            <X size={16} aria-hidden="true" />
          </IconButton>
        </div>
      ) : null}
      <ComposerBase
        aria-label={t('composer.placeholder')}
        className={styles.composerInput}
        disabled={disabled}
        leadingActionsClassName={styles.composerLeadingActions}
        onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
          setDraft(sessionId, event.target.value)
        }
        onKeyDown={handleKeyDown}
        placeholder={t('composer.placeholder')}
        surfaceClassName={styles.composerSurface}
        trailingActionsClassName={styles.composerTrailingActions}
        value={draft}
        leadingActions={
          <>
            <IconButton label={t('composer.attach')} onClick={onOpenFiles}>
              <Paperclip size={17} aria-hidden="true" />
            </IconButton>
            <IconButton
              aria-expanded={macrosOpen}
              label={t('composer.macros')}
              onClick={() => setMacrosOpen(sessionId, !macrosOpen)}
            >
              <Command size={17} aria-hidden="true" />
            </IconButton>
            <IconButton
              aria-expanded={suggestionsOpen}
              label={t('composer.suggestions')}
              onClick={() => setSuggestionsOpen(sessionId, !suggestionsOpen)}
            >
              <Sparkles size={17} aria-hidden="true" />
            </IconButton>
          </>
        }
        trailingActions={
          <>
            <button
              aria-label={t('composer.currentModel', { model: modelLabel })}
              className={styles.composerModelButton}
              onClick={onOpenModelSelector}
              type="button"
            >
              <span>{modelLabel}</span>
            </button>
            <IconButton disabled={!canSend} label={t('composer.send')} type="submit">
              <Send size={17} aria-hidden="true" />
            </IconButton>
          </>
        }
      />
      {macrosOpen ? (
        <div className={styles.composerPopover}>{t('chat.macrosPlaceholder')}</div>
      ) : null}
      {suggestionsOpen ? (
        <div className={styles.composerPopover}>{t('chat.suggestionsPlaceholder')}</div>
      ) : null}
    </form>
  );
}
