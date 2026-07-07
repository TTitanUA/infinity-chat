import { useEffect, useState, type JSX } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { projectSessionCompletionReviewPath } from '@app/routing/routePaths';
import type { IpcResponse } from '@shared/ipc';
import {
  selectCopilotStoryDataAppliedSeq,
  useCopilotPanelController,
} from './copilot/copilot-panel-controller';
import { createStoryProjectHubRouteActions } from './story-project-hub-navigation-actions';
import { StoryArchivePanel } from './StoryArchivePanel';
import { StoryProjectDashboard } from './StoryProjectDashboard';
import { StoryTemplateSelectionScreen } from './story-project-hub-template-screen';
import {
  resolveStoryPlayCardTarget,
  resolveStoryPreparationCardTarget,
  resolveStoryWorldCardTarget,
  type StoryDashboardCardId,
  type StoryDashboardChecklistNavigation,
  type StoryProjectDashboardStorySetup,
} from './story-project-dashboard-model';
import { type StoryMapLoadState } from './story-project-hub-map-state';
import styles from './StoryProjectHub.module.css';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;

// Префилл соавтора для пустых карточек «Подготовка»/«Игра» (сцен ещё нет): просим предложить первую
// сцену. Диспетчер соавтора роутит такую просьбу в операцию scene.propose (участники/место/завязка).
const COPILOT_FIRST_SCENE_PROMPT =
  'Предложи первую сцену истории: участников, место и завязку, чтобы можно было начать играть.';

// Плитка «Замысел» и параметры дашборда живут в project.storySetup. Пульт грузит их вместе со
// снимком мира (одним эффектом), чтобы «Принять» draft.patch/parameters.patch освежал плитку без
// F5 и без перезагрузки всего экрана проекта (та мигает «loading» на весь пульт).
function toDashboardStorySetup(
  storySetup: StoryProject['storySetup'] | undefined,
): StoryProjectDashboardStorySetup {
  return {
    draftMarkdown: storySetup?.draftMarkdown ?? '',
    ...(storySetup?.parameters === undefined ? {} : { parameters: storySetup.parameters }),
  };
}

type StoryProjectHubProps = {
  readonly onProjectChanged: () => Promise<void> | void;
  readonly onProjectSettingsOpen: () => void;
  readonly project: StoryProject;
};

/**
 * Ф5-снос hubView: канвас переехал на отдельный роут /story/map (StoryMapScreen) — этот компонент
 * теперь только диспетчер между template-picker'ом и дашбордом (+архив как оверлей). Весь
 * canvas-стейт (слои/сайдбары/extraction-диалоги/quick view) снесён вместе со
 * StoryProjectHubCanvas/-Overlays — операции соавтора (draft.extract/beliefs.extract, Ф7a) и вики
 * (лид/агент/архивация инлайн, Ф0-снос) закрывают то, что раньше делали классические формы; ручное
 * создание сущности — кнопка «+ Создать» в TOC вики, открывающая StoryCodexDrawer.
 */
