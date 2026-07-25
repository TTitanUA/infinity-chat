import { useEffect, useState, type JSX } from 'react';
import { ArrowLeft, ClipboardCheck, PlayCircle, Plus, RefreshCw, Sparkles } from 'lucide-react';
import { Badge, Button, IconButton } from '@shared/ui';
import {
  selectCopilotStoryDataAppliedSeq,
  useCopilotPanelController,
} from './copilot/copilot-panel-controller';
import {
  buildStoryScenesListSections,
  COPILOT_FIRST_SCENE_PROMPT,
  resolveStorySceneRowTarget,
  type StoryScenesListSection,
} from './story-scenes-screen-model';
import styles from './StoryScenesScreen.module.css';

type ScenesLoadState =
  | { readonly status: 'loading' }
  | { readonly status: 'loaded'; readonly sections: readonly StoryScenesListSection[] }
  | { readonly status: 'unsupported' }
  | { readonly status: 'error' };

type StoryScenesScreenProps = {
  readonly onBackToProject: () => Promise<void> | void;
  // Итоги сцены — существующий completion-review роут: pending-ревью открывается на доработку,
  // применённое — read-only (StorySceneCompletionReviewScreen сам различает статусы).
  readonly onOpenCompletionReview: (sessionId: string) => Promise<void> | void;
  // Черновик/готовая сцена открываются на экране подготовки (StorySceneScreen: черновик — форма,
  // готовая — сводка с кнопкой запуска, зеркалит плитку «Подготовка»); идущая/завершённая — как
  // сессия с транскриптом. См. resolveStorySceneRowTarget.
  readonly onOpenScenePreparation: (sceneId: string) => Promise<void> | void;
  readonly onOpenSceneSession: (sceneId: string) => Promise<void> | void;
  readonly projectId: string;
};

/**
 * Список сцен проекта — landing плитки «Игра и последствия» на пульте: сцены, сгруппированные по
 * фазе (идут → завершённые → готовы → черновики), с открытием сцены и её итогов. Раньше плитка
 * прыгала сразу в «умную» цель (идущая сцена/pending-ревью/соавтор) — при 0 идущих и всех
 * закрытых ревью клик молча открывал соавтора, а до завершённых сцен было не добраться вовсе.
 */
