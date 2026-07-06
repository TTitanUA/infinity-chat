import { useEffect, useRef, useState, type JSX } from 'react';
import { useMatches } from '@tanstack/react-router';
import { Sparkles, X } from 'lucide-react';
import { IconButton, StatusChip } from '@shared/ui';
import type { IpcResponse } from '@shared/ipc';
import { CopilotPanel } from './CopilotPanel';
import { resolveCopilotThreadScopeFromMatches } from './copilot-scope-from-route';
import { selectCopilotPanelOpen, useCopilotPanelController } from './copilot-panel-controller';
import styles from './copilot-panel.module.css';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;

const COPILOT_PANEL_OPEN_STORAGE_KEY = 'copilot-panel-open';
const LIBRARY_ROUTE_PREFIX = '/library';

/** Состояние резолва скрытого служебного проекта-контейнера соавтора библиотеки (см.
 * copilot-service.ts ensureLibraryScope, @shared/story-copilot.ts COPILOT_LIBRARY_SYSTEM_ROLE).
 * `idle` — ещё не запрашивали (до первого открытия панели на library-маршруте); `loading` — канал в
 * полёте; `loaded` — есть `projectId`, панель может рендериться как обычно; `error` — канал упал,
 * показываем плашку с retry (кнопка зовёт startEnsureLibraryScope() напрямую, см. ниже). */
type LibraryScopeState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'loaded'; readonly projectId: string }
  | { readonly status: 'error' };

const LIBRARY_SCOPE_IDLE: LibraryScopeState = { status: 'idle' };

/**
 * Точка монтирования панели соавтора (Ф6) — смонтирован один раз в `AppShell`, рядом с `Outlet`, а
 * не внутри конкретного экрана: story-экраны не делят общий layout, поэтому панель живёт выше их
 * всех и сама решает, показывать ли себя. `projectId` вытаскивается из активного маршрута через
 * `useMatches()` — все `/projects/$projectId/...` маршруты называют параметр одинаково, так что
 * достаточно найти любой матч, где он есть (берём самый глубокий/специфичный — последний в списке).
 *
 * Библиотечные маршруты (`/library*`, см. `routePaths.ts`) не несут `projectId` в URL вовсе —
 * библиотека глобальная, а не проектная. Пикер проектов (Ф6.x) был СНЕСЁН по жёсткому фидбеку
 * пользователя («Какие нах проекты, это БИБЛИОТЕКА!!!») — вместо него на этих маршрутах панель
 * лениво (при первом открытии) резолвит СКРЫТЫЙ служебный проект-контейнер через
 * `copilot:ensureLibraryScope` и монтирует обычную `CopilotPanel` с его `projectId`. Пользователь
 * никогда не видит и не выбирает этот проект — он не в `projects:list` (сервер фильтрует),
 * `CopilotPanel` не показывает никакого «имени проекта» в заголовке.
 */