export function StoryProjectHub({
  onProjectChanged,
  onProjectSettingsOpen,
  project,
}: StoryProjectHubProps): JSX.Element {
  const navigate = useNavigate();
  const [isSelectingTemplate, setIsSelectingTemplate] = useState(false);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [mapLoadState, setMapLoadState] = useState<StoryMapLoadState>({
    entities: [],
    relations: [],
    sessions: [],
    status: 'loading',
  });
  // Плитка «Замысел»/параметры: держим локально, чтобы освежать вместе со снимком мира (пропа
  // project не перезагружается на apply). Сид — из пропа для мгновенного первого кадра.
  const [dashboardSetup, setDashboardSetup] = useState<StoryProjectDashboardStorySetup>(() =>
    toDashboardStorySetup(project.storySetup),
  );
  const [archiveOpen, setArchiveOpen] = useState(false);
  // Бамп для принудительной перезагрузки данных дашборда (после возврата сущности/связи из архива).
  const [mapReloadToken, setMapReloadToken] = useState(0);
  // «Принять» в панели соавтора меняет сущности/сцены/черновик/параметры проекта — без подписки
  // плитки пульта и чек-лист показывали старьё до F5, и apply выглядел как «ничего не произошло».
  const appliedStoryDataSeq = useCopilotPanelController(selectCopilotStoryDataAppliedSeq);
  // Карточки «Подготовка»/«Игра» при пустом проекте (сцен ещё нет) вели в 'none' → клик по большой
  // кнопке молча ничего не делал (пользователь заполнил мир и не мог перейти к первой сцене).
  // Ручного создания сцены в UI нет — сцены рождает соавтор (scene.propose), поэтому пустая
  // карточка открывает панель соавтора с просьбой предложить первую сцену (тот же путь, что кнопка
  // «Соавтору» в чек-листе «Что дальше»).
  const openCopilotPanel = useCopilotPanelController((state) => state.open);
  const storySetup = project.storySetup ?? {
    draftMarkdown: '',
    setupPhase: 'template-pending',
    templateId: null,
  };
  const templatePending = storySetup.templateId === null;
  const routeActions = createStoryProjectHubRouteActions({ navigate, projectId: project.id });

  useEffect(() => {
    if (templatePending) {
      return;
    }

    let cancelled = false;

    async function loadStoryMap(): Promise<void> {
      // Stale-while-revalidate: спиннер показываем только на первичной загрузке; перезагрузки после
      // «Принять»/восстановления держат текущие плитки видимыми (иначе они мигали бы в «0»/«пусто»
      // на каждый apply), заменяя данные атомарно по приходу свежих.
      setMapLoadState((previous) =>
        previous.status === 'loaded'
          ? previous
          : { entities: [], relations: [], sessions: [], status: 'loading' },
      );

      // projects.get (данные плитки «Замысел») изолирован от снимка мира: его отказ НЕ должен
      // отбрасывать успешно загруженные сущности/сессии (иначе транзиентный сбой одного запроса
      // обнулял бы плитки «Мир»/«Подготовка»/«Игра»). allSettled грузит оба параллельно, но падают
      // они независимо.
      const [worldResult, projectResult] = await Promise.allSettled([
        Promise.all([
          window.infinity.storyCodex.listEntities({ projectId: project.id }),
          window.infinity.storyCodex.listRelations({ projectId: project.id }),
          window.infinity.sessions.list({ projectId: project.id }),
        ]),
        window.infinity.projects.get({ id: project.id }),
      ]);

      if (cancelled) {
        return;
      }

      if (worldResult.status === 'fulfilled') {
        const [entities, relations, sessions] = worldResult.value;
        setMapLoadState({ entities, relations, sessions, status: 'loaded' });
      } else {
        // Снимок мира упал — оставляем последние успешные плитки, «error» показываем только если
        // ещё ничего не загрузилось.
        setMapLoadState((previous) =>
          previous.status === 'loaded'
            ? previous
            : { entities: [], relations: [], sessions: [], status: 'error' },
        );
      }

      if (projectResult.status === 'fulfilled') {
        setDashboardSetup(toDashboardStorySetup(projectResult.value?.storySetup));
      }
      // projectResult отклонён → держим прежний dashboardSetup (SWR): плитка «Замысел» покажет
      // последнее успешное значение вместо обнуления.
    }

    void loadStoryMap();

    return () => {
      cancelled = true;
    };
  }, [project.id, templatePending, mapReloadToken, appliedStoryDataSeq]);

  function handleOpenDashboardCard(cardId: StoryDashboardCardId): void {
    if (cardId === 'concept') {
      routeActions.openDraft();
      return;
    }

    if (cardId === 'world') {
      // «Мир» ведёт в кодекс-вики (дефолтная поверхность мира), не на карту (карта — только по
      // кнопке «Карта»). Есть сущность с вики — открываем её напрямую (список слева + деталь
      // справа); пустой кодекс — обзорный вики-экран мира (TOC + «Создать»/«Соавтору»), откуда
      // сущности и создаются. Раньше пустой мир фолбэчил на карту, и создать с него было нельзя.
      const worldTarget = resolveStoryWorldCardTarget(mapLoadState.entities);

      if (worldTarget === null) {
        routeActions.openWorldWiki();
        return;
      }

      if (worldTarget.kindId === 'character') {
        routeActions.openCharacter(worldTarget.entityId);
      } else if (worldTarget.kindId === 'faction') {
        routeActions.openGroup(worldTarget.entityId);
      } else if (worldTarget.kindId === 'item') {
        routeActions.openItem(worldTarget.entityId);
      } else {
        routeActions.openLocation(worldTarget.entityId);
      }

      return;
    }

    if (cardId === 'preparation') {
      const target = resolveStoryPreparationCardTarget(mapLoadState.sessions);

      if (target.type === 'scene') {
        routeActions.openScene(target.sceneId);
        return;
      }

      // target.type === 'none': сцен ещё нет. Ручного создания сцены в UI нет (сцены создаёт
      // соавтор), поэтому открываем панель соавтора с просьбой предложить первую сцену — иначе
      // клик по карточке молча ничего не делал.
      openCopilotPanel({ prompt: COPILOT_FIRST_SCENE_PROMPT });
      return;
    }

    // cardId === 'play'
    const target = resolveStoryPlayCardTarget(mapLoadState.sessions);

    if (target.type === 'scene') {
      routeActions.openScene(target.sceneId);
      return;
    }

    if (target.type === 'completion-review') {
      void navigate({
        to: projectSessionCompletionReviewPath(project.id, target.sessionId),
      });
      return;
    }

    // target.type === 'none': ни идущей, ни ждущей ревью сцены нет — играть пока негде. Ведём тем
    // же путём, что «Подготовка»: просим соавтора предложить первую сцену (без неё играть нельзя).
    openCopilotPanel({ prompt: COPILOT_FIRST_SCENE_PROMPT });
  }

  function handleNavigateChecklistTarget(
    navigationTarget: StoryDashboardChecklistNavigation,
  ): void {
    if (navigationTarget.type === 'completion-review') {
      void navigate({
        to: projectSessionCompletionReviewPath(project.id, navigationTarget.sessionId),
      });
      return;
    }

    if (navigationTarget.type === 'scene') {
      routeActions.openScene(navigationTarget.sceneId);
      return;
    }

    if (navigationTarget.type === 'draft') {
      routeActions.openDraft();
      return;
    }

    if (navigationTarget.type === 'entity-unresolved') {
      // Сущность из чек-листа устарела (архивирована/удалена между загрузкой и кликом) — тихо
      // открываем карту вместо падения на несуществующий маршрут.
      routeActions.openMap();
      return;
    }

    // «Исправить» из чек-листа: character/location/faction/item ведут на вики — она теперь
    // редактирует и системные поля лида (возраст/пол/важность/агент/архивация), классической формы
    // больше нет (Ф0-снос). rule/quest остаются на канон/линии (те же вики-пути после Ф3d).
    const openByKind: Record<string, (id: string) => void> = {
      character: routeActions.openCharacter,
      location: routeActions.openLocation,
      faction: routeActions.openGroup,
      item: routeActions.openItem,
      rule: routeActions.openCanon,
      quest: routeActions.openStoryline,
    };

    (openByKind[navigationTarget.kindId] ?? routeActions.openMap)(navigationTarget.entityId);
  }

  async function handleSelectTemplate(): Promise<void> {
    if (isSelectingTemplate) {
      return;
    }

    setIsSelectingTemplate(true);
    setSelectionError(null);

    try {
      await window.infinity.projects.selectStoryTemplate({
        projectId: project.id,
        templateId: 'slice-of-life',
      });
      await onProjectChanged();
    } catch {
      setSelectionError('Не удалось выбрать шаблон истории.');
    } finally {
      setIsSelectingTemplate(false);
    }
  }

  if (templatePending) {
    return (
      <StoryTemplateSelectionScreen
        isSelectingTemplate={isSelectingTemplate}
        onProjectSettingsOpen={onProjectSettingsOpen}
        onSelectTemplate={() => void handleSelectTemplate()}
        projectTitle={project.title}
        selectionError={selectionError}
      />
    );
  }

  return (
    <div className={styles.canvasHub}>
      <StoryProjectDashboard
        entities={mapLoadState.entities}
        onNavigateChecklistTarget={handleNavigateChecklistTarget}
        onOpenCard={handleOpenDashboardCard}
        onOpenArchive={() => setArchiveOpen(true)}
        onOpenMap={routeActions.openMap}
        onOpenMemory={routeActions.openMemory}
        onOpenParameters={routeActions.openParameters}
        onProjectSettingsOpen={onProjectSettingsOpen}
        projectId={project.id}
        projectTitle={project.title}
        reloadToken={mapReloadToken}
        sessions={mapLoadState.sessions}
        storySetup={dashboardSetup}
      />
      {archiveOpen ? (
        <StoryArchivePanel
          onClose={() => setArchiveOpen(false)}
          onRestored={() => setMapReloadToken((token) => token + 1)}
          projectId={project.id}
        />
      ) : null}
    </div>
  );
}
