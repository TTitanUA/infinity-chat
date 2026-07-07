import { useEffect, useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import { LoaderCircle, RefreshCcw, Send, Trash2, X } from 'lucide-react';
import { Button, ComposerBase, IconButton, StatusChip } from '@shared/ui';
import {
  mergeChatStreamEvent,
  mergeMessage,
  sortMessagesForDisplay,
  type ChatMessage,
} from '@features/chat/chat-message-model';
import {
  buildCharacterSceneSetupAssistantPrompt,
  type StoryCharacterSceneKnowledge,
  type StoryCharacterSceneSetupProfile,
} from './story-character-scene-setup-assistant-prompt';
import {
  parseCharacterRecallToolCall,
  parseCharacterSceneSetupPatchToolCall,
  type CharacterSceneSetupPatchToolCall,
} from './story-character-scene-setup-assistant-tools';
import {
  buildCharacterSceneSetupSessionCreateInput,
  isCharacterSceneSetupAssistantSession,
  type SceneAssistantSession,
} from './story-character-scene-setup-drawer-model';
import { stripAssistantToolCallJson } from './story-assistant-tool-prose';
import type { StoryProject } from './story-scene-screen-model';
import styles from './story-assistant-chat.module.css';

/**
 * Чат с персонажем при подготовке сцены (восстановлен после Ф7c-сноса drawer-ассистентов, по запросу
 * автора 2026-07-07). Персонаж отыгрывается ОТ ПЕРВОГО ЛИЦА со ТЕМ ЖЕ срезом знаний, что видит НПС в
 * ходе (storyRuntime:getCharacterSceneKnowledge — firewall-профиль + субъективка + связи + канон +
 * сид-RAG), плюс данные подготовки сцены (место/опенинг/цели/поза/состояние) в системном промпте.
 * Агентный «добор»: когда персонаж вызывает recall-tool, тянем RAG (recallCharacterMemories) и
 * перегенерируем реплику. Когда автор просит — персонаж предлагает правку подготовки (patch-tool),
 * которая через onProposal возвращается в поля диалога. Модель — по chat-настройкам проекта
 * (без отдельной шестерёнки: снесённый StoryAssistantModelSettingsDialog не восстанавливаем).
 *
 * Рендерится ВНУТРИ модалки подготовки актёра (не как глобальный overlay), поэтому лежит НАД её
 * бэкдропом — это и чинит регресс, когда кнопка открывала панель соавтора под модалкой по z-index.
 */

const MAX_RECALL_ITERATIONS = 2;

export type StoryCharacterSceneSetupChatProps = {
  readonly chatKey: string;
  readonly entityId: string;
  readonly onClose: () => void;
  readonly onProposal: (toolCall: CharacterSceneSetupPatchToolCall) => void;
  readonly profile: StoryCharacterSceneSetupProfile;
  readonly project: StoryProject;
  readonly projectId: string;
  readonly sceneId: string;
  // Состав сцены из живого черновика: viewer видит свой полный профиль + публичные атрибуты остальных.
  readonly sceneEntityIds: readonly string[];
};

type LoadStatus = 'loading' | 'loaded' | 'error';

const toolSummaryOf = (content: string): string | null =>
  parseCharacterSceneSetupPatchToolCall(content)?.summary ?? null;

const toolProseOf = (content: string): string =>
  stripAssistantToolCallJson(
    content,
    (candidate) =>
      parseCharacterSceneSetupPatchToolCall(candidate) !== null ||
      parseCharacterRecallToolCall(candidate) !== null,
  );

export function StoryCharacterSceneSetupChat({
  chatKey,
  entityId,
  onClose,
  onProposal,
  profile,
  project,
  projectId,
  sceneId,
  sceneEntityIds,
}: StoryCharacterSceneSetupChatProps): JSX.Element {
  const profileRef = useRef(profile);
  const sceneEntityIdsRef = useRef(sceneEntityIds);
  const knowledgeRef = useRef<StoryCharacterSceneKnowledge | null>(null);
  const [assistantInput, setAssistantInput] = useState('');
  const [assistantSession, setAssistantSession] = useState<SceneAssistantSession | null>(null);
  const [messages, setMessages] = useState<readonly ChatMessage[]>([]);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [isSending, setIsSending] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [clearRequested, setClearRequested] = useState(false);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);

  const sortedMessages = useMemo(() => sortMessagesForDisplay(messages), [messages]);
  const latestAssistantMessage = getLatestCompleteAssistantMessage(sortedMessages);
  const requestPending = isSending || isRegenerating || isClearing;
  const canSend = assistantInput.trim().length > 0 && !requestPending && assistantSession !== null;

  // Промпт/состав сцены живут в ref — чтобы load-эффект (с узкими deps) и recall-цикл видели свежие
  // значения без пересоздания подписок/перезагрузки на каждый ререндер диалога. Присвоение — в
  // эффекте, не в теле рендера (правила хуков запрещают мутировать ref во время рендера).
  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    sceneEntityIdsRef.current = sceneEntityIds;
  }, [sceneEntityIds]);

  useEffect(() => {
    let cancelled = false;

    async function loadAssistant(): Promise<void> {
      setLoadStatus('loading');
      setRuntimeError(null);

      try {
        const sessions = await window.infinity.sessions.list({ projectId });
        const setupSession = await ensureSetupAssistantSession({
          entityId,
          profile: profileRef.current,
          project,
          sceneId,
          sessions,
        });

        const [messagePage, knowledgeResult] = await Promise.all([
          window.infinity.messages.listPage({ sessionId: setupSession.id, limit: 50 }),
          // Срез знаний персонажа (тот же, что у НПС в ходе) + сид-RAG. Best-effort: при сбое падаем
          // на карточку из атрибутов (промпт это переживает), чат не ломаем.
          window.infinity.storyRuntime
            .getCharacterSceneKnowledge({
              projectId,
              sessionId: sceneId,
              entityId,
              sceneEntityIds: [...new Set([entityId, ...sceneEntityIdsRef.current])],
              presentEntityIds: [...new Set([entityId, ...sceneEntityIdsRef.current])],
              seedQuery: buildCharacterKnowledgeSeedQuery(profileRef.current),
            })
            .catch(() => null),
        ]);

        if (cancelled) {
          return;
        }

        knowledgeRef.current = knowledgeResult;
        setAssistantSession(setupSession);
        setMessages(messagePage.messages);
        setLoadStatus('loaded');
      } catch {
        if (!cancelled) {
          setLoadStatus('error');
        }
      }
    }

    void loadAssistant();

    return () => {
      cancelled = true;
    };
  }, [chatKey, entityId, project, projectId, sceneId]);

  useEffect(() => {
    if (assistantSession === null) {
      return undefined;
    }

    return window.infinity.chatRuntime.onStreamEvent((event) => {
      setMessages(
        (current) =>
          mergeChatStreamEvent(current, event, {
            projectId,
            sessionId: assistantSession.id,
          }).messages,
      );

      if (
        event.type === 'failed' &&
        event.projectId === projectId &&
        event.sessionId === assistantSession.id
      ) {
        setRuntimeError(event.error.message);
      }
    });
  }, [assistantSession, projectId]);

  // Системный промпт подготовки с актуальным срезом знаний (включая догнанные recall'ом память/канон).
  async function persistSetupSystemPrompt(sessionId: string): Promise<void> {
    await window.infinity.sessions.update({
      id: sessionId,
      settings: {
        prompts: {
          systemPrompt: buildCharacterSceneSetupAssistantPrompt(
            project,
            profileRef.current,
            knowledgeRef.current,
          ),
        },
      },
    });
  }

  // Агентный «добор»: пока персонаж просит вспомнить (recall-tool) — тянем RAG, подмешиваем в знания,
  // обновляем промпт и перегенерируем ответ, чтобы реплика опиралась на вспомнившееся. Кап на итерации.
  async function resolveRecallToolCalls(
    session: SceneAssistantSession,
    message: ChatMessage,
  ): Promise<ChatMessage> {
    let current = message;

    for (let iteration = 0; iteration < MAX_RECALL_ITERATIONS; iteration += 1) {
      const recall = parseCharacterRecallToolCall(current.content);

      if (recall === null) {
        return current;
      }

      const recalled = await window.infinity.storyRuntime.recallCharacterMemories({
        projectId,
        sessionId: sceneId,
        entityId,
        query: recall.query,
      });
      knowledgeRef.current = mergeRecalledMemories(knowledgeRef.current, recalled);
      await persistSetupSystemPrompt(session.id);

      const regenerated = await window.infinity.chatRuntime.regenerateAssistantMessage({
        projectId,
        sessionId: session.id,
        assistantMessageId: current.id,
        instructions: '',
      });

      setMessages((current2) =>
        replaceRegeneratedAssistantMessage(
          current2,
          regenerated.userMessage,
          regenerated.assistantMessage,
        ),
      );
      current = regenerated.assistantMessage;
    }

    return current;
  }

  function applyToolCall(content: string): void {
    const toolCall = parseCharacterSceneSetupPatchToolCall(content);

    if (toolCall !== null) {
      onProposal(toolCall);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (assistantSession === null || requestPending) {
      return;
    }

    const content = assistantInput.trim();

    if (content.length === 0) {
      return;
    }

    setIsSending(true);
    setRuntimeError(null);

    try {
      await persistSetupSystemPrompt(assistantSession.id);

      const result = await window.infinity.chatRuntime.sendMessage({
        projectId,
        sessionId: assistantSession.id,
        content,
      });

      setMessages((current) =>
        mergeMessage(mergeMessage(current, result.userMessage), result.assistantMessage),
      );
      const finalAssistant = await resolveRecallToolCalls(assistantSession, result.assistantMessage);
      applyToolCall(finalAssistant.content);
      setAssistantInput('');
    } catch {
      setRuntimeError('Не удалось отправить сообщение персонажу.');
    } finally {
      setIsSending(false);
    }
  }

  async function handleRegenerate(message: ChatMessage): Promise<void> {
    if (assistantSession === null || requestPending) {
      return;
    }

    setIsRegenerating(true);
    setRuntimeError(null);

    try {
      await persistSetupSystemPrompt(assistantSession.id);

      const result = await window.infinity.chatRuntime.regenerateAssistantMessage({
        projectId,
        sessionId: assistantSession.id,
        assistantMessageId: message.id,
        instructions: '',
      });

      setMessages((current) =>
        replaceRegeneratedAssistantMessage(current, result.userMessage, result.assistantMessage),
      );
      const finalAssistant = await resolveRecallToolCalls(assistantSession, result.assistantMessage);
      applyToolCall(finalAssistant.content);
    } catch {
      setRuntimeError('Не удалось перегенерировать ответ персонажа.');
    } finally {
      setIsRegenerating(false);
    }
  }

  async function handleClear(): Promise<void> {
    if (assistantSession === null || requestPending) {
      return;
    }

    setIsClearing(true);
    setRuntimeError(null);

    try {
      await window.infinity.sessions.delete({ id: assistantSession.id });
      const nextSession = await createSetupAssistantSession({
        entityId,
        profile: profileRef.current,
        project,
        sceneId,
      });

      setAssistantSession(nextSession);
      setMessages([]);
      setClearRequested(false);
    } catch {
      setRuntimeError('Не удалось очистить чат.');
    } finally {
      setIsClearing(false);
    }
  }

  const characterName = profile.characterName || profile.characterLabel || 'персонаж';

  return (
    <section
      aria-label={`Чат с персонажем ${characterName}`}
      className={`${styles.drawer} ${styles.drawerCompact}`}
    >
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>Чат с персонажем</span>
          <strong>{characterName}</strong>
        </div>
        <div className={styles.headerActions}>
          <IconButton
            disabled={requestPending || sortedMessages.length === 0 || clearRequested}
            label="Очистить чат"
            onClick={() => setClearRequested(true)}
          >
            <Trash2 aria-hidden="true" size={16} />
          </IconButton>
          <IconButton label="Свернуть чат" onClick={onClose}>
            <X aria-hidden="true" size={16} />
          </IconButton>
        </div>
      </header>

      <div className={styles.messageList}>
        {clearRequested ? (
          <div className={styles.clearConfirm} role="alertdialog" aria-label="Очистить чат">
            <p>Очистить историю чата с персонажем? Настройки подготовки сцены не изменятся.</p>
            <div className={styles.clearActions}>
              <Button onClick={() => setClearRequested(false)} type="button" variant="ghost">
                Отмена
              </Button>
              <Button disabled={isClearing} onClick={() => void handleClear()} type="button" variant="primary">
                Очистить
              </Button>
            </div>
          </div>
        ) : null}
        {loadStatus === 'loading' ? (
          <p className={styles.emptyAssistant}>
            <LoaderCircle aria-hidden="true" size={14} /> Загружаю знания персонажа…
          </p>
        ) : null}

        {loadStatus === 'error' ? (
          <StatusChip dotLabel="Ошибка" tone="danger">
            Не удалось загрузить чат с персонажем.
          </StatusChip>
        ) : null}

        {loadStatus === 'loaded' && sortedMessages.length === 0 ? (
          <p className={styles.emptyAssistant}>
            Поговорите с персонажем — он отвечает в характере, со знаниями своей сцены. Попросите его
            описать себя, и он предложит цели/позу/состояние на сцену.
          </p>
        ) : null}

        {sortedMessages.map((message) => (
          <SetupChatMessage
            key={message.id}
            canRegenerate={
              message.id === latestAssistantMessage?.id && !requestPending && loadStatus === 'loaded'
            }
            message={message}
            onRegenerate={() => void handleRegenerate(message)}
          />
        ))}

        {runtimeError ? (
          <StatusChip dotLabel="Ошибка" tone="danger">
            {runtimeError}
          </StatusChip>
        ) : null}
      </div>

      <form className={styles.composerForm} onSubmit={(event) => void handleSubmit(event)}>
        <ComposerBase
          aria-label={`Сообщение персонажу ${characterName}`}
          disabled={assistantSession === null || isClearing}
          onChange={(event) => setAssistantInput(event.currentTarget.value)}
          placeholder="Спросите персонажа о нём самом, его целях и состоянии…"
          rows={2}
          surfaceClassName={styles.composerSurface}
          trailingActions={
            <IconButton disabled={!canSend} label="Отправить" type="submit">
              {isSending || isRegenerating ? (
                <LoaderCircle aria-hidden="true" size={16} />
              ) : (
                <Send aria-hidden="true" size={16} />
              )}
            </IconButton>
          }
          value={assistantInput}
        />
      </form>
    </section>
  );
}