export function CopilotPanelHost(): JSX.Element | null {
  const matches = useMatches();
  const routeProjectId = resolveProjectIdFromMatches(matches);
  const isLibraryRoute = isLibraryRouteActive(matches);
  // Контекст-осознанность соавтора: снимок текущего роута для НОВОГО треда (см.
  // `resolveCopilotThreadScopeFromMatches` — единственное место, знающее маппинг путь→scope).
  // Пересчитывается на каждый рендер хоста (дешёвая чистая функция от уже вычисленных matches),
  // а не мемоизируется — «заморозка» происходит на стороне `CopilotPanel.createThread`, который
  // читает это значение только в момент создания треда, а не подписывается на его историю.
  const routeScope = resolveCopilotThreadScopeFromMatches(matches);
  const isOpen = useCopilotPanelController(selectCopilotPanelOpen);
  const openPanel = useCopilotPanelController((state) => state.open);
  const closePanel = useCopilotPanelController((state) => state.close);
  const [libraryScope, setLibraryScope] = useState<LibraryScopeState>(LIBRARY_SCOPE_IDLE);
  const effectiveProjectId =
    routeProjectId ?? (isLibraryRoute && libraryScope.status === 'loaded' ? libraryScope.projectId : null);
  // Гейт по типу проекта (ниже, project.type !== 'interactive-story') нужен ТОЛЬКО для projectId,
  // пришедшего из маршрута: там это могла быть ссылка на chat/roleplay-проект, для которого панели
  // не бывает. Библиотечный контейнер ВСЕГДА interactive-story (см. ensureLibraryScope на сервере)
  // — второй гейт для library-варианта избыточен и вдобавок держал бы панель скрытой на кадр, пока
  // грузится бы projects:get, которого library-ветка вообще не дёргает.
  const requiresProjectTypeGate = routeProjectId !== null;
  // Загруженный проект хранится вместе с projectId, для которого он получен — рендер сам считает
  // его отсутствующим (loadedProject.projectId !== projectId), а не отдельный эффект-сброс на смену
  // маршрута без проекта в контексте (см. тот же паттерн и его обоснование в CopilotPanel.tsx).
  const [loadedProject, setLoadedProject] = useState<{
    readonly projectId: string;
    readonly project: StoryProject | null;
  } | null>(null);
  const project =
    loadedProject?.projectId === effectiveProjectId ? loadedProject.project : null;

  useEffect(() => {
    if (!requiresProjectTypeGate || routeProjectId === null) {
      return undefined;
    }

    let cancelled = false;

    window.infinity.projects
      .get({ id: routeProjectId })
      .then((loaded) => {
        if (!cancelled) {
          setLoadedProject({ projectId: routeProjectId, project: loaded });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadedProject({ projectId: routeProjectId, project: null });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [requiresProjectTypeGate, routeProjectId]);

  // Открытость персистится в localStorage — панель не должна закрываться сама между переходами по
  // story-экранам одного проекта, но открывается свёрнутой при первом визите. Библиотечные
  // маршруты в этот механизм не включены (routeProjectId у них всегда null) — открытость там ведёт
  // только пользовательский клик по табу за сессию хоста.
  useEffect(() => {
    if (routeProjectId === null) {
      return;
    }

    const stored = window.localStorage.getItem(COPILOT_PANEL_OPEN_STORAGE_KEY);

    if (stored === 'true') {
      openPanel();
    }
    // Читаем сохранённое состояние один раз при появлении проекта в контексте — дальше открытость
    // ведёт пользовательский клик (persistOpenState ниже), а не повторное чтение storage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeProjectId !== null]);

  // Ленивый резолв library-скоупа: запрашиваем ОДИН раз, при первом открытии панели на library-
  // маршруте (не сразу при маунте хоста — большинство визитов /library не открывают соавтора
  // вовсе). Повторные открытие/закрытие панели после успешного резолва НЕ повторяют канал —
  // `hasStartedRef` блокирует повторный запуск эффекта; retry (handleLibraryScopeRetry ниже) не
  // трогает этот ref вообще, а зовёт startEnsureLibraryScope() НАПРЯМУЮ — если бы retry вместо этого
  // просто сбрасывал ref/status и полагался на повторный проход эффекта, эффект не перезапустился бы
  // сам по себе: его зависимости [isLibraryRoute, isOpen] не меняются при retry-клике, React не видит
  // повода пересобрать эффект (пойман live-прогоном этого же теста — «сброс состояния» без смены
  // deps эффекта не эквивалентен «эффект перезапустится»).
  const hasStartedLibraryScopeRef = useRef(false);
  const cancelledLibraryScopeRef = useRef(false);

  function startEnsureLibraryScope(): void {
    cancelledLibraryScopeRef.current = false;
    setLibraryScope({ status: 'loading' });

    window.infinity.copilot
      .ensureLibraryScope()
      .then((result) => {
        if (!cancelledLibraryScopeRef.current) {
          setLibraryScope({ status: 'loaded', projectId: result.projectId });
        }
      })
      .catch(() => {
        if (!cancelledLibraryScopeRef.current) {
          setLibraryScope({ status: 'error' });
        }
      });
  }

  useEffect(() => {
    if (!isLibraryRoute || !isOpen || hasStartedLibraryScopeRef.current) {
      return undefined;
    }

    hasStartedLibraryScopeRef.current = true;
    startEnsureLibraryScope();

    return () => {
      cancelledLibraryScopeRef.current = true;
    };
  }, [isLibraryRoute, isOpen]);

  if (effectiveProjectId === null && !isLibraryRoute) {
    return null;
  }

  if (requiresProjectTypeGate && (project === null || project.type !== 'interactive-story')) {
    return null;
  }

  function handleToggle(nextOpen: boolean): void {
    window.localStorage.setItem(COPILOT_PANEL_OPEN_STORAGE_KEY, nextOpen ? 'true' : 'false');

    if (nextOpen) {
      openPanel();
    } else {
      closePanel();
    }
  }

  function handleLibraryScopeRetry(): void {
    startEnsureLibraryScope();
  }

  if (!isOpen) {
    return (
      <button
        aria-label="Открыть соавтора"
        className={styles.tab}
        onClick={() => handleToggle(true)}
        type="button"
      >
        <Sparkles aria-hidden size={15} />
        Соавтор
      </button>
    );
  }

  if (isLibraryRoute && libraryScope.status !== 'loaded') {
    // aria-label отличается от готовой панели («Соавтор библиотеки», не «Соавтор») намеренно: это
    // промежуточное состояние (лоадер/ошибка), не сама панель — разный label даёт скринридеру и
    // тестам однозначно различать «идёт подготовка» от «панель готова», без риска перепутать роли.
    return (
      <aside aria-label="Соавтор библиотеки" className={styles.panel}>
        <header className={styles.header}>
          <div className={styles.headerTop}>
            <h2 className={styles.headerTitle}>
              <Sparkles aria-hidden size={16} />
              Соавтор
            </h2>
            <div className={styles.headerActions}>
              <IconButton label="Свернуть панель соавтора" onClick={() => handleToggle(false)}>
                <X aria-hidden size={17} />
              </IconButton>
            </div>
          </div>
        </header>
        <div className={styles.body}>
          {libraryScope.status === 'error' ? (
            <>
              <StatusChip dotLabel="Ошибка соавтора" tone="danger">
                Не удалось подготовить соавтора библиотеки.
              </StatusChip>
              <button className={styles.retryButton} onClick={handleLibraryScopeRetry} type="button">
                Повторить
              </button>
            </>
          ) : (
            <p className={styles.emptyState}>Готовлю соавтора библиотеки…</p>
          )}
        </div>
      </aside>
    );
  }

  if (effectiveProjectId === null) {
    // Гейты выше уже отсекли все случаи, когда effectiveProjectId остаётся null здесь (не-library
    // маршрут без routeProjectId вернул null раньше; library-маршрут без loaded-скоупа тоже
    // обработан веткой выше) — эта ветка недостижима, но нужна для сужения типа ниже.
    return null;
  }

  return (
    <CopilotPanel
      onClose={() => handleToggle(false)}
      projectId={effectiveProjectId}
      routeScope={routeScope}
    />
  );
}

function resolveProjectIdFromMatches(
  matches: ReturnType<typeof useMatches>,
): string | null {
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const params = matches[index]?.params as Record<string, unknown> | undefined;
    const projectId = params?.projectId;

    if (typeof projectId === 'string' && projectId.length > 0) {
      return projectId;
    }
  }

  return null;
}

/**
 * true, если активный (самый глубокий) матч лежит под префиксом `/library` (см. `routePaths.ts`:
 * `/library`, `/library/groups`, `/library/create`, `/library/$templateId/edit`). Проверяем только
 * последний матч (реальный лист маршрута), а не любой из цепочки — префикс `/library` НЕ должен
 * случайно совпасть с гипотетическим будущим маршрутом вроде `/library-something`, поэтому сверка
 * идёт по границе сегмента (сам путь или путь + `/`).
 */
function isLibraryRouteActive(matches: ReturnType<typeof useMatches>): boolean {
  const leaf = matches[matches.length - 1];
  const pathname = leaf?.pathname;

  if (typeof pathname !== 'string') {
    return false;
  }

  return pathname === LIBRARY_ROUTE_PREFIX || pathname.startsWith(`${LIBRARY_ROUTE_PREFIX}/`);
}