export function StoryScenesScreen({
  onBackToProject,
  onOpenCompletionReview,
  onOpenScenePreparation,
  onOpenSceneSession,
  projectId,
}: StoryScenesScreenProps): JSX.Element {
  const [loadState, setLoadState] = useState<ScenesLoadState>({ status: 'loading' });
  // Ретрай после ошибки загрузки — бамп токена перезапускает эффект без ремаунта экрана.
  const [reloadToken, setReloadToken] = useState(0);
  // Сцен ещё нет: ручного создания сцены в UI нет (сцены рождает соавтор), поэтому пустое
  // состояние открывает панель соавтора с просьбой предложить первую сцену — тот же путь, что
  // пустые карточки «Подготовка»/«Игра» на пульте.
  const openCopilotPanel = useCopilotPanelController((state) => state.open);
  // «Принять» в панели соавтора создаёт сцену (scene.propose) — без подписки экран продолжал бы
  // показывать «Сцен пока нет.» до F5, ровно как плитки пульта до той же подписки в StoryProjectHub.
  const appliedStoryDataSeq = useCopilotPanelController(selectCopilotStoryDataAppliedSeq);
  // Ручное создание сцены (без соавтора): создаёт черновик и сразу открывает его в редакторе подготовки.
  const [isCreatingScene, setIsCreatingScene] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadScenes(): Promise<void> {
      // Stale-while-revalidate: спиннер только на первичной загрузке; перезагрузка после «Принять»
      // соавтора держит текущий список видимым и заменяет его атомарно по приходу свежего.
      setLoadState((previous) => (previous.status === 'loaded' ? previous : { status: 'loading' }));

      try {
        // projects.get — гейт по типу проекта (как у остальных story-экранов): по ручному URL на
        // чат-проекте кнопка «Предложить первую сцену» молча не работала бы (панель соавтора не
        // монтируется вне interactive-story) — вместо этого показываем честное сообщение.
        const [project, sessions] = await Promise.all([
          window.infinity.projects.get({ id: projectId }),
          window.infinity.sessions.list({ projectId }),
        ]);

        if (cancelled) {
          return;
        }

        if (!project || project.type !== 'interactive-story') {
          setLoadState({ status: 'unsupported' });
          return;
        }

        setLoadState({ status: 'loaded', sections: buildStoryScenesListSections(sessions) });
      } catch {
        if (!cancelled) {
          setLoadState((previous) =>
            previous.status === 'loaded' ? previous : { status: 'error' },
          );
        }
      }
    }

    void loadScenes();

    return () => {
      cancelled = true;
    };
  }, [projectId, reloadToken, appliedStoryDataSeq]);

  function handleOpenScene(section: StoryScenesListSection, sceneId: string): void {
    if (resolveStorySceneRowTarget(section.id) === 'preparation') {
      void onOpenScenePreparation(sceneId);
      return;
    }

    void onOpenSceneSession(sceneId);
  }

  async function handleCreateScene(): Promise<void> {
    setIsCreatingScene(true);
    setCreateError(null);

    try {
      // Ручное создание без соавтора: создаём черновик сцены и открываем его в редакторе подготовки
      // (тот же экран, что и «Открыть» у строки-черновика). Заполнение участников/места/завязки и
      // подтверждение живут в StorySceneScreen — здесь только точка входа. При успехе экран
      // размонтируется навигацией, поэтому busy-флаг сбрасываем только на ошибке.
      const scene = await window.infinity.storyScenes.create({ projectId, title: 'Новая сцена' });
      await onOpenScenePreparation(scene.id);
    } catch {
      setCreateError('Не удалось создать сцену.');
      setIsCreatingScene(false);
    }
  }

  return (
    <section aria-labelledby="story-scenes-title" className={styles.screen}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <PlayCircle aria-hidden="true" size={16} />
            Игра и последствия
          </span>
          <h1 id="story-scenes-title">Сцены</h1>
          <p>Идущие и завершённые сцены проекта, их итоги и заготовки к игре.</p>
        </div>
        <div className={styles.actions}>
          {loadState.status === 'loaded' && loadState.sections.length > 0 ? (
            <Button
              disabled={isCreatingScene}
              onClick={() => void handleCreateScene()}
              variant="primary"
            >
              <Plus aria-hidden="true" size={16} />
              Создать сцену
            </Button>
          ) : null}
          <IconButton label="Назад к пульту" onClick={() => void onBackToProject()}>
            <ArrowLeft aria-hidden="true" size={17} />
          </IconButton>
        </div>
      </header>

      {createError !== null ? (
        <p className={styles.createError} role="alert">
          {createError}
        </p>
      ) : null}

      {renderContent()}
    </section>
  );

  function renderContent(): JSX.Element {
    if (loadState.status === 'loading') {
      return (
        <p className={styles.message} role="status">
          Загружаем сцены...
        </p>
      );
    }

    if (loadState.status === 'unsupported') {
      return (
        <p className={styles.message} role="alert">
          Список сцен доступен только в проектах интерактивных историй.
        </p>
      );
    }

    if (loadState.status === 'error') {
      return (
        <div className={styles.errorPanel} role="alert">
          <p className={styles.message}>Не удалось загрузить список сцен.</p>
          <Button onClick={() => setReloadToken((token) => token + 1)} variant="secondary">
            <RefreshCw aria-hidden="true" size={16} />
            Повторить
          </Button>
        </div>
      );
    }

    if (loadState.sections.length === 0) {
      return (
        <div className={styles.emptyPanel}>
          <h2>Сцен пока нет.</h2>
          <p>
            Создайте сцену вручную — участников, место и завязку — или попросите соавтора предложить
            первую.
          </p>
          <div className={styles.emptyActions}>
            <Button
              disabled={isCreatingScene}
              onClick={() => void handleCreateScene()}
              variant="primary"
            >
              <Plus aria-hidden="true" size={16} />
              Создать сцену
            </Button>
            <Button
              onClick={() => openCopilotPanel({ prompt: COPILOT_FIRST_SCENE_PROMPT })}
              variant="secondary"
            >
              <Sparkles aria-hidden="true" size={16} />
              Предложить первую сцену
            </Button>
          </div>
        </div>
      );
    }

    return (
      <div className={styles.sectionList}>
        {loadState.sections.map((section) => (
          <section
            aria-labelledby={`story-scenes-section-${section.id}`}
            className={styles.section}
            key={section.id}
          >
            <header className={styles.sectionHeader}>
              <h2 id={`story-scenes-section-${section.id}`}>{section.title}</h2>
              <span aria-label={`сцен: ${section.rows.length}`} className={styles.sectionCount}>
                {section.rows.length}
              </span>
            </header>
            <ul className={styles.sceneList}>
              {section.rows.map((row) => (
                <li className={styles.sceneRow} key={row.id}>
                  <div className={styles.sceneInfo}>
                    <div className={styles.sceneTitleRow}>
                      <h3>{row.title}</h3>
                      {row.pendingReview ? <Badge tone="warning">итоги ждут ревью</Badge> : null}
                    </div>
                    <span className={styles.sceneMeta}>{row.updatedLabel}</span>
                  </div>
                  <div className={styles.sceneActions}>
                    {section.id === 'completed' || row.isCompleting ? (
                      <Button
                        aria-label={`Итоги сцены «${row.title}»`}
                        onClick={() => void onOpenCompletionReview(row.id)}
                        variant={row.pendingReview ? 'primary' : 'secondary'}
                      >
                        <ClipboardCheck aria-hidden="true" size={16} />
                        Итоги
                      </Button>
                    ) : null}
                    <Button
                      aria-label={
                        resolveStorySceneRowTarget(section.id) === 'preparation'
                          ? `Открыть подготовку сцены «${row.title}»`
                          : `Открыть сцену «${row.title}»`
                      }
                      onClick={() => handleOpenScene(section, row.id)}
                      variant={section.id === 'completed' ? 'secondary' : 'primary'}
                    >
                      <PlayCircle aria-hidden="true" size={16} />
                      Открыть
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    );
  }
}