function SetupChatMessage({
  canRegenerate,
  message,
  onRegenerate,
}: {
  readonly canRegenerate: boolean;
  readonly message: ChatMessage;
  readonly onRegenerate: () => void;
}): JSX.Element {
  const isAssistant = message.role === 'assistant';
  const prose = isAssistant ? toolProseOf(message.content) : message.content;
  const summary = isAssistant ? toolSummaryOf(message.content) : null;
  const isStreaming = message.status === 'streaming';

  return (
    <article className={isStreaming ? `${styles.chatMessage} ${styles.pendingMessage}` : styles.chatMessage}>
      <p className={styles.sectionHeader}>{message.role === 'user' ? 'Автор' : 'Персонаж'}</p>
      {prose.trim().length > 0 ? <p>{prose}</p> : isStreaming ? <p>…</p> : null}
      {summary !== null ? (
        <p className={styles.toolProposal}>Предложил обновить подготовку: {summary}</p>
      ) : null}
      {canRegenerate ? (
        <div className={styles.messageActions}>
          <IconButton label="Перегенерировать ответ" onClick={onRegenerate}>
            <RefreshCcw aria-hidden="true" size={14} />
          </IconButton>
        </div>
      ) : null}
    </article>
  );
}

// Запрос для сид-RAG: имя/роль + текущие цели + стартовая ситуация (реранкер сопоставляет смысл).
function buildCharacterKnowledgeSeedQuery(profile: StoryCharacterSceneSetupProfile): string {
  return [
    profile.characterName || profile.characterLabel,
    profile.characterLabel,
    profile.goalsText,
    profile.openingSituation,
  ]
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .join('. ');
}

