import type { ChangeEvent, FormEvent, JSX } from 'react';
import { useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ChatStreamEvent, UserFacingError } from '@shared/ipc';
import { Badge, ComposerBase, IconButton, StatusChip } from '@shared/ui';
import styles from './ProjectWorkspace.module.css';

type ProjectSessionScreenProps = {
  readonly projectId: string;
  readonly sessionId: string;
};

type RuntimeMessage = {
  readonly id: string;
  readonly role: 'user' | 'assistant';
  readonly content: string;
  readonly status: 'complete' | 'streaming' | 'error';
};

export function ProjectSessionScreen({
  projectId,
  sessionId,
}: ProjectSessionScreenProps): JSX.Element {
  const { t } = useTranslation();
  const [draft, setDraft] = useState('');
  const [messages, setMessages] = useState<RuntimeMessage[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<UserFacingError | null>(null);
  const canSend = draft.trim().length > 0 && !isSending;

  useEffect(() => {
    return window.infinity.chatRuntime.onStreamEvent((event: ChatStreamEvent) => {
      if (event.projectId !== projectId || event.sessionId !== sessionId) {
        return;
      }

      if (event.type === 'started') {
        setMessages((current) =>
          [
            ...current.filter(
              (message) =>
                message.id !== event.userMessage.id && message.id !== event.assistantMessage.id,
            ),
            {
              id: event.userMessage.id,
              role: 'user',
              content: event.userMessage.content,
              status: 'complete',
            },
            {
              id: event.assistantMessage.id,
              role: 'assistant',
              content: event.assistantMessage.content,
              status: 'streaming',
            },
          ] satisfies RuntimeMessage[],
        );
      }

      if (event.type === 'delta') {
        setMessages((current) =>
          upsertMessage(current, {
            id: event.assistantMessageId,
            role: 'assistant',
            content: event.content,
            status: 'streaming',
          }),
        );
      }

      if (event.type === 'completed') {
        setMessages((current) =>
          upsertMessage(current, {
            id: event.assistantMessage.id,
            role: 'assistant',
            content: event.assistantMessage.content,
            status: event.assistantMessage.status === 'error' ? 'error' : 'complete',
          }),
        );
      }

      if (event.type === 'failed') {
        setError(toStableUserFacingError(event.error));
      }
    });
  }, [projectId, sessionId]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const content = draft.trim();

    if (!content || isSending) {
      return;
    }

    setDraft('');
    setError(null);
    setIsSending(true);

    try {
      const result = await window.infinity.chatRuntime.sendMessage({
        projectId,
        sessionId,
        content,
      });

      setMessages((current) =>
        [
          ...current.filter(
            (message) =>
              message.id !== result.userMessage.id && message.id !== result.assistantMessage.id,
          ),
          {
            id: result.userMessage.id,
            role: 'user',
            content: result.userMessage.content,
            status: 'complete',
          },
          {
            id: result.assistantMessage.id,
            role: 'assistant',
            content: result.assistantMessage.content,
            status: result.assistantMessage.status === 'error' ? 'error' : 'complete',
          },
        ] satisfies RuntimeMessage[],
      );
    } catch (caught) {
      setError(toUserFacingError(caught, t('runtime.sendError')));
    } finally {
      setIsSending(false);
    }
  }

  return (
    <section className={styles.workspace} aria-labelledby="session-title">
      <div className={styles.messages} aria-live="polite">
        {messages.length === 0 ? (
          <div className={styles.center}>
            <div className={styles.chips}>
              <Badge tone="info">{projectId}</Badge>
              <Badge tone="success">{sessionId}</Badge>
            </div>
            <h1 id="session-title">{t('routes.session.title')}</h1>
            <p>{t('runtime.emptyState')}</p>
          </div>
        ) : (
          messages.map((message) => (
            <article className={styles.message} key={message.id}>
              <span className={styles.messageMeta}>
                {message.role === 'user' ? t('runtime.userMessage') : t('runtime.assistantMessage')}
              </span>
              <div>{message.content}</div>
            </article>
          ))
        )}
        {isSending ? (
          <StatusChip dotLabel={t('runtime.sending')} tone="info">
            {t('runtime.sending')}
          </StatusChip>
        ) : null}
        {error ? (
          <StatusChip dotLabel={error.message} tone="warning">
            {error.message}
          </StatusChip>
        ) : null}
      </div>
      <form className={styles.composerForm} onSubmit={(event) => void handleSubmit(event)}>
        <ComposerBase
          aria-label={t('composer.placeholder')}
          onChange={(event: ChangeEvent<HTMLTextAreaElement>) => setDraft(event.target.value)}
          placeholder={t('composer.placeholder')}
          value={draft}
          trailingActions={
            <IconButton disabled={!canSend} label={t('composer.send')} type="submit">
              <Send size={17} aria-hidden="true" />
            </IconButton>
          }
        />
      </form>
    </section>
  );
}

function upsertMessage(
  messages: readonly RuntimeMessage[],
  nextMessage: RuntimeMessage,
): RuntimeMessage[] {
  const existing = messages.find((message) => message.id === nextMessage.id);

  if (!existing) {
    return [...messages, nextMessage];
  }

  return messages.map((message) => (message.id === nextMessage.id ? nextMessage : message));
}

function toUserFacingError(error: unknown, fallback: string): UserFacingError {
  if (
    typeof error === 'object' &&
    error !== null &&
    'userFacing' in error &&
    typeof error.userFacing === 'object' &&
    error.userFacing !== null &&
    'message' in error.userFacing &&
    typeof error.userFacing.message === 'string'
  ) {
    return error.userFacing as UserFacingError;
  }

  return {
    code: 'internal',
    message: fallback,
  };
}

function toStableUserFacingError(
  error: Extract<ChatStreamEvent, { type: 'failed' }>['error'],
): UserFacingError {
  if (error.fieldErrors === undefined) {
    return {
      code: error.code,
      message: error.message,
    };
  }

  return {
    code: error.code,
    message: error.message,
    fieldErrors: error.fieldErrors,
  };
}
