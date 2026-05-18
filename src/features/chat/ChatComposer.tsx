import type { ChangeEvent, FormEvent, JSX, KeyboardEvent } from 'react';
import { Command, Paperclip, Send, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ComposerBase, IconButton } from '@shared/ui';
import { selectChatDraft, selectIsAttachmentTrayOpen, useChatUiStore } from './state';
import styles from './ChatScreen.module.css';

type ChatComposerProps = {
  readonly sessionId: string;
  readonly disabled: boolean;
  readonly onSend: (content: string) => void;
};

export function ChatComposer({ sessionId, disabled, onSend }: ChatComposerProps): JSX.Element {
  const { t } = useTranslation();
  const draft = useChatUiStore(selectChatDraft(sessionId));
  const attachmentTrayOpen = useChatUiStore(selectIsAttachmentTrayOpen(sessionId));
  const macrosOpen = useChatUiStore(
    (state) => state.macrosOpenBySessionId[sessionId] ?? false,
  );
  const suggestionsOpen = useChatUiStore(
    (state) => state.suggestionsOpenBySessionId[sessionId] ?? false,
  );
  const setAttachmentTrayOpen = useChatUiStore((state) => state.setAttachmentTrayOpen);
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
            <IconButton
              aria-expanded={attachmentTrayOpen}
              label={t('composer.attach')}
              onClick={() => setAttachmentTrayOpen(sessionId, !attachmentTrayOpen)}
            >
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
          <IconButton disabled={!canSend} label={t('composer.send')} type="submit">
            <Send size={17} aria-hidden="true" />
          </IconButton>
        }
      />
      {attachmentTrayOpen ? (
        <div className={styles.composerPopover}>{t('chat.attachmentPlaceholder')}</div>
      ) : null}
      {macrosOpen ? (
        <div className={styles.composerPopover}>{t('chat.macrosPlaceholder')}</div>
      ) : null}
      {suggestionsOpen ? (
        <div className={styles.composerPopover}>{t('chat.suggestionsPlaceholder')}</div>
      ) : null}
    </form>
  );
}