// Догнанные recall'ом воспоминания подмешиваем в знания персонажа и держим до конца сессии.
function mergeRecalledMemories(
  knowledge: StoryCharacterSceneKnowledge | null,
  recalled: { readonly memories: readonly string[]; readonly canonContext: string | null },
): StoryCharacterSceneKnowledge {
  const base: StoryCharacterSceneKnowledge = knowledge ?? {
    profileContext: null,
    subjectiveContext: null,
    relationFacts: [],
    canonContext: null,
    memories: [],
  };

  return {
    ...base,
    memories: [...new Set([...base.memories, ...recalled.memories])],
    canonContext: recalled.canonContext ?? base.canonContext,
  };
}

function getLatestCompleteAssistantMessage(messages: readonly ChatMessage[]): ChatMessage | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];

    if (message?.role === 'assistant' && message.status === 'complete') {
      return message;
    }
  }

  return null;
}

function replaceRegeneratedAssistantMessage(
  current: readonly ChatMessage[],
  userMessage: ChatMessage,
  assistantMessage: ChatMessage,
): readonly ChatMessage[] {
  const retainedMessages = current.filter((message) => message.orderIndex <= userMessage.orderIndex);

  return mergeMessage(mergeMessage(retainedMessages, userMessage), assistantMessage);
}

async function ensureSetupAssistantSession({
  entityId,
  profile,
  project,
  sceneId,
  sessions,
}: {
  readonly entityId: string;
  readonly profile: StoryCharacterSceneSetupProfile;
  readonly project: StoryProject;
  readonly sceneId: string;
  readonly sessions: readonly SceneAssistantSession[];
}): Promise<SceneAssistantSession> {
  const existingSession = sessions.find((session) =>
    isCharacterSceneSetupAssistantSession(session, sceneId, entityId),
  );

  if (existingSession !== undefined) {
    return existingSession;
  }

  return createSetupAssistantSession({ entityId, profile, project, sceneId });
}

async function createSetupAssistantSession({
  entityId,
  profile,
  project,
  sceneId,
}: {
  readonly entityId: string;
  readonly profile: StoryCharacterSceneSetupProfile;
  readonly project: StoryProject;
  readonly sceneId: string;
}): Promise<SceneAssistantSession> {
  return window.infinity.sessions.create(
    buildCharacterSceneSetupSessionCreateInput({ entityId, profile, project, sceneId }),
  );
}
