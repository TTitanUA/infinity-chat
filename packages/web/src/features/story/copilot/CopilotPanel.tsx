import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type JSX,
} from 'react';
import {
  Bot,
  Check,
  Info,
  Loader2,
  LoaderCircle,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { ComposerBase, IconButton, StatusChip } from '@shared/ui';
import { STORY_COPILOT_DISPATCHER_CHAT_KEY, STORY_COPILOT_EXECUTOR_CHAT_KEY } from '@shared/story-stage-sampling';
import {
  copilotAttributeTemplatePayloadSchema,
  copilotScenePatchPayloadSchema,
  type CopilotProposalDto,
  type CopilotThreadDto,
  type CopilotThreadScope,
} from '@shared/story-copilot';
import { sortMessagesForDisplay } from '@features/chat/chat-message-model';
import {
  buildCopilotThreadOptions,
  copilotTurnIdleState,
  describeCopilotProposal,
  describeCopilotThreadScope,
  reduceCopilotStreamEvent,
  type ChatMessage,
  type CopilotProposalCardModel,
  type CopilotTurnState,
} from './copilot-panel-model';
import {
  selectCopilotPanelPrefill,
  useCopilotPanelController,
  type CopilotPanelPrefill,
} from './copilot-panel-controller';
import styles from './copilot-panel.module.css';

const THREAD_MESSAGE_PAGE_SIZE = 50;
// Подхват хода-сироты (чип task_278201a7): сервер довершает ход после обрыва SSE-клиента
// (ea2a3341), но события завершения летели в оборванный запрос — новая вкладка/повторно открытая
// панель видит assistant-сообщение застрявшим в `streaming` и без поллинга не узнала бы результат
// никогда. Потолок ограничивает поллинг: сообщение, застрявшее навсегда (сервер перезапущен посреди
// хода), не должно крутить спиннер вечно.
const ORPHAN_TURN_POLL_INTERVAL_MS = 4_000;
const ORPHAN_TURN_POLL_LIMIT = 90;
// Стабильные ссылки для «нет активного треда» — литералы [] в useMemo давали бы новый массив на
// каждый рендер и ловили бы react-hooks/exhaustive-deps («could change on every render»).
const EMPTY_MESSAGES: readonly ChatMessage[] = [];
const EMPTY_PROPOSALS: readonly CopilotProposalDto[] = [];

type CopilotPanelProps = {
  readonly projectId: string;
  readonly onClose: () => void;
  // Контекст-осознанность соавтора: снимок текущего роута (surface + открытая сущность/сцена),
  // посчитанный хостом (`CopilotPanelHost`, единственное место с доступом к `useMatches()`) —
  // панель сама роутер не читает, чтобы не тащить router-контекст в юнит-тесты компонента.
  // Новый тред без явного scope в prefill (см. createThread ниже) замораживает именно этот
  // снимок. `undefined` (панель библиотеки/тесты без роута) равносилен фолбэку `{ surface:
  // 'project' }` — без ограничений.
  readonly routeScope?: CopilotThreadScope;
};

/**
 * Overlay-панель соавтора (Ф6): треды-задачи, лента хода с прогрессом диспетчер/операция, карточки
 * типизированных предложений и композер. Смонтирована постоянно в `AppShell` через
 * `CopilotPanelHost` — сама решает, какой тред активен, и слушает `copilot-panel-controller` для
 * точек входа с других экранов (создать/выбрать тред + положить текст в композер).
 */
export function CopilotPanel({ projectId, onClose, routeScope }: CopilotPanelProps): JSX.Element {
  const prefill = useCopilotPanelController(selectCopilotPanelPrefill);
  const consumePrefill = useCopilotPanelController((state) => state.consumePrefill);

  const [threads, setThreads] = useState<readonly CopilotThreadDto[]>([]);
  const [threadsLoadFailed, setThreadsLoadFailed] = useState(false);
  const [threadsInitiallyLoaded, setThreadsInitiallyLoaded] = useState(false);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [isCreatingThread, setIsCreatingThread] = useState(false);
  const [isClosingThread, setIsClosingThread] = useState(false);
  const [isDeletingThread, setIsDeletingThread] = useState(false);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [isStopping, setIsStopping] = useState(false);
  // Сообщения/предложения хранятся вместе с threadId, для которого они загружены — рендер сам
  // решает показывать их или пустой список (loadedThreadId !== activeThreadId), вместо того чтобы
  // эффект сбрасывал их отдельным setState на каждую смену активного треда.
  const [threadContent, setThreadContent] = useState<{
    readonly threadId: string | null;
    readonly messages: readonly ChatMessage[];
    readonly proposals: readonly CopilotProposalDto[];
  }>({ threadId: null, messages: EMPTY_MESSAGES, proposals: EMPTY_PROPOSALS });
  const messages = useMemo(
    () => (threadContent.threadId === activeThreadId ? threadContent.messages : EMPTY_MESSAGES),
    [threadContent, activeThreadId],
  );
  const proposals = useMemo(
    () => (threadContent.threadId === activeThreadId ? threadContent.proposals : EMPTY_PROPOSALS),
    [threadContent, activeThreadId],
  );
  const [entityLabelById, setEntityLabelById] = useState<ReadonlyMap<string, string>>(new Map());
  // Токен перезагрузки карты id→label: применённое предложение (entity.create) добавляет сущность,
  // на которую могут ссылаться связи ДРУГИХ карточек — без перезагрузки их цель показалась бы сырым
  // UUID (карта грузится один раз при монтировании).
  const [entityLabelReloadToken, setEntityLabelReloadToken] = useState(0);
  const [turnState, setTurnState] = useState<CopilotTurnState>(copilotTurnIdleState);
  const [draft, setDraft] = useState('');
  const [operationError, setOperationError] = useState<string | null>(null);
  const [proposalActionId, setProposalActionId] = useState<string | null>(null);
  const [modelFooter, setModelFooter] = useState<string | null>(null);
  const prefillHandledRef = useRef<CopilotPanelPrefill | null>(null);

  // Ход привязан к треду, для которого был запущен — при смене активного треда его прогресс/ошибка
  // больше не относятся к тому, что сейчас на экране. Сброс — паттерн React «adjust state during
  // rendering» (сравнение с предыдущим отрендеренным значением), а не useEffect: правило хуков
  // запрещает безусловный synchronous setState в теле эффекта, а здесь буквально нужно «поправить
  // состояние во время рендера, когда prop изменился» — ровно тот случай, для которого паттерн
  // предназначен (см. react.dev/reference/react/useState#storing-information-from-previous-renders).
  const [turnStateThreadId, setTurnStateThreadId] = useState<string | null>(null);
  // Счётчик тиков поллинга хода-сироты (см. эффект ниже) — сбрасывается вместе с turnState при
  // смене треда: потолок считается на тред, а не на всю жизнь панели.
  const [orphanPollTick, setOrphanPollTick] = useState(0);
  if (turnStateThreadId !== activeThreadId) {
    setTurnStateThreadId(activeThreadId);
    setTurnState(copilotTurnIdleState);
    setOrphanPollTick(0);
    // Подтверждение удаления и in-flight-флаги ретрая/стопа привязаны к КОНКРЕТНОМУ треду — смена
    // активного треда их сбрасывает. Иначе фоновый ретрай на треде A (regenerateTurn резолвится лишь
    // по завершении хода) держал бы isRetrying=true и прятал кнопку «Повторить» на других idle-тредах.
    setIsConfirmingDelete(false);
    setIsRetrying(false);
    setIsStopping(false);
  }

  const activeThread = threads.find((thread) => thread.id === activeThreadId) ?? null;
  const isArchivedThread = activeThread?.status === 'archived';
  const isRunning = turnState.phase === 'running';
  // Ход-сирота: assistant-сообщение треда застряло в `streaming`, а живого стрима из этой панели
  // нет (turnState не running) — ход был запущен из закрытой вкладки/до ремоунта панели и
  // продолжается на сервере. Его стрим-события этой панели недоступны (onStreamEvent — fan-out
  // кадров СВОЕГО fetch-запроса), результат подхватывается перечитыванием треда.
  const hasOrphanTurn =
    turnState.phase !== 'running' &&
    messages.some((message) => message.role === 'assistant' && message.status === 'streaming');
  const isOrphanTurnActive = hasOrphanTurn && orphanPollTick < ORPHAN_TURN_POLL_LIMIT;

  // Последнее завершённое assistant-сообщение — цель ретрая (перегенерации на месте). Ретрай
  // доступен, только когда тред не занят (нет своего running-хода/сироты) и не архивирован.
  const lastAssistantMessage = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];

      if (message && message.role === 'assistant') {
        return message;
      }
    }

    return null;
  }, [messages]);
  const canRetryLastTurn =
    lastAssistantMessage !== null &&
    lastAssistantMessage.status !== 'streaming' &&
    !isRunning &&
    !isOrphanTurnActive &&
    !isArchivedThread &&
    !isRetrying;

  // reduceCopilotStreamEvent нужна текущая лента на момент события — ref держит её без пересоздания
  // подписки onStreamEvent при каждом изменении messages (иначе тред переподписывался бы на
  // каждый рендер и рисковал потерять кадр между unsubscribe/subscribe). Присвоение — в отдельном
  // эффекте, не в теле рендера (мутировать реф во время рендера запрещено правилами хуков).
  const messagesRef = useRef(messages);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const loadThreads = useCallback(async (): Promise<readonly CopilotThreadDto[]> => {
    try {
      const loaded = await window.infinity.copilot.listThreads({ projectId });
      setThreads(loaded);
      setThreadsLoadFailed(false);
      return loaded;
    } catch {
      setThreadsLoadFailed(true);
      return [];
    }
  }, [projectId]);

  // Список тредов — при открытии панели и при смене проекта (панель у каждого story-проекта своя).
  useEffect(() => {
    let cancelled = false;

    async function initial(): Promise<void> {
      const loaded = await loadThreads();

      if (cancelled) {
        return;
      }

      setActiveThreadId((current) => {
        if (current !== null && loaded.some((thread) => thread.id === current)) {
          return current;
        }

        return loaded.find((thread) => thread.status === 'active')?.id ?? loaded[0]?.id ?? null;
      });
      setThreadsInitiallyLoaded(true);
    }

    void initial();

    return () => {
      cancelled = true;
    };
  }, [loadThreads]);

  // Карта id→label всех сущностей проекта — для строк изменений предложений (связи, участники сцены).
  useEffect(() => {
    let cancelled = false;

    async function loadEntities(): Promise<void> {
      try {
        const entities = await window.infinity.storyCodex.listEntities({ projectId });

        if (!cancelled) {
          // Отображаемое имя — как в вики-карточке (story-entity-wiki-model): предпочитаем name
          // («Элидас»), label — фолбэк (общий лейбл вроде «Протагонист»), чтобы «Контекст: Карточка
          // «…»» и карточки предложений показывали то же имя, что и шапка карточки сущности.
          setEntityLabelById(
            new Map(entities.map((entity) => [entity.id, entity.name?.trim() || entity.label])),
          );
        }
      } catch {
        // Карта — только для читаемости заголовков карточек, отсутствие данных не блокирует панель.
      }
    }

    void loadEntities();

    return () => {
      cancelled = true;
    };
  }, [projectId, entityLabelReloadToken]);

  // Строка модели в футере — не блокирует рендер панели, подгружается в фоне после монтирования.
  useEffect(() => {
    let cancelled = false;

    async function loadModelFooter(): Promise<void> {
      const [dispatcherLabel, executorLabel] = await Promise.all([
        resolveCopilotChatModelLabel(projectId, STORY_COPILOT_DISPATCHER_CHAT_KEY),
        resolveCopilotChatModelLabel(projectId, STORY_COPILOT_EXECUTOR_CHAT_KEY),
      ]);

      if (!cancelled) {
        setModelFooter(`Диспетчер: ${dispatcherLabel} · Исполнитель: ${executorLabel}`);
      }
    }

    void loadModelFooter();

    return () => {
      cancelled = true;
    };
  }, [projectId]);

  // Сообщения и предложения активного треда — при activeThreadId === null загрузку не запускаем,
  // derived messages/proposals (см. объявление threadContent выше) сами покажут пустой список,
  // потому что ни один загруженный threadId никогда не равен null.
  useEffect(() => {
    if (activeThreadId === null) {
      return undefined;
    }

    let cancelled = false;
    const threadId = activeThreadId;

    async function loadThreadContent(): Promise<void> {
      try {
        const [threadMessages, threadProposals] = await Promise.all([
          window.infinity.messages.listRecent({
            sessionId: threadId,
            limit: THREAD_MESSAGE_PAGE_SIZE,
          }),
          window.infinity.copilot.listProposals({ projectId, threadSessionId: threadId }),
        ]);

        if (cancelled) {
          return;
        }

        setThreadContent({
          threadId,
          messages: sortMessagesForDisplay(threadMessages),
          proposals: threadProposals,
        });
      } catch {
        if (!cancelled) {
          setOperationError('Не удалось загрузить тред соавтора.');
        }
      }
    }

    void loadThreadContent();

    return () => {
      cancelled = true;
    };
  }, [activeThreadId, projectId]);

  // Стрим хода: редьюсер игнорирует события чужого runId/сессии сам, дальше — просто применяем.
  useEffect(() => {
    return window.infinity.copilot.onStreamEvent((event) => {
      const threadId = activeThreadId;

      if (event.projectId !== projectId || event.sessionId !== threadId || threadId === null) {
        return;
      }

      setTurnState((currentTurnState) => {
        const result = reduceCopilotStreamEvent(currentTurnState, messagesRef.current, event);

        if (result.messages) {
          const nextMessages = result.messages;
          setThreadContent((current) => ({ ...current, threadId, messages: nextMessages }));
        }

        if (result.refreshProposals) {
          void window.infinity.copilot
            .listProposals({ projectId, threadSessionId: threadId })
            .then((nextProposals) => {
              setThreadContent((current) => ({ ...current, threadId, proposals: nextProposals }));
            })
            .catch(() => undefined);
        }

        return result.state;
      });
    });
  }, [projectId, activeThreadId]);

  // Поллинг хода-сироты: раз в интервал перечитываем тред целиком (сообщения + предложения), пока
  // streaming-сообщение не станет complete/error или не упрёмся в потолок. Цикл держится на
  // orphanPollTick в deps: каждый тик (успешный или упавший — сеть могла мигнуть) перезапускает
  // эффект, а исчезновение сироты из свежих сообщений гасит его само собой через hasOrphanTurn.
  useEffect(() => {
    if (!isOrphanTurnActive || activeThreadId === null) {
      return undefined;
    }

    let cancelled = false;
    const threadId = activeThreadId;
    const timer = window.setTimeout(async () => {
      try {
        const [threadMessages, threadProposals] = await Promise.all([
          window.infinity.messages.listRecent({
            sessionId: threadId,
            limit: THREAD_MESSAGE_PAGE_SIZE,
          }),
          window.infinity.copilot.listProposals({ projectId, threadSessionId: threadId }),
        ]);

        if (cancelled) {
          return;
        }

        setThreadContent({
          threadId,
          messages: sortMessagesForDisplay(threadMessages),
          proposals: threadProposals,
        });
      } catch {
        // Перечитать не удалось — следующий тик попробует снова.
      } finally {
        if (!cancelled) {
          setOrphanPollTick((tick) => tick + 1);
        }
      }
    }, ORPHAN_TURN_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isOrphanTurnActive, activeThreadId, projectId, orphanPollTick]);

  const createThread = useCallback(
    async (input?: { readonly title?: string; readonly scope?: CopilotPanelPrefill['scope'] }) => {
      setIsCreatingThread(true);
      setOperationError(null);

      // Контекст-осознанность: явный scope точки входа (напр. «Обсудить с соавтором» карточки
      // сущности) ПЕРЕКРЫВАЕТ вычисленный из текущего роута — иначе кнопка на вики персонажа не
      // смогла бы завести тред со scope конкретной сущности, если бы роут почему-то не совпадал.
      // Без явного override — снимок текущего роута (routeScope), иначе фолбэк на 'project' (без
      // ограничений) — тот же дефолт, что и на сервере (copilotThreadScopeSchema).
      const scope = input?.scope ?? routeScope;

      try {
        const created = await window.infinity.copilot.createThread({
          projectId,
          ...(input?.title ? { title: input.title } : {}),
          ...(scope ? { scope } : {}),
        });

        setThreads((current) => [created, ...current]);
        setActiveThreadId(created.id);
        return created;
      } catch {
        setOperationError('Не удалось создать тред соавтора.');
        return null;
      } finally {
        setIsCreatingThread(false);
      }
    },
    [projectId, routeScope],
  );

  // Ф8: общий хвост отправки — тот же код, что использовал handleSubmit ниже, вынесен сюда, чтобы
  // autoSend-prefill (эффект ниже) мог запустить тот же ход программно, без композера и submit-
  // события формы. useCallback — функция используется как зависимость эффекта (createThread выше —
  // тот же паттерн).
  const sendTurnMessage = useCallback(
    async (threadId: string, content: string): Promise<void> => {
      setDraft('');
      setOperationError(null);

      try {
        await window.infinity.copilot.sendTurn({ projectId, threadSessionId: threadId, content });
      } catch {
        setOperationError('Не удалось отправить сообщение соавтору.');
      }
    },
    [projectId],
  );

  // Точки входа с других экранов: положить prompt в композер, при scope — завести отдельный тред
  // с заголовком «Обсудить: …», без scope — использовать текущий активный тред (или завести новый,
  // если активного нет). Ф8: autoSend (симпл-старт мастера) вместо композера СРАЗУ отправляет
  // prompt существующим путём sendTurnMessage — и, если дан threadTitle, ВСЕГДА заводит новый
  // тред (не сливается в уже открытый активный, даже если такой есть). Каждый prefill
  // обрабатывается ровно один раз (ref, не стейт — иначе повторный рендер после consumePrefill()
  // до применения снёс бы ещё не использованный prefill). Ветка без scope/autoSend+threadTitle
  // ждёт первой загрузки списка тредов (threadsInitiallyLoaded) — иначе на самом первом рендере
  // activeThread ещё пуст (треды летят асинхронно) и код завёл бы лишний тред, даже если активный
  // уже есть и просто не успел подгрузиться.
  useEffect(() => {
    if (prefill === null || prefill === prefillHandledRef.current) {
      return;
    }

    const forcesNewThread = Boolean(prefill.scope) || Boolean(prefill.autoSend && prefill.threadTitle);

    if (!forcesNewThread && !threadsInitiallyLoaded) {
      return;
    }

    prefillHandledRef.current = prefill;

    async function applyPrefill(): Promise<void> {
      if (prefill === null) {
        return;
      }

      let threadId = activeThreadId;

      if (prefill.scope) {
        const created = await createThread({
          ...(prefill.threadTitle ? { title: prefill.threadTitle } : {}),
          scope: prefill.scope,
        });
        threadId = created?.id ?? threadId;
      } else if (prefill.autoSend && prefill.threadTitle) {
        // Ф8: симпл-старт всегда даёт threadTitle «Черновик из идеи» — новый тред гарантированно
        // не смешивается с уже открытым (пользовательским) активным тредом.
        const created = await createThread({ title: prefill.threadTitle });
        threadId = created?.id ?? threadId;
      } else if (activeThread === null || activeThread.status === 'archived') {
        const created = await createThread();
        threadId = created?.id ?? threadId;
      }

      if (prefill.prompt) {
        if (prefill.autoSend && threadId !== null) {
          await sendTurnMessage(threadId, prefill.prompt);
        } else {
          setDraft(prefill.prompt);
        }
      }

      consumePrefill();
    }

    void applyPrefill();
    // activeThread намеренно не в зависимостях: prefill обрабатывается на актуальном значении
    // из замыкания в момент его появления, повторные ре-рендеры от смены треда не должны запускать
    // обработку заново — это делает prefillHandledRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill, consumePrefill, createThread, sendTurnMessage, threadsInitiallyLoaded]);

  async function handleCloseThread(): Promise<void> {
    if (activeThreadId === null) {
      return;
    }

    setIsClosingThread(true);
    setOperationError(null);

    try {
      const closed = await window.infinity.copilot.closeThread({
        projectId,
        threadSessionId: activeThreadId,
      });

      setThreads((current) => current.map((thread) => (thread.id === closed.id ? closed : thread)));
    } catch {
      setOperationError('Не удалось закрыть тред — попробуйте ещё раз.');
    } finally {
      setIsClosingThread(false);
    }
  }

  async function handleDeleteThread(): Promise<void> {
    if (activeThreadId === null) {
      return;
    }

    const deletedThreadId = activeThreadId;
    setIsDeletingThread(true);
    setOperationError(null);

    try {
      await window.infinity.copilot.deleteThread({ projectId, threadSessionId: deletedThreadId });

      const remaining = threads.filter((thread) => thread.id !== deletedThreadId);
      setThreads(remaining);
      // На место удалённого — первый активный тред (или любой оставшийся, или ничего).
      setActiveThreadId(
        remaining.find((thread) => thread.status === 'active')?.id ?? remaining[0]?.id ?? null,
      );
      setIsConfirmingDelete(false);
    } catch {
      setOperationError('Не удалось удалить тред — попробуйте ещё раз.');
    } finally {
      setIsDeletingThread(false);
    }
  }

  // Ручной ретрай: перегенерация последнего хода на месте (тот же поток стрим-событий, что и
  // sendTurn — редьюсер сам подхватит started/progress/completed по новому runId).
  async function handleRetryLastTurn(): Promise<void> {
    if (activeThreadId === null || lastAssistantMessage === null) {
      return;
    }

    const threadId = activeThreadId;
    setOperationError(null);
    setIsRetrying(true);

    try {
      await window.infinity.copilot.regenerateTurn({
        projectId,
        threadSessionId: threadId,
        assistantMessageId: lastAssistantMessage.id,
      });

      // Ретрай сносит НЕпринятые предложения прошлого прохода. Если новый ход — «reply» без
      // предложений, событие `completed` не тянет refreshProposals (proposalIds пуст), и старые
      // карточки зависли бы в UI. Перечитываем список безусловно.
      const nextProposals = await window.infinity.copilot.listProposals({
        projectId,
        threadSessionId: threadId,
      });
      setThreadContent((current) =>
        current.threadId === threadId ? { ...current, proposals: nextProposals } : current,
      );
    } catch {
      setOperationError('Не удалось повторить ход соавтора.');
    } finally {
      setIsRetrying(false);
    }
  }

  // Остановка выполняющегося хода: сервер обрывает LLM-вызов, ход завершается стрим-событием
  // `completed` с сообщением «Ход остановлен.» (turnState вернётся в idle сам).
  async function handleStopTurn(): Promise<void> {
    if (activeThreadId === null) {
      return;
    }

    setIsStopping(true);

    try {
      await window.infinity.copilot.cancelTurn({ projectId, threadSessionId: activeThreadId });
    } catch {
      // Best-effort: даже если запрос отмены не дошёл, ход завершится обычным событием потока.
    } finally {
      setIsStopping(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const content = draft.trim();

    // Сирота блокирует отправку так же, как собственный running-ход: тред занят ходом на сервере,
    // параллельный второй ход в тот же тред спутал бы историю обоим.
    if (content.length === 0 || isRunning || isOrphanTurnActive || isArchivedThread) {
      return;
    }

    let threadId = activeThreadId;

    if (threadId === null) {
      const created = await createThread();

      if (created === null) {
        return;
      }

      threadId = created.id;
    }

    await sendTurnMessage(threadId, content);
  }

  function updateProposal(
    proposalId: string,
    updater: (proposal: CopilotProposalDto) => CopilotProposalDto,
  ): void {
    setThreadContent((current) => ({
      ...current,
      proposals: current.proposals.map((item) => (item.id === proposalId ? updater(item) : item)),
    }));
  }

  // Самолечение устаревшей карточки: действие (принять/отклонить) могло упасть, потому что
  // предложения уже нет на сервере — перегенерация снесла непринятые предложения прошлого прохода,
  // тред удалён в другой вкладке, БД пересобрана под живым UI. `listProposals` фильтрует по
  // (projectId, threadId), поэтому показанное предложение по построению принадлежит текущему треду:
  // единственная причина «не найдено» при действии — оно исчезло. Перечитываем список; если цели
  // больше нет среди pending — она де-факто разрешена, тихо синхронизируем список (карточка уходит
  // сама), без пугающей ошибки. Возвращаем true, если удалось так «залечить». false — цель всё ещё
  // pending на сервере (реальная ошибка действия) или список не перечитался (сеть) → показать ошибку.
  async function resolveStaleProposal(proposalId: string): Promise<boolean> {
    const threadId = activeThreadId;

    if (threadId === null) {
      return false;
    }

    try {
      const fresh = await window.infinity.copilot.listProposals({
        projectId,
        threadSessionId: threadId,
      });

      if (fresh.some((item) => item.id === proposalId && item.status === 'pending')) {
        return false;
      }

      setThreadContent((current) =>
        current.threadId === threadId ? { ...current, proposals: fresh } : current,
      );
      return true;
    } catch {
      return false;
    }
  }

  async function handleApplyProposal(proposalId: string): Promise<void> {
    setProposalActionId(proposalId);

    try {
      // scene.patch «Принять заполняет форму»: если правка предложена в контексте ОТКРЫТОЙ формы
      // этой сцены (openSceneId совпадает с целевой сценой) — не пишем в БД, а вливаем правку в
      // локальный черновик формы; автор проверит и сохранит. Иначе (сцена не открыта / батч) —
      // прежний путь: apply пишет в БД. Решаем ДО вызова apply по локальному предложению.
      const target = proposals.find((item) => item.id === proposalId);
      const parsedScenePatch =
        target?.kind === 'scene.patch'
          ? copilotScenePatchPayloadSchema.safeParse(target.payload)
          : null;
      const fillFormScenePatch =
        parsedScenePatch?.success &&
        useCopilotPanelController.getState().openSceneId === parsedScenePatch.data.sceneSessionId
          ? parsedScenePatch.data
          : null;

      const { proposal } = await window.infinity.copilot.applyProposal({
        projectId,
        proposalId,
        ...(fillFormScenePatch ? { fillForm: true } : {}),
      });
      updateProposal(proposalId, () => proposal);

      if (fillFormScenePatch) {
        // Правку заберёт открытая форма сцены (StorySceneScreen) и вольёт в черновик; в БД ничего
        // не ушло, поэтому notifyProposalApplied не зовём.
        useCopilotPanelController.getState().stageScenePatch(fillFormScenePatch);
      } else if (proposal.kind === 'attribute-template.create') {
        // attribute-template.create — особый случай (направление «Принять заполняет форму»): apply
        // на сервере больше не пишет шаблон в БД, а лишь помечает предложение принятым. Реальные
        // данные для экрана библиотеки — сам черновик из payload'а; кладём его в staged-слот
        // контроллера, экран (StoryAttributeLibraryTemplateScreen) заберёт и подставит в форму.
        // notifyProposalApplied здесь НЕ зовём — экран не должен перечитывать список шаблонов, в БД
        // ничего не появилось.
        const parsed = copilotAttributeTemplatePayloadSchema.safeParse(proposal.payload);

        if (parsed.success) {
          useCopilotPanelController.getState().stageLibraryTemplateDraft(parsed.data.template);
        }
      } else {
        // Экран за панелью (библиотека, вики) не связан с ней деревом — без оповещения он
        // показывает старьё до F5, и «Принять» выглядит как «ничего не произошло».
        useCopilotPanelController.getState().notifyProposalApplied(proposal.kind);
        // Новая/изменённая сущность могла стать целью связей в других карточках — освежаем карту
        // id→label, чтобы там показался лейбл, а не сырой UUID.
        if (proposal.kind === 'entity.create' || proposal.kind === 'entity.patch') {
          setEntityLabelReloadToken((token) => token + 1);
        }
      }
    } catch {
      if (!(await resolveStaleProposal(proposalId))) {
        updateProposal(proposalId, (item) => ({
          ...item,
          error: 'Не удалось применить предложение.',
        }));
      }
    } finally {
      setProposalActionId(null);
    }
  }

  async function handleRejectProposal(proposalId: string): Promise<void> {
    setProposalActionId(proposalId);

    try {
      const rejected = await window.infinity.copilot.rejectProposal({ projectId, proposalId });
      updateProposal(proposalId, () => rejected);
    } catch {
      if (!(await resolveStaleProposal(proposalId))) {
        updateProposal(proposalId, (item) => ({
          ...item,
          error: 'Не удалось отклонить предложение.',
        }));
      }
    } finally {
      setProposalActionId(null);
    }
  }

  const threadOptions = useMemo(() => buildCopilotThreadOptions(threads), [threads]);
  const activeThreadScopeLabel = useMemo(
    () => describeCopilotThreadScope(activeThread?.scope ?? null, entityLabelById),
    [activeThread, entityLabelById],
  );
  // В секции живут ТОЛЬКО pending-предложения: с решёнными (принято/отклонено) делать больше
  // нечего, поэтому после действия карточка просто исчезает — история и так есть в ленте треда.
  const pendingCards = useMemo(
    () =>
      proposals
        .filter((proposal) => proposal.status === 'pending')
        .map((proposal) => describeCopilotProposal(proposal, entityLabelById)),
    [proposals, entityLabelById],
  );
  const pendingProposalCount = pendingCards.length;

  return (
    <aside aria-label="Соавтор" className={styles.panel}>
      <header className={styles.header}>
        <div className={styles.headerTop}>
          <h2 className={styles.headerTitle}>
            <Sparkles aria-hidden size={16} />
            Соавтор
          </h2>
          <div className={styles.headerActions}>
            <IconButton
              disabled={isCreatingThread}
              label="Новый тред"
              onClick={() => void createThread()}
            >
              <Plus aria-hidden size={16} />
            </IconButton>
            {activeThread !== null && activeThread.status === 'active' ? (
              <IconButton disabled={isClosingThread} label="Закрыть тред" onClick={() => void handleCloseThread()}>
                {isClosingThread ? <Loader2 aria-hidden className={styles.progressStepActive} size={16} /> : <Check aria-hidden size={16} />}
              </IconButton>
            ) : null}
            {activeThread !== null ? (
              <IconButton
                disabled={isDeletingThread}
                label="Удалить тред"
                onClick={() => setIsConfirmingDelete((current) => !current)}
                tone="danger"
              >
                <Trash2 aria-hidden size={16} />
              </IconButton>
            ) : null}
            <IconButton label="Свернуть панель соавтора" onClick={onClose}>
              <X aria-hidden size={17} />
            </IconButton>
          </div>
        </div>
        <div className={styles.threadRow}>
          <select
            aria-label="Тред соавтора"
            className={styles.threadSelect}
            disabled={threadOptions.length === 0}
            onChange={(event) => setActiveThreadId(event.currentTarget.value || null)}
            value={activeThreadId ?? ''}
          >
            {threadOptions.length === 0 ? <option value="">Нет тредов</option> : null}
            {threadOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        {activeThreadScopeLabel !== null ? (
          <p className={styles.threadScope}>Контекст: {activeThreadScopeLabel}</p>
        ) : null}
        {threadsLoadFailed ? (
          <StatusChip dotLabel="Ошибка соавтора" tone="danger">
            Не удалось загрузить треды соавтора.
          </StatusChip>
        ) : null}
      </header>

      {isConfirmingDelete && activeThread !== null ? (
        <div className={styles.deleteConfirm} role="alertdialog" aria-label="Удаление треда">
          <p className={styles.deleteConfirmText}>
            Удалить тред «{activeThread.title}»? Сообщения и предложения будут удалены безвозвратно.
            Уже применённые к миру правки останутся.
          </p>
          <div className={styles.deleteConfirmActions}>
            <IconButton
              disabled={isDeletingThread}
              label="Отмена"
              onClick={() => setIsConfirmingDelete(false)}
            >
              <X aria-hidden size={15} />
            </IconButton>
            <IconButton
              disabled={isDeletingThread}
              label="Удалить безвозвратно"
              onClick={() => void handleDeleteThread()}
              tone="danger"
            >
              {isDeletingThread ? (
                <Loader2 aria-hidden className={styles.progressStepActive} size={15} />
              ) : (
                <Trash2 aria-hidden size={15} />
              )}
            </IconButton>
          </div>
        </div>
      ) : null}

      {isArchivedThread && activeThread?.closedSummary ? (
        <p className={styles.closedBanner}>
          <Info aria-hidden size={15} />
          {activeThread.closedSummary}
        </p>
      ) : null}

      <div className={styles.body}>
        {messages.length === 0 && turnState.phase === 'idle' ? (
          <p className={styles.emptyState}>
            Задайте вопрос или поручите операцию — соавтор предложит правки на подтверждение.
          </p>
        ) : null}

        {messages.map((message) => (
          <article
            className={`${styles.message} ${message.role === 'user' ? styles.messageUser : styles.messageAssistant}`}
            key={message.id}
          >
            <p className={styles.messageAuthor}>{message.role === 'user' ? 'Автор' : 'Соавтор'}</p>
            <p className={styles.messageText}>{message.content}</p>
          </article>
        ))}

        {turnState.phase === 'running' ? (
          <div className={styles.progressBlock} role="status">
            {turnState.progress.length === 0 ? (
              <span className={styles.progressStep}>
                <LoaderCircle aria-hidden className={styles.progressStepActive} size={14} />
                Запускаю ход…
              </span>
            ) : (
              turnState.progress.map((step, index) => {
                const isLast = index === turnState.progress.length - 1;
                return (
                  <span
                    className={isLast ? `${styles.progressStep} ${styles.progressStepActive}` : styles.progressStep}
                    key={`${step.step}-${index}`}
                  >
                    <LoaderCircle aria-hidden size={14} />
                    {step.label}
                  </span>
                );
              })
            )}
          </div>
        ) : null}

        {isRunning ? (
          <button
            className={`${styles.retryButton} ${styles.stopButton}`}
            disabled={isStopping}
            onClick={() => void handleStopTurn()}
            type="button"
          >
            <Square aria-hidden size={14} />
            {isStopping ? 'Останавливаю…' : 'Остановить ход'}
          </button>
        ) : null}

        {isOrphanTurnActive ? (
          <div className={styles.progressBlock} role="status">
            <span className={`${styles.progressStep} ${styles.progressStepActive}`}>
              <LoaderCircle aria-hidden size={14} />
              Ход продолжается на сервере — результат появится здесь.
            </span>
          </div>
        ) : null}

        {hasOrphanTurn && !isOrphanTurnActive ? (
          <StatusChip dotLabel="Ход завис" tone="warning">
            Ход так и не завершился — возможно, сервер перезапускался. Откройте тред позже.
          </StatusChip>
        ) : null}

        {turnState.phase === 'failed' ? (
          <StatusChip className={styles.turnError} dotLabel="Ход не удался" tone="danger">
            {turnState.message}
          </StatusChip>
        ) : null}

        {operationError ? (
          <StatusChip dotLabel="Ошибка" tone="danger">
            {operationError}
          </StatusChip>
        ) : null}

        {canRetryLastTurn ? (
          <button
            className={styles.retryButton}
            disabled={isRetrying}
            onClick={() => void handleRetryLastTurn()}
            type="button"
          >
            <RotateCcw aria-hidden size={14} />
            Повторить последний ход
          </button>
        ) : null}
      </div>

      {pendingCards.length > 0 ? (
        <div className={styles.proposals}>
          <p className={styles.proposalsTitle}>Предложения ({pendingProposalCount})</p>
          {pendingCards.map((card) => (
            <ProposalCard
              card={card}
              isBusy={proposalActionId === card.id}
              key={card.id}
              onApply={() => void handleApplyProposal(card.id)}
              onReject={() => void handleRejectProposal(card.id)}
            />
          ))}
        </div>
      ) : null}

      <footer className={styles.footer}>
        {modelFooter ? (
          <span className={styles.footerModel}>
            <Bot aria-hidden size={12} />
            {modelFooter}
          </span>
        ) : null}
      </footer>

      <form className={styles.composer} onSubmit={(event) => void handleSubmit(event)}>
        <ComposerBase
          aria-label="Сообщение соавтору"
          surfaceClassName={styles.composerSurface}
          disabled={isRunning || isOrphanTurnActive || isArchivedThread}
          onChange={(event) => setDraft(event.currentTarget.value)}
          placeholder={isArchivedThread ? 'Тред закрыт — только просмотр.' : 'Спросить, поручить, обсудить…'}
          rows={2}
          trailingActions={
            <IconButton
              disabled={draft.trim().length === 0 || isRunning || isOrphanTurnActive || isArchivedThread}
              label="Отправить"
              type="submit"
            >
              {isRunning || isOrphanTurnActive ? (
                <Loader2 aria-hidden className={styles.progressStepActive} size={16} />
              ) : (
                <Sparkles aria-hidden size={16} />
              )}
            </IconButton>
          }
          value={draft}
        />
      </form>
    </aside>
  );
}

function ProposalCard({
  card,
  isBusy,
  onApply,
  onReject,
}: {
  readonly card: CopilotProposalCardModel;
  readonly isBusy: boolean;
  readonly onApply: () => void;
  readonly onReject: () => void;
}): JSX.Element {
  const isResolved = card.status !== 'pending';

  return (
    <article className={isResolved ? `${styles.proposalCard} ${styles.proposalCardResolved}` : styles.proposalCard}>
      <div className={styles.proposalHead}>
        <div className={styles.proposalHeadText}>
          <p className={styles.proposalKind}>{card.kindLabel}</p>
          <p className={styles.proposalTitle}>{card.title}</p>
        </div>
        {isResolved ? (
          <StatusChip
            dotLabel={card.status === 'accepted' ? 'Принято' : 'Отклонено'}
            tone={card.status === 'accepted' ? 'success' : 'warning'}
          >
            {card.status === 'accepted' ? 'Принято' : 'Отклонено'}
          </StatusChip>
        ) : null}
      </div>
      {card.lines.length > 0 ? (
        <ul className={styles.proposalLines}>
          {card.lines.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      ) : null}
      {card.error ? <p className={styles.proposalError}>{card.error}</p> : null}
      {!isResolved ? (
        <div className={styles.proposalActions}>
          <IconButton disabled={isBusy} label="Отклонить" onClick={onReject} tone="danger">
            <X aria-hidden size={15} />
          </IconButton>
          <IconButton disabled={isBusy} label="Принять" onClick={onApply}>
            {isBusy ? <Loader2 aria-hidden className={styles.progressStepActive} size={15} /> : <Check aria-hidden size={15} />}
          </IconButton>
        </div>
      ) : null}
    </article>
  );
}

async function resolveCopilotChatModelLabel(
  projectId: string,
  chatKey: 'copilot-dispatcher' | 'copilot-executor',
): Promise<string> {
  try {
    // listSettings — НЕ мутирующее чтение (в отличие от getSettings, чей сервисный слой
    // auto-создаёт персистентную строку, засеянную моделью проекта, и тем самым пиннит стадию
    // соавтора мимо воли автора). Футер должен только читать, не создавать привязку.
    const rows = await window.infinity.projectAiChats.listSettings({ projectId });
    const settings = rows.find((row) => row.chatKey === chatKey) ?? null;

    if (settings === null || settings.providerId === null || settings.chatModelId === null) {
      return 'модель по умолчанию';
    }

    const selections = await window.infinity.models.getProviderSelections({
      providerId: settings.providerId,
    });
    const model = selections.selectedModels.find((candidate) => candidate.id === settings.chatModelId);

    return model?.displayName || model?.name || 'модель по умолчанию';
  } catch {
    return 'модель по умолчанию';
  }
}
