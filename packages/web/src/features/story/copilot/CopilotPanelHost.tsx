import { useEffect, useState, type JSX } from 'react';
import { useMatches } from '@tanstack/react-router';
import { Sparkles } from 'lucide-react';
import type { IpcResponse } from '@shared/ipc';
import { CopilotPanel } from './CopilotPanel';
import { selectCopilotPanelOpen, useCopilotPanelController } from './copilot-panel-controller';
import styles from './copilot-panel.module.css';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;

const COPILOT_PANEL_OPEN_STORAGE_KEY = 'copilot-panel-open';

/**
 * Точка монтирования панели соавтора (Ф6) — смонтирован один раз в `AppShell`, рядом с `Outlet`, а
 * не внутри конкретного экрана: story-экраны не делят общий layout, поэтому панель живёт выше их
 * всех и сама решает, показывать ли себя. `projectId` вытаскивается из активного маршрута через
 * `useMatches()` — все `/projects/$projectId/...` маршруты называют параметр одинаково, так что
 * достаточно найти любой матч, где он есть (берём самый глубокий/специфичный — последний в списке).
 * Нет матча с projectId → нет проекта в контексте → ничего не рендерим.
 */
export function CopilotPanelHost(): JSX.Element | null {
  const matches = useMatches();
  const projectId = resolveProjectIdFromMatches(matches);
  const isOpen = useCopilotPanelController(selectCopilotPanelOpen);
  const openPanel = useCopilotPanelController((state) => state.open);
  const closePanel = useCopilotPanelController((state) => state.close);
  // Загруженный проект хранится вместе с projectId, для которого он получен — рендер сам считает
  // его отсутствующим (loadedProject.projectId !== projectId), а не отдельный эффект-сброс на смену
  // маршрута без проекта в контексте (см. тот же паттерн и его обоснование в CopilotPanel.tsx).
  const [loadedProject, setLoadedProject] = useState<{
    readonly projectId: string;
    readonly project: StoryProject | null;
  } | null>(null);
  const project = loadedProject?.projectId === projectId ? loadedProject.project : null;

  useEffect(() => {
    if (projectId === null) {
      return undefined;
    }

    let cancelled = false;

    window.infinity.projects
      .get({ id: projectId })
      .then((loaded) => {
        if (!cancelled) {
          setLoadedProject({ projectId, project: loaded });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadedProject({ projectId, project: null });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [projectId]);

  // Открытость персистится в localStorage — панель не должна закрываться сама между переходами по
  // story-экранам одного проекта, но открывается свёрнутой при первом визите.
  useEffect(() => {
    if (projectId === null) {
      return;
    }

    const stored = window.localStorage.getItem(COPILOT_PANEL_OPEN_STORAGE_KEY);

    if (stored === 'true') {
      openPanel();
    }
    // Читаем сохранённое состояние один раз при появлении проекта в контексте — дальше открытость
    // ведёт пользовательский клик (persistOpenState ниже), а не повторное чтение storage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId !== null]);

  if (projectId === null || project === null || project.type !== 'interactive-story') {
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

  return <CopilotPanel onClose={() => handleToggle(false)} projectId={projectId} />;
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
