import { useEffect, useState, type JSX } from 'react';
import { useMatches } from '@tanstack/react-router';
import { Sparkles } from 'lucide-react';
import type { IpcResponse } from '@shared/ipc';
import { CopilotPanel } from './CopilotPanel';
import { CopilotProjectPicker } from './CopilotProjectPicker';
import { selectCopilotPanelOpen, useCopilotPanelController } from './copilot-panel-controller';
import styles from './copilot-panel.module.css';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;

const COPILOT_PANEL_OPEN_STORAGE_KEY = 'copilot-panel-open';
const LIBRARY_ROUTE_PREFIX = '/library';

/**
 * Точка монтирования панели соавтора (Ф6) — смонтирован один раз в `AppShell`, рядом с `Outlet`, а
 * не внутри конкретного экрана: story-экраны не делят общий layout, поэтому панель живёт выше их
 * всех и сама решает, показывать ли себя. `projectId` вытаскивается из активного маршрута через
 * `useMatches()` — все `/projects/$projectId/...` маршруты называют параметр одинаково, так что
 * достаточно найти любой матч, где он есть (берём самый глубокий/специфичный — последний в списке).
 *
 * Библиотечные маршруты (`/library*`, см. `routePaths.ts`) не несут `projectId` в URL вовсе —
 * библиотека глобальная, а не проектная. Но треды соавтора ПРОЕКТНЫЕ (`copilot:createThread`
 * требует `projectId`), поэтому на этих маршрутах панель не может открыться напрямую: вместо неё
 * при первом открытии рендерится `CopilotProjectPicker` — автор выбирает story-проект, хост
 * запоминает выбор в `pickedProjectId` (living, пока смонтирован хост целиком; закрытие панели его
 * НЕ сбрасывает — повторное открытие продолжает тот же тред того же проекта). Нет матча с
 * projectId и не library-маршрут → нет проекта в контексте → ничего не рендерим (как раньше).
 */
export function CopilotPanelHost(): JSX.Element | null {
  const matches = useMatches();
  const routeProjectId = resolveProjectIdFromMatches(matches);
  const isLibraryRoute = isLibraryRouteActive(matches);
  const isOpen = useCopilotPanelController(selectCopilotPanelOpen);
  const openPanel = useCopilotPanelController((state) => state.open);
  const closePanel = useCopilotPanelController((state) => state.close);
  const [pickedProjectId, setPickedProjectId] = useState<string | null>(null);
  const effectiveProjectId = routeProjectId ?? (isLibraryRoute ? pickedProjectId : null);
  // Гейт по типу проекта (ниже, project.type !== 'interactive-story') нужен ТОЛЬКО для projectId,
  // пришедшего из маршрута: там это могла быть ссылка на chat/roleplay-проект, для которого панели
  // не бывает. Пикер уже фильтрует список одними активными interactive-story проектами — второй
  // гейт для picked-варианта избыточен и вдобавок держал бы панель скрытой на кадр, пока грузится
  // projects:get, который picked-ветке не сдался бы ничего нового.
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
  // только пользовательский клик по табу за сессию хоста, что и так покрывает сценарий ТЗ
  // «закрытие/открытие панели на library не сбрасывает выбранный проект» (сбрасывается isOpen,
  // а не pickedProjectId).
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

  if (effectiveProjectId === null) {
    // isLibraryRoute гарантирован веткой выше (единственный случай, когда effectiveProjectId может
    // быть null и мы всё ещё не вышли из функции) — автор ещё не выбрал проект для треда.
    return (
      <CopilotProjectPicker
        onClose={() => handleToggle(false)}
        onPick={(projectId) => setPickedProjectId(projectId)}
      />
    );
  }

  return <CopilotPanel onClose={() => handleToggle(false)} projectId={effectiveProjectId} />;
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
