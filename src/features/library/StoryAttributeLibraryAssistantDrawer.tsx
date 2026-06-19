import { useEffect, useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import { Bot, LoaderCircle, Send, X } from 'lucide-react';
import { ComposerBase, IconButton, StatusChip } from '@shared/ui';
import drawerStyles from '@features/story/StoryDraftAssistantDrawer.module.css';
import {
  parseProfileFieldCreateToolCall,
  PROFILE_FIELD_CREATE_TOOL_NAME,
  type ProfileFieldCreateToolCall,
} from '@features/story/story-profile-field-assistant-tools';
import type {
  LibraryTemplateForm,
  StoryAttributeLibraryTemplate,
} from './story-attribute-library-screen-model';

type LibraryAssistantMode = 'create' | 'edit';
type LibraryAssistantTurn = {
  readonly id: string;
  readonly role: 'user' | 'assistant';
  readonly content: string;
};

type StoryAttributeLibraryAssistantDrawerProps = {
  readonly currentForm: LibraryTemplateForm;
  readonly existingTemplates: readonly StoryAttributeLibraryTemplate[];
  readonly mode: LibraryAssistantMode;
  readonly onClose: () => void;
  readonly onProposal: (toolCall: ProfileFieldCreateToolCall) => void;
};

const LIBRARY_ASSISTANT_PROMPT_LIMIT = 16000;

export function StoryAttributeLibraryAssistantDrawer({
  currentForm,
  existingTemplates,
  mode,
  onClose,
  onProposal,
}: StoryAttributeLibraryAssistantDrawerProps): JSX.Element {
  const [assistantInput, setAssistantInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [turns, setTurns] = useState<readonly LibraryAssistantTurn[]>([]);
  const formRef = useRef(currentForm);
  const templatesRef = useRef(existingTemplates);
  const canSend = assistantInput.trim().length > 0 && !isSending;
  const assistantLabel =
    mode === 'edit' ? 'AI ассистент редактирования шаблона' : 'AI ассистент создания шаблона';

  useEffect(() => {
    formRef.current = currentForm;
  }, [currentForm]);

  useEffect(() => {
    templatesRef.current = existingTemplates;
  }, [existingTemplates]);

  const placeholder = useMemo(
    () =>
      mode === 'edit'
        ? 'Помоги улучшить текущий шаблон'
        : 'Помоги создать шаблон для боевого стиля',
    [mode],
  );

  async function handleAssistantSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (isSending) {
      return;
    }

    const content = assistantInput.trim();

    if (content.length === 0) {
      return;
    }

    const userTurn: LibraryAssistantTurn = { id: crypto.randomUUID(), role: 'user', content };
    const history = [...turns, userTurn];

    setTurns(history);
    setAssistantInput('');
    setIsSending(true);
    setRuntimeError(null);

    try {
      const result = await window.infinity.storyLibrary.assist({
        messages: [
          {
            role: 'system',
            content: buildLibraryAssistantPrompt({
              currentForm: formRef.current,
              existingTemplates: templatesRef.current,
              mode,
            }),
          },
          ...history.map((turn) => ({ role: turn.role, content: turn.content })),
        ],
      });

      const assistantTurn: LibraryAssistantTurn = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: result.content,
      };
      const toolCall = parseProfileFieldCreateToolCall(result.content);

      if (toolCall !== null) {
        onProposal(toolCall);
      }

      setTurns((current) => [...current, assistantTurn]);
    } catch {
      setTurns((current) => current.filter((turn) => turn.id !== userTurn.id));
      setAssistantInput(content);
      setRuntimeError('Не удалось получить ответ ассистента. Проверьте модель по умолчанию.');
    } finally {
      setIsSending(false);
    }
  }

  return (
    <aside
      aria-label={assistantLabel}
      className={`${drawerStyles.drawer} ${drawerStyles.drawerCompact}`}
      role="complementary"
    >
      <header className={drawerStyles.header}>
        <div className={drawerStyles.titleBlock}>
          <span className={drawerStyles.kicker}>
            <Bot size={15} aria-hidden="true" />
            Library template
          </span>
          <h2>AI ассистент</h2>
        </div>
        <div className={drawerStyles.headerActions}>
          <IconButton label="Закрыть AI ассистент" onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </IconButton>
        </div>
      </header>

      <div className={drawerStyles.messageList} aria-live="polite">
        {turns.length === 0 && !isSending ? (
          <p className={drawerStyles.emptyAssistant}>
            Опишите, какой атрибут нужен — ассистент предложит готовый шаблон поля.
          </p>
        ) : null}
        {turns.map((turn) => (
          <article className={drawerStyles.chatMessage} data-role={turn.role} key={turn.id}>
            <strong>{turn.role === 'user' ? 'Вы' : 'Ассистент'}</strong>
            <LibraryAssistantTurnContent turn={turn} />
          </article>
        ))}
        {isSending ? (
          <article className={drawerStyles.pendingMessage} role="status">
            <LoaderCircle size={16} aria-hidden="true" />
            <span>Ассистент думает...</span>
          </article>
        ) : null}
      </div>

      <form
        className={drawerStyles.composerForm}
        onSubmit={(event) => void handleAssistantSubmit(event)}
      >
        {runtimeError ? (
          <StatusChip dotLabel={runtimeError} role="alert" tone="warning">
            {runtimeError}
          </StatusChip>
        ) : null}
        <ComposerBase
          aria-label="Сообщение ассистенту"
          className={drawerStyles.composerInput}
          disabled={isSending}
          onChange={(event) => setAssistantInput(event.target.value)}
          placeholder={placeholder}
          surfaceClassName={drawerStyles.composerSurface}
          trailingActionsClassName={drawerStyles.composerTrailingActions}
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

function LibraryAssistantTurnContent({
  turn,
}: {
  readonly turn: LibraryAssistantTurn;
}): JSX.Element {
  if (turn.role === 'assistant') {
    const toolCall = parseProfileFieldCreateToolCall(turn.content);

    if (toolCall !== null) {
      return (
        <div className={drawerStyles.toolProposal}>
          <p>{toolCall.summary}</p>
          <span>Предложен шаблон атрибута.</span>
        </div>
      );
    }
  }

  return <p>{turn.content}</p>;
}

function buildLibraryAssistantPrompt({
  currentForm,
  existingTemplates,
  mode,
}: {
  readonly currentForm: LibraryTemplateForm;
  readonly existingTemplates: readonly StoryAttributeLibraryTemplate[];
  readonly mode: LibraryAssistantMode;
}): string {
  const modeInstructions =
    mode === 'edit'
      ? [
          'Режим: редактирование существующего шаблона атрибута.',
          'Предлагай JSON как патч текущей формы: указывай только поля, которые нужно изменить.',
          'Не меняй key существующего шаблона: ключ остаётся прежним.',
        ]
      : [
          'Режим: создание нового шаблона атрибута.',
          'Предлагай полный черновик шаблона, включая label, key, fieldType, valueFormat и нужные settings.',
        ];

  return [
    'Ты AI ассистент глобальной библиотеки атрибутов персонажей для интерактивных историй.',
    'Шаблоны библиотеки переиспользуются в проектах как готовые поля профиля персонажа.',
    ...modeInstructions,
    `Если пользователь просит предложить, создать или изменить атрибут, верни только JSON для ${PROFILE_FIELD_CREATE_TOOL_NAME}.`,
    'Не возвращай Markdown-забор, пояснения перед JSON или неподдерживаемые значения.',
    `Формат: {"tool":"${PROFILE_FIELD_CREATE_TOOL_NAME}","summary":"коротко почему","field":{"label":"Боевой стиль","key":"combat_style","fieldType":"select","valueFormat":"enum_one","genderScope":"all","defaultVisibility":"public","description":"...","promptHint":"...","settings":{"options":["Фехтование","Магия"]},"includeInContext":true,"isRequired":false}}.`,
    'fieldType: short_text, tag_list, number, select.',
    'valueFormat для short_text: free_text; для tag_list: compact_tags или sd_visual_tags; для number: number или range; для select: enum_one или enum_many.',
    'genderScope: all для всех персонажей, male только для мужских, female только для женских.',
    'settings для select содержит options; для tag_list содержит separator; для number содержит min, max, step, unit.',
    'defaultVisibility — стартовая видимость атрибута у персонажа: public (виден другим) или private (скрыт, пока не раскроется по сюжету; используй для тайн, секретов, скрытых мотивов). По умолчанию public.',
    'Ключ всегда latin_snake_case, начинается с буквы, без кириллицы.',
    'Уже существующие шаблоны (ключи не повторять при создании):',
    formatExistingTemplates(existingTemplates),
    'Текущий черновик формы:',
    truncatePromptJson(JSON.stringify(currentForm, null, 2)),
  ].join('\n\n');
}

function formatExistingTemplates(templates: readonly StoryAttributeLibraryTemplate[]): string {
  if (templates.length === 0) {
    return 'Шаблонов пока нет.';
  }

  return templates
    .map((template) => {
      const nsfw = template.isNsfw ? ', 18+' : '';

      return `- ${template.key}: ${template.label} (${template.fieldType}, ${template.valueFormat}${nsfw})`;
    })
    .join('\n');
}

function truncatePromptJson(value: string): string {
  if (value.length <= LIBRARY_ASSISTANT_PROMPT_LIMIT) {
    return value;
  }

  return `${value.slice(0, LIBRARY_ASSISTANT_PROMPT_LIMIT)}\n\n[черновик обрезан для системного промпта]`;
}
