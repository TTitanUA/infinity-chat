import { useEffect, useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import { Bot, LoaderCircle, Send, X } from 'lucide-react';
import {
  mergeChatStreamEvent,
  mergeMessage,
  sortMessagesForDisplay,
} from '@features/chat/chat-message-model';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { StoryEntityKindId } from '@shared/story-codex';
import { ComposerBase, IconButton, StatusChip } from '@shared/ui';
import styles from './StoryDraftAssistantDrawer.module.css';
import {
  parseProfileFieldCreateToolCall,
  PROFILE_FIELD_CREATE_TOOL_NAME,
  type ProfileFieldCreateToolCall,
} from './story-profile-field-assistant-tools';
import type { NewProfileFieldForm, StoryProfileField } from './story-profile-fields-screen-model';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type ProfileFieldAssistantSession = IpcResponse<'sessions:list'>[number];
type ProfileFieldAssistantMessage = IpcResponse<'messages:listPage'>['messages'][number];
type LoadStatus = 'error' | 'loaded' | 'loading';
type ProfileFieldAssistantMode = 'create' | 'edit';

type StoryProfileFieldAssistantDrawerProps = {
  readonly currentForm: NewProfileFieldForm;
  readonly fields: readonly StoryProfileField[];
  readonly kindId: StoryEntityKindId;
  readonly kindLabel: string;
  readonly mode: ProfileFieldAssistantMode;
  readonly onClose: () => void;
  readonly onProposal: (toolCall: ProfileFieldCreateToolCall) => void;
  readonly project: StoryProject;
  readonly projectId: string;
};

const PROFILE_FIELD_ASSISTANT_KIND = 'profile-field-create-assistant';
const PROFILE_FIELD_ASSISTANT_TITLE = 'Ассистент создания поля';
const PROFILE_FIELD_ASSISTANT_PROMPT_LIMIT = 16000;

export function StoryProfileFieldAssistantDrawer({
  currentForm,
  fields,
  kindId,
  kindLabel,
  mode,
  onClose,
  onProposal,
  project,
  projectId,
}: StoryProfileFieldAssistantDrawerProps): JSX.Element {
  const [assistantInput, setAssistantInput] = useState('');
  const [assistantSession, setAssistantSession] = useState<ProfileFieldAssistantSession | null>(
    null,
  );
  const [isSending, setIsSending] = useState(false);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [messages, setMessages] = useState<readonly ProfileFieldAssistantMessage[]>([]);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const formRef = useRef(currentForm);
  const sortedMessages = useMemo(() => sortMessagesForDisplay(messages), [messages]);
  const canSend = assistantInput.trim().length > 0 && !isSending && assistantSession !== null;
  const assistantLabel =
    mode === 'edit' ? 'AI ассистент редактирования поля' : 'AI ассистент создания поля';

  useEffect(() => {
    formRef.current = currentForm;
  }, [currentForm]);

  useEffect(() => {
    let cancelled = false;

    async function loadAssistant(): Promise<void> {
      setLoadStatus('loading');
      setRuntimeError(null);

      try {
        const sessions = await window.infinity.sessions.list({ projectId });
        const profileFieldAssistant = await ensureProfileFieldAssistantSession({
          currentForm: formRef.current,
          fields,
          kindId,
          kindLabel,
          mode,
          project,
          sessions,
        });
        const messagePage = await window.infinity.messages.listPage({
          sessionId: profileFieldAssistant.id,
          limit: 50,
        });

        if (cancelled) {
          return;
        }

        setAssistantSession(profileFieldAssistant);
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
  }, [fields, kindId, kindLabel, mode, project, projectId]);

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

  async function handleAssistantSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (assistantSession === null || isSending) {
      return;
    }

    const content = assistantInput.trim();

    if (content.length === 0) {
      return;
    }

    setIsSending(true);
    setRuntimeError(null);

    try {
      await window.infinity.sessions.update({
        id: assistantSession.id,
        settings: {
          prompts: {
            systemPrompt: buildProfileFieldAssistantPrompt({
              currentForm: formRef.current,
              fields,
              kindId,
              kindLabel,
              mode,
              project,
            }),
          },
        },
      });

      const result = await window.infinity.chatRuntime.sendMessage({
        projectId,
        sessionId: assistantSession.id,
        content,
      });
      const toolCall = parseProfileFieldCreateToolCall(result.assistantMessage.content);

      if (toolCall !== null) {
        onProposal(toolCall);
      }

      setMessages((current) =>
        mergeMessage(mergeMessage(current, result.userMessage), result.assistantMessage),
      );
      setAssistantInput('');
    } catch {
      setRuntimeError('Не удалось отправить сообщение ассистенту.');
    } finally {
      setIsSending(false);
    }
  }

  return (
    <aside
      aria-label={assistantLabel}
      className={`${styles.drawer} ${styles.drawerCompact}`}
      role="complementary"
    >
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <Bot size={15} aria-hidden="true" />
            Profile field
          </span>
          <h2>AI ассистент</h2>
        </div>
        <div className={styles.headerActions}>
          <IconButton label="Закрыть AI ассистент" onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </IconButton>
        </div>
      </header>

      <ProfileFieldAssistantMessageList
        isSending={isSending}
        loadStatus={loadStatus}
        messages={sortedMessages}
      />

      <form className={styles.composerForm} onSubmit={(event) => void handleAssistantSubmit(event)}>
        {runtimeError ? (
          <StatusChip dotLabel={runtimeError} role="alert" tone="warning">
            {runtimeError}
          </StatusChip>
        ) : null}
        <ComposerBase
          aria-label="Сообщение ассистенту"
          className={styles.composerInput}
          disabled={loadStatus !== 'loaded' || isSending}
          onChange={(event) => setAssistantInput(event.target.value)}
          placeholder={
            mode === 'edit'
              ? 'Помоги улучшить текущее поле'
              : 'Помоги создать поле для боевого стиля'
          }
          surfaceClassName={styles.composerSurface}
          trailingActionsClassName={styles.composerTrailingActions}
          value={assistantInput}
          trailingActions={
            <IconButton disabled={!canSend} label="Отправить" type="submit">
              <Send size={17} aria-hidden="true" />
            </IconButton>
          }
        />
      </form>
    </aside>
  );
}

function ProfileFieldAssistantMessageList({
  isSending,
  loadStatus,
  messages,
}: {
  readonly isSending: boolean;
  readonly loadStatus: LoadStatus;
  readonly messages: readonly ProfileFieldAssistantMessage[];
}): JSX.Element {
  return (
    <div className={styles.messageList} aria-live="polite">
      {loadStatus === 'loading' ? <p className={styles.emptyAssistant}>Загружаем...</p> : null}
      {loadStatus === 'error' ? (
        <p className={styles.emptyAssistant}>Не удалось открыть ассистента.</p>
      ) : null}
      {loadStatus === 'loaded' && messages.length === 0 && !isSending ? (
        <p className={styles.emptyAssistant}>История диалога пуста.</p>
      ) : null}
      {messages.map((message) => (
        <article className={styles.chatMessage} data-role={message.role} key={message.id}>
          <strong>{getMessageRoleLabel(message.role)}</strong>
          <ProfileFieldAssistantMessageContent message={message} />
        </article>
      ))}
      {isSending ? (
        <article className={styles.pendingMessage} role="status">
          <LoaderCircle size={16} aria-hidden="true" />
          <span>Ассистент думает...</span>
        </article>
      ) : null}
    </div>
  );
}

function ProfileFieldAssistantMessageContent({
  message,
}: {
  readonly message: ProfileFieldAssistantMessage;
}): JSX.Element {
  if (message.role === 'assistant') {
    const toolCall = parseProfileFieldCreateToolCall(message.content);

    if (toolCall !== null) {
      return (
        <div className={styles.toolProposal}>
          <p>{toolCall.summary}</p>
          <span>Предложено поле профиля.</span>
        </div>
      );
    }
  }

  return <p>{message.content}</p>;
}

async function ensureProfileFieldAssistantSession({
  currentForm,
  fields,
  kindId,
  kindLabel,
  mode,
  project,
  sessions,
}: {
  readonly currentForm: NewProfileFieldForm;
  readonly fields: readonly StoryProfileField[];
  readonly kindId: StoryEntityKindId;
  readonly kindLabel: string;
  readonly mode: ProfileFieldAssistantMode;
  readonly project: StoryProject;
  readonly sessions: readonly ProfileFieldAssistantSession[];
}): Promise<ProfileFieldAssistantSession> {
  const existingSession = sessions.find((session) =>
    isProfileFieldAssistantSession(session, kindId),
  );

  if (existingSession) {
    return existingSession;
  }

  return window.infinity.sessions.create(
    buildProfileFieldAssistantSessionCreateInput({
      currentForm,
      fields,
      kindId,
      kindLabel,
      mode,
      project,
    }),
  );
}

function buildProfileFieldAssistantSessionCreateInput({
  currentForm,
  fields,
  kindId,
  kindLabel,
  mode,
  project,
}: {
  readonly currentForm: NewProfileFieldForm;
  readonly fields: readonly StoryProfileField[];
  readonly kindId: StoryEntityKindId;
  readonly kindLabel: string;
  readonly mode: ProfileFieldAssistantMode;
  readonly project: StoryProject;
}): IpcRequest<'sessions:create'> {
  return {
    projectId: project.id,
    title: `${PROFILE_FIELD_ASSISTANT_TITLE}: ${kindLabel}`,
    settings: {
      createdBy: 'story-profile-fields-screen',
      prompts: {
        systemPrompt: buildProfileFieldAssistantPrompt({
          currentForm,
          fields,
          kindId,
          kindLabel,
          mode,
          project,
        }),
      },
      settingsVersion: 1,
      storyProfileFieldAssistant: {
        kind: PROFILE_FIELD_ASSISTANT_KIND,
        kindId,
        version: 1,
      },
    },
  };
}

function buildProfileFieldAssistantPrompt({
  currentForm,
  fields,
  kindId,
  kindLabel,
  mode,
  project,
}: {
  readonly currentForm: NewProfileFieldForm;
  readonly fields: readonly StoryProfileField[];
  readonly kindId: StoryEntityKindId;
  readonly kindLabel: string;
  readonly mode: ProfileFieldAssistantMode;
  readonly project: StoryProject;
}): string {
  const modeInstructions =
    mode === 'edit'
      ? [
          'Режим: редактирование существующего поля профиля.',
          'Предлагай JSON как патч текущей формы: указывай только поля, которые нужно изменить.',
          'Не меняй key существующего поля: ключ уже привязан к storagePath и сохраняется приложением прежним.',
        ]
      : [
          'Режим: создание нового поля профиля.',
          'Предлагай полный черновик нового поля, включая label, key, fieldType, valueFormat и нужные settings.',
        ];

  return [
    'Ты AI ассистент полей профиля для интерактивной истории.',
    ...modeInstructions,
    `Если пользователь просит предложить, создать или изменить поле, верни только JSON для ${PROFILE_FIELD_CREATE_TOOL_NAME}.`,
    'Не возвращай Markdown-забор, пояснения перед JSON или неподдерживаемые значения.',
    `Формат: {"tool":"${PROFILE_FIELD_CREATE_TOOL_NAME}","summary":"коротко почему","field":{"label":"Боевой стиль","key":"combat_style","fieldType":"select","valueFormat":"enum_one","genderScope":"all","defaultVisibility":"public","description":"...","promptHint":"...","settings":{"options":["Фехтование","Магия"]},"includeInContext":true,"isRequired":false}}.`,
    'fieldType: short_text, tag_list, number, select.',
    'valueFormat для short_text: free_text; для tag_list: compact_tags или sd_visual_tags; для number: number или range; для select: enum_one или enum_many.',
    kindId === 'character'
      ? 'genderScope для персонажей: all для всех, male только для мужских персонажей, female только для женских персонажей.'
      : 'genderScope доступен только для персонажей; для этого типа сущности всегда используй all.',
    'settings для select содержит options; для tag_list содержит separator; для number содержит min, max, step, unit.',
    'defaultVisibility — стартовая видимость атрибута у сущности: public (виден другим персонажам) или private (скрыт, пока не раскроется по сюжету; используй для тайн, секретов, скрытых мотивов). Видимость можно переопределить на самой сущности. По умолчанию public.',
    'Ключ всегда latin_snake_case, начинается с буквы, без кириллицы.',
    `Проект: ${JSON.stringify(project.title)}.`,
    `Тип сущности: ${kindLabel}.`,
    'Уже существующие поля:',
    formatExistingFields(fields),
    'Текущий черновик формы:',
    truncatePromptJson(JSON.stringify(currentForm, null, 2)),
  ].join('\n\n');
}

function isProfileFieldAssistantSession(
  session: ProfileFieldAssistantSession,
  kindId: StoryEntityKindId,
): boolean {
  const settings = session.settings;

  if (!isRecord(settings)) {
    return false;
  }

  const marker = settings.storyProfileFieldAssistant;

  return (
    isRecord(marker) && marker.kind === PROFILE_FIELD_ASSISTANT_KIND && marker.kindId === kindId
  );
}

function formatExistingFields(fields: readonly StoryProfileField[]): string {
  if (fields.length === 0) {
    return 'Полей пока нет.';
  }

  return fields
    .map((field) => {
      const status = field.isEnabled ? 'enabled' : 'disabled';
      const genderScope = field.kindId === 'character' ? `, ${field.genderScope}` : '';

      return `- ${field.key}: ${field.label} (${field.fieldType}, ${field.valueFormat}${genderScope}, ${status})`;
    })
    .join('\n');
}

function getMessageRoleLabel(role: ProfileFieldAssistantMessage['role']): string {
  if (role === 'user') {
    return 'Вы';
  }

  if (role === 'assistant') {
    return 'Ассистент';
  }

  if (role === 'tool') {
    return 'Tool';
  }

  return 'System';
}

function truncatePromptJson(value: string): string {
  if (value.length <= PROFILE_FIELD_ASSISTANT_PROMPT_LIMIT) {
    return value;
  }

  return `${value.slice(0, PROFILE_FIELD_ASSISTANT_PROMPT_LIMIT)}\n\n[черновик обрезан для системного промпта]`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
