/* eslint-disable react-refresh/only-export-components -- Code-based TanStack routes colocate route objects and route components. */
import type { JSX } from 'react';
import {
  Outlet,
  createRootRoute,
  createRoute,
  useNavigate,
  useRouter,
} from '@tanstack/react-router';
import { StartupGate } from '@app/bootstrap/StartupGate';
import {
  libraryTemplateEditPath,
  projectPath,
  projectSessionCompletionReviewPath,
  projectSessionPath,
  projectStoryCanonWikiPath,
  projectStoryCharacterWikiPath,
  projectStoryGroupWikiPath,
  projectStoryItemWikiPath,
  projectStoryLocationWikiPath,
  projectStoryMagicSystemWikiPath,
  projectStoryMapPath,
  projectStoryProfileFieldCreatePath,
  projectStoryProfileFieldEditPath,
  projectStoryProfileFieldsPath,
  projectStoryRelationPath,
  projectStoryScenePath,
  projectStorySpeciesWikiPath,
  projectStoryStorylineWikiPath,
  routePaths,
} from '@app/routing/routePaths';
import { AppShell } from '@app/shell/AppShell';
import { HealthScreen } from '@features/health/HealthScreen';
import { StoryAttributeLibraryGroupsScreen } from '@features/library/StoryAttributeLibraryGroupsScreen';
import { StoryAttributeLibraryScreen } from '@features/library/StoryAttributeLibraryScreen';
import { StoryAttributeLibraryTemplateScreen } from '@features/library/StoryAttributeLibraryTemplateScreen';
import { StoryMemoryScreen } from '@features/memory/StoryMemoryScreen';
import { NewProjectScreen } from '@features/projects/NewProjectScreen';
import { ProjectScreen } from '@features/projects/ProjectScreen';
import { ProjectSessionScreen } from '@features/projects/ProjectSessionScreen';
import { ProjectsScreen } from '@features/projects/ProjectsScreen';
import { SettingsScreen } from '@features/settings/SettingsScreen';
import { SetupScreen } from '@features/setup/SetupScreen';
import {
  StoryDraftScreen,
  StoryEntityWikiScreen,
  StoryMapScreen,
  StoryWorldWikiScreen,
  StoryParametersScreen,
  StoryProfileFieldCreateScreen,
  StoryProfileFieldsScreen,
  StoryRelationScreen,
  StorySceneCompletionReviewScreen,
  StorySceneScreen,
  StoryScenesScreen,
} from '@features/story';

const rootRoute = createRootRoute({
  component: RootLayout,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: ProjectsScreen,
});

const setupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/setup',
  component: SetupRouteScreen,
});

const healthRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/health',
  component: HealthScreen,
});

const healthStartupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/health/startup',
  component: HealthRouteScreen,
});

const projectsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects',
  component: ProjectsScreen,
});

const newProjectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/new',
  component: NewProjectScreen,
});

const projectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId',
  component: ProjectRouteScreen,
});

const projectStoryDraftRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/draft',
  component: ProjectStoryDraftRouteScreen,
});

const projectStoryMapRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/map',
  component: ProjectStoryMapRouteScreen,
});

const projectStoryWorldWikiRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/world/wiki',
  component: ProjectStoryWorldWikiRouteScreen,
});

const projectStoryMemoryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/memory',
  component: ProjectStoryMemoryRouteScreen,
});

const projectStoryParametersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/parameters',
  component: ProjectStoryParametersRouteScreen,
});

const projectStoryProfileFieldsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/profile-fields/$kindId',
  component: ProjectStoryProfileFieldsRouteScreen,
});

const projectStoryProfileFieldCreateRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/profile-fields/$kindId/create',
  component: ProjectStoryProfileFieldCreateRouteScreen,
});

const projectStoryProfileFieldEditRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/profile-fields/$kindId/$fieldId/edit',
  component: ProjectStoryProfileFieldEditRouteScreen,
});

const projectStoryCharacterWikiRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/characters/$characterId/wiki',
  component: ProjectStoryCharacterWikiRouteScreen,
});

const projectStoryGroupWikiRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/groups/$groupId/wiki',
  component: ProjectStoryGroupWikiRouteScreen,
});

const projectStoryLocationWikiRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/locations/$locationId/wiki',
  component: ProjectStoryLocationWikiRouteScreen,
});

const projectStoryRelationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/relations/$relationId',
  component: ProjectStoryRelationRouteScreen,
  validateSearch: (search: Record<string, unknown>) => ({
    back: parseStoryRelationBackSearch(search.back),
  }),
});

const projectStoryStorylineWikiRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/storylines/$storylineId/wiki',
  component: ProjectStoryStorylineWikiRouteScreen,
});

const projectStoryCanonWikiRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/canon/$canonId/wiki',
  component: ProjectStoryCanonWikiRouteScreen,
});

const projectStoryItemWikiRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/items/$itemId/wiki',
  component: ProjectStoryItemWikiRouteScreen,
});

const projectStorySpeciesWikiRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/species/$speciesId/wiki',
  component: ProjectStorySpeciesWikiRouteScreen,
});

const projectStoryMagicSystemWikiRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/magic-systems/$magicSystemId/wiki',
  component: ProjectStoryMagicSystemWikiRouteScreen,
});

// Список сцен («Игра и последствия») — статический путь ранжируется выше динамического
// /story/scenes/$sceneId, конфликта маршрутов нет.
const projectStoryScenesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/scenes',
  component: ProjectStoryScenesRouteScreen,
});

const projectStorySceneRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/scenes/$sceneId',
  component: ProjectStorySceneRouteScreen,
});

const projectSessionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/sessions/$sessionId',
  component: ProjectSessionRouteScreen,
  validateSearch: (search: Record<string, unknown>) => ({
    messageId: typeof search.messageId === 'string' ? search.messageId : null,
  }),
});

const projectSessionCompletionReviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/sessions/$sessionId/completion',
  component: ProjectSessionCompletionReviewRouteScreen,
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: SettingsRouteScreen,
});

const libraryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/library',
  component: LibraryRouteScreen,
});

const libraryGroupsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/library/groups',
  component: LibraryGroupsRouteScreen,
});

const libraryTemplateCreateRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/library/create',
  component: LibraryTemplateCreateRouteScreen,
});

const libraryTemplateEditRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/library/$templateId/edit',
  component: LibraryTemplateEditRouteScreen,
});

function RootLayout(): JSX.Element {
  return (
    <StartupGate>
      <AppShell>
        <Outlet />
      </AppShell>
    </StartupGate>
  );
}

function SetupRouteScreen(): JSX.Element {
  const navigate = useNavigate();

  function handleCompleted(): void {
    void navigate({ to: routePaths.projects });
  }

  return <SetupScreen onCompleted={handleCompleted} />;
}

function HealthRouteScreen(): JSX.Element {
  const navigate = useNavigate();

  function handleReady(): () => void {
    const timerId = window.setTimeout(() => {
      void navigate({ to: routePaths.projects });
    }, 900);

    return () => {
      window.clearTimeout(timerId);
    };
  }

  return <HealthScreen onReady={handleReady} />;
}

function SettingsRouteScreen(): JSX.Element {
  const navigate = useNavigate();
  const router = useRouter();

  function handleBack(): void {
    if (router.history.canGoBack()) {
      router.history.back();
      return;
    }

    void navigate({ to: routePaths.projects });
  }

  return <SettingsScreen onBack={handleBack} />;
}

function LibraryRouteScreen(): JSX.Element {
  const navigate = useNavigate();
  const router = useRouter();

  function handleBack(): void {
    if (router.history.canGoBack()) {
      router.history.back();
      return;
    }

    void navigate({ to: routePaths.projects });
  }

  function handleCreate(): void {
    void navigate({ to: routePaths.libraryTemplateCreate });
  }

  function handleEdit(templateId: string): void {
    void navigate({ to: libraryTemplateEditPath(templateId) });
  }

  function handleOpenGroups(): void {
    void navigate({ to: routePaths.libraryGroups });
  }

  return (
    <StoryAttributeLibraryScreen
      onBack={handleBack}
      onCreate={handleCreate}
      onEdit={handleEdit}
      onOpenGroups={handleOpenGroups}
    />
  );
}

function LibraryGroupsRouteScreen(): JSX.Element {
  const navigate = useNavigate();

  function handleOpenAttributes(): void {
    void navigate({ to: routePaths.library });
  }

  return <StoryAttributeLibraryGroupsScreen onOpenAttributes={handleOpenAttributes} />;
}

function LibraryTemplateCreateRouteScreen(): JSX.Element {
  const navigate = useNavigate();

  async function handleBackToLibrary(): Promise<void> {
    await navigate({ to: routePaths.library });
  }

  return (
    <StoryAttributeLibraryTemplateScreen
      onBack={handleBackToLibrary}
      onSaved={handleBackToLibrary}
    />
  );
}

function LibraryTemplateEditRouteScreen(): JSX.Element {
  const { templateId } = libraryTemplateEditRoute.useParams();
  const navigate = useNavigate();

  async function handleBackToLibrary(): Promise<void> {
    await navigate({ to: routePaths.library });
  }

  return (
    <StoryAttributeLibraryTemplateScreen
      templateId={templateId}
      onBack={handleBackToLibrary}
      onSaved={handleBackToLibrary}
    />
  );
}

function ProjectRouteScreen(): JSX.Element {
  const { projectId } = projectRoute.useParams();

  return <ProjectScreen projectId={projectId} />;
}

function ProjectStoryDraftRouteScreen(): JSX.Element {
  const { projectId } = projectStoryDraftRoute.useParams();
  const navigate = useNavigate();

  async function handleBackToProject(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  return <StoryDraftScreen onBackToProject={handleBackToProject} projectId={projectId} />;
}

function ProjectStoryMapRouteScreen(): JSX.Element {
  const { projectId } = projectStoryMapRoute.useParams();
  const navigate = useNavigate();
  const handleOpenEntity = createCodexEntityNavigator(navigate, projectId);
  // Карта тоже несёт свой путь возврата (ТЗ 2c: «вики и карта передают свой путь») — «Назад…» на
  // экране связи, открытой с карты, ведёт обратно на карту, а не на пульт.
  const handleOpenRelation = createOpenRelationNavigator(
    navigate,
    projectId,
    projectStoryMapPath(projectId),
  );

  function handleBackToProject(): void {
    void navigate({ to: projectPath(projectId) });
  }

  return (
    <StoryMapScreen
      onBackToProject={handleBackToProject}
      onOpenEntity={handleOpenEntity}
      onOpenRelation={handleOpenRelation}
      projectId={projectId}
    />
  );
}

function ProjectStoryWorldWikiRouteScreen(): JSX.Element {
  const { projectId } = projectStoryWorldWikiRoute.useParams();
  const navigate = useNavigate();
  const handleOpenEntity = createCodexEntityNavigator(navigate, projectId);

  function handleBackToProject(): void {
    void navigate({ to: projectPath(projectId) });
  }

  function handleOpenMap(): void {
    void navigate({ to: projectStoryMapPath(projectId) });
  }

  // Настройка полей сущностей раньше открывалась только из вики существующей сущности — на пустом
  // проекте (ни одной сущности) до неё было не добраться. Экран полей сам переключает вид, поэтому
  // ведём на дефолтный (персонажи), а дальше автор выберет нужный вид на месте.
  function handleOpenProfileFields(): void {
    void navigate({ to: projectStoryProfileFieldsPath(projectId, 'character') });
  }

  return (
    <StoryWorldWikiScreen
      onBackToProject={handleBackToProject}
      onOpenEntity={handleOpenEntity}
      onOpenMap={handleOpenMap}
      onOpenProfileFields={handleOpenProfileFields}
      projectId={projectId}
    />
  );
}

function ProjectStoryParametersRouteScreen(): JSX.Element {
  const { projectId } = projectStoryParametersRoute.useParams();
  const navigate = useNavigate();

  async function handleBackToProject(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  return <StoryParametersScreen onBackToProject={handleBackToProject} projectId={projectId} />;
}

function ProjectStoryProfileFieldsRouteScreen(): JSX.Element {
  const { kindId, projectId } = projectStoryProfileFieldsRoute.useParams();
  const navigate = useNavigate();

  async function handleBackToProject(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  async function handleCreateField(): Promise<void> {
    await navigate({ to: projectStoryProfileFieldCreatePath(projectId, kindId) });
  }

  async function handleEditField(fieldId: string): Promise<void> {
    await navigate({ to: projectStoryProfileFieldEditPath(projectId, kindId, fieldId) });
  }

  async function handleSelectKind(nextKindId: string): Promise<void> {
    await navigate({ to: projectStoryProfileFieldsPath(projectId, nextKindId) });
  }

  return (
    <StoryProfileFieldsScreen
      kindId={kindId}
      onBackToProject={handleBackToProject}
      onCreateField={handleCreateField}
      onEditField={handleEditField}
      onSelectKind={handleSelectKind}
      projectId={projectId}
    />
  );
}

function ProjectStoryProfileFieldCreateRouteScreen(): JSX.Element {
  const { kindId, projectId } = projectStoryProfileFieldCreateRoute.useParams();
  const navigate = useNavigate();

  async function handleBackToFields(): Promise<void> {
    await navigate({ to: projectStoryProfileFieldsPath(projectId, kindId) });
  }

  return (
    <StoryProfileFieldCreateScreen
      kindId={kindId}
      onBackToFields={handleBackToFields}
      onSaved={handleBackToFields}
      projectId={projectId}
    />
  );
}

function ProjectStoryProfileFieldEditRouteScreen(): JSX.Element {
  const { fieldId, kindId, projectId } = projectStoryProfileFieldEditRoute.useParams();
  const navigate = useNavigate();

  async function handleBackToFields(): Promise<void> {
    await navigate({ to: projectStoryProfileFieldsPath(projectId, kindId) });
  }

  return (
    <StoryProfileFieldCreateScreen
      fieldId={fieldId}
      kindId={kindId}
      onBackToFields={handleBackToFields}
      onSaved={handleBackToFields}
      projectId={projectId}
    />
  );
}

// Общая фабрика TOC-обработчика для всех вики-роутов (все 8 видов сущностей кодекса): выбор
// сущности в оглавлении ведёт на её вики — единственную поверхность редактирования этих видов
// (Ф0 снесла классику character/location/faction, Ф3d — canon/storyline, далее — item/species/
// magic-system).
function createCodexEntityNavigator(
  navigate: ReturnType<typeof useNavigate>,
  projectId: string,
): (entityId: string, kindId: string) => Promise<void> {
  return async (entityId, kindId) => {
    if (kindId === 'character') {
      await navigate({ to: projectStoryCharacterWikiPath(projectId, entityId) });
      return;
    }

    if (kindId === 'faction') {
      await navigate({ to: projectStoryGroupWikiPath(projectId, entityId) });
      return;
    }

    if (kindId === 'location') {
      await navigate({ to: projectStoryLocationWikiPath(projectId, entityId) });
      return;
    }

    if (kindId === 'item') {
      await navigate({ to: projectStoryItemWikiPath(projectId, entityId) });
      return;
    }

    if (kindId === 'rule') {
      await navigate({ to: projectStoryCanonWikiPath(projectId, entityId) });
      return;
    }

    if (kindId === 'quest') {
      await navigate({ to: projectStoryStorylineWikiPath(projectId, entityId) });
      return;
    }

    if (kindId === 'species') {
      await navigate({ to: projectStorySpeciesWikiPath(projectId, entityId) });
      return;
    }

    if (kindId === 'magic-system') {
      await navigate({ to: projectStoryMagicSystemWikiPath(projectId, entityId) });
    }
  };
}

// Валидация search-параметра `back` роута связи (ТЗ 2c): принимаем ТОЛЬКО внутренний путь,
// начинающийся с `/projects/` — иначе (отсутствует/чужой домен/произвольная строка) игнорируем и
// откатываемся на дефолт (пульт проекта). Открытый список префиксов, а не allowlist конкретных
// путей — вики/карта могут добавлять новые пути возврата, не трогая роут связи.
export function parseStoryRelationBackSearch(value: unknown): string | null {
  return typeof value === 'string' && value.startsWith('/projects/') ? value : null;
}

// Общая фабрика onOpenRelation для всех вики-роутов (ТЗ 2a) и карты: несёт свой путь возврата в
// `back`, чтобы кнопка «Назад…» экрана связи вела туда, откуда открыли связь, а не всегда на пульт.
function createOpenRelationNavigator(
  navigate: ReturnType<typeof useNavigate>,
  projectId: string,
  backPath: string,
): (relationId: string) => void {
  return (relationId) => {
    void navigate({
      to: projectStoryRelationPath(projectId, relationId),
      search: { back: backPath },
    });
  };
}

function ProjectStoryCharacterWikiRouteScreen(): JSX.Element {
  const { characterId, projectId } = projectStoryCharacterWikiRoute.useParams();
  const navigate = useNavigate();
  const handleOpenEntity = createCodexEntityNavigator(navigate, projectId);
  const handleOpenRelation = createOpenRelationNavigator(
    navigate,
    projectId,
    projectStoryCharacterWikiPath(projectId, characterId),
  );

  async function handleBackToProject(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  async function handleOpenProfileFields(): Promise<void> {
    await navigate({ to: projectStoryProfileFieldsPath(projectId, 'character') });
  }

  return (
    <StoryEntityWikiScreen
      entityId={characterId}
      kindId="character"
      onBackToProject={handleBackToProject}
      onOpenEntity={handleOpenEntity}
      onOpenProfileFields={handleOpenProfileFields}
      onOpenRelation={handleOpenRelation}
      projectId={projectId}
    />
  );
}

function ProjectStoryMemoryRouteScreen(): JSX.Element {
  const { projectId } = projectStoryMemoryRoute.useParams();
  const navigate = useNavigate();

  async function handleBack(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  return <StoryMemoryScreen onBack={handleBack} projectId={projectId} />;
}

function ProjectStoryGroupWikiRouteScreen(): JSX.Element {
  const { groupId, projectId } = projectStoryGroupWikiRoute.useParams();
  const navigate = useNavigate();
  const handleOpenEntity = createCodexEntityNavigator(navigate, projectId);
  const handleOpenRelation = createOpenRelationNavigator(
    navigate,
    projectId,
    projectStoryGroupWikiPath(projectId, groupId),
  );

  async function handleBackToProject(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  async function handleOpenProfileFields(): Promise<void> {
    await navigate({ to: projectStoryProfileFieldsPath(projectId, 'faction') });
  }

  return (
    <StoryEntityWikiScreen
      entityId={groupId}
      kindId="faction"
      onBackToProject={handleBackToProject}
      onOpenEntity={handleOpenEntity}
      onOpenProfileFields={handleOpenProfileFields}
      onOpenRelation={handleOpenRelation}
      projectId={projectId}
    />
  );
}

function ProjectStoryLocationWikiRouteScreen(): JSX.Element {
  const { locationId, projectId } = projectStoryLocationWikiRoute.useParams();
  const navigate = useNavigate();
  const handleOpenEntity = createCodexEntityNavigator(navigate, projectId);
  const handleOpenRelation = createOpenRelationNavigator(
    navigate,
    projectId,
    projectStoryLocationWikiPath(projectId, locationId),
  );

  async function handleBackToProject(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  async function handleOpenProfileFields(): Promise<void> {
    await navigate({ to: projectStoryProfileFieldsPath(projectId, 'location') });
  }

  return (
    <StoryEntityWikiScreen
      entityId={locationId}
      kindId="location"
      onBackToProject={handleBackToProject}
      onOpenEntity={handleOpenEntity}
      onOpenProfileFields={handleOpenProfileFields}
      onOpenRelation={handleOpenRelation}
      projectId={projectId}
    />
  );
}

function ProjectStoryItemWikiRouteScreen(): JSX.Element {
  const { itemId, projectId } = projectStoryItemWikiRoute.useParams();
  const navigate = useNavigate();
  const handleOpenEntity = createCodexEntityNavigator(navigate, projectId);
  const handleOpenRelation = createOpenRelationNavigator(
    navigate,
    projectId,
    projectStoryItemWikiPath(projectId, itemId),
  );

  async function handleBackToProject(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  async function handleOpenProfileFields(): Promise<void> {
    await navigate({ to: projectStoryProfileFieldsPath(projectId, 'item') });
  }

  return (
    <StoryEntityWikiScreen
      entityId={itemId}
      kindId="item"
      onBackToProject={handleBackToProject}
      onOpenEntity={handleOpenEntity}
      onOpenProfileFields={handleOpenProfileFields}
      onOpenRelation={handleOpenRelation}
      projectId={projectId}
    />
  );
}

function ProjectStoryRelationRouteScreen(): JSX.Element {
  const { projectId, relationId } = projectStoryRelationRoute.useParams();
  const { back } = projectStoryRelationRoute.useSearch();
  const navigate = useNavigate();

  // ТЗ 2c: `back` уже провалидирован роутом (parseStoryRelationBackSearch — только внутренний путь,
  // начинающийся с /projects/, иначе null) — здесь просто откатываемся на пульт проекта, если его нет.
  async function handleBackToProject(): Promise<void> {
    await navigate({ to: back ?? projectPath(projectId) });
  }

  return (
    <StoryRelationScreen
      onBackToProject={handleBackToProject}
      projectId={projectId}
      relationId={relationId}
    />
  );
}

function ProjectStoryStorylineWikiRouteScreen(): JSX.Element {
  const { projectId, storylineId } = projectStoryStorylineWikiRoute.useParams();
  const navigate = useNavigate();
  const handleOpenEntity = createCodexEntityNavigator(navigate, projectId);
  // quest не рендерит секцию связей (RELATIONAL_KIND_IDS в StoryEntityWikiScreen), но проп прокинут
  // единообразно со всеми вики-роутами (ТЗ 2a) — навигация просто никогда не будет вызвана отсюда.
  const handleOpenRelation = createOpenRelationNavigator(
    navigate,
    projectId,
    projectStoryStorylineWikiPath(projectId, storylineId),
  );

  async function handleBackToProject(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  async function handleOpenProfileFields(): Promise<void> {
    await navigate({ to: projectStoryProfileFieldsPath(projectId, 'quest') });
  }

  return (
    <StoryEntityWikiScreen
      entityId={storylineId}
      kindId="quest"
      onBackToProject={handleBackToProject}
      onOpenEntity={handleOpenEntity}
      onOpenProfileFields={handleOpenProfileFields}
      onOpenRelation={handleOpenRelation}
      projectId={projectId}
    />
  );
}

function ProjectStoryCanonWikiRouteScreen(): JSX.Element {
  const { canonId, projectId } = projectStoryCanonWikiRoute.useParams();
  const navigate = useNavigate();
  const handleOpenEntity = createCodexEntityNavigator(navigate, projectId);
  // rule не рендерит секцию связей (см. комментарий у ProjectStoryStorylineWikiRouteScreen) — тот
  // же единообразный проп-проброс.
  const handleOpenRelation = createOpenRelationNavigator(
    navigate,
    projectId,
    projectStoryCanonWikiPath(projectId, canonId),
  );

  async function handleBackToProject(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  async function handleOpenProfileFields(): Promise<void> {
    await navigate({ to: projectStoryProfileFieldsPath(projectId, 'rule') });
  }

  return (
    <StoryEntityWikiScreen
      entityId={canonId}
      kindId="rule"
      onBackToProject={handleBackToProject}
      onOpenEntity={handleOpenEntity}
      onOpenProfileFields={handleOpenProfileFields}
      onOpenRelation={handleOpenRelation}
      projectId={projectId}
    />
  );
}

function ProjectStorySpeciesWikiRouteScreen(): JSX.Element {
  const { projectId, speciesId } = projectStorySpeciesWikiRoute.useParams();
  const navigate = useNavigate();
  const handleOpenEntity = createCodexEntityNavigator(navigate, projectId);
  // species не рендерит секцию связей (см. комментарий у ProjectStoryStorylineWikiRouteScreen) —
  // тот же единообразный проп-проброс.
  const handleOpenRelation = createOpenRelationNavigator(
    navigate,
    projectId,
    projectStorySpeciesWikiPath(projectId, speciesId),
  );

  async function handleBackToProject(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  async function handleOpenProfileFields(): Promise<void> {
    await navigate({ to: projectStoryProfileFieldsPath(projectId, 'species') });
  }

  return (
    <StoryEntityWikiScreen
      entityId={speciesId}
      kindId="species"
      onBackToProject={handleBackToProject}
      onOpenEntity={handleOpenEntity}
      onOpenProfileFields={handleOpenProfileFields}
      onOpenRelation={handleOpenRelation}
      projectId={projectId}
    />
  );
}

function ProjectStoryMagicSystemWikiRouteScreen(): JSX.Element {
  const { magicSystemId, projectId } = projectStoryMagicSystemWikiRoute.useParams();
  const navigate = useNavigate();
  const handleOpenEntity = createCodexEntityNavigator(navigate, projectId);
  // magic-system не рендерит секцию связей (см. комментарий у ProjectStoryStorylineWikiRouteScreen)
  // — тот же единообразный проп-проброс.
  const handleOpenRelation = createOpenRelationNavigator(
    navigate,
    projectId,
    projectStoryMagicSystemWikiPath(projectId, magicSystemId),
  );

  async function handleBackToProject(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  async function handleOpenProfileFields(): Promise<void> {
    await navigate({ to: projectStoryProfileFieldsPath(projectId, 'magic-system') });
  }

  return (
    <StoryEntityWikiScreen
      entityId={magicSystemId}
      kindId="magic-system"
      onBackToProject={handleBackToProject}
      onOpenEntity={handleOpenEntity}
      onOpenProfileFields={handleOpenProfileFields}
      onOpenRelation={handleOpenRelation}
      projectId={projectId}
    />
  );
}

function ProjectStoryScenesRouteScreen(): JSX.Element {
  const { projectId } = projectStoryScenesRoute.useParams();
  const navigate = useNavigate();

  async function handleBackToProject(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  // Черновик/готовая сцена продолжают подготовку, идущая/завершённая — транскрипт сессии,
  // итоги — существующий completion-review роут (read-only для применённого ревью).
  async function handleOpenScenePreparation(sceneId: string): Promise<void> {
    await navigate({ to: projectStoryScenePath(projectId, sceneId) });
  }

  async function handleOpenSceneSession(sceneId: string): Promise<void> {
    await navigate({ to: projectSessionPath(projectId, sceneId) });
  }

  async function handleOpenCompletionReview(sessionId: string): Promise<void> {
    await navigate({ to: projectSessionCompletionReviewPath(projectId, sessionId) });
  }

  return (
    <StoryScenesScreen
      onBackToProject={handleBackToProject}
      onOpenCompletionReview={handleOpenCompletionReview}
      onOpenScenePreparation={handleOpenScenePreparation}
      onOpenSceneSession={handleOpenSceneSession}
      projectId={projectId}
    />
  );
}

function ProjectStorySceneRouteScreen(): JSX.Element {
  const { projectId, sceneId } = projectStorySceneRoute.useParams();
  const navigate = useNavigate();

  async function handleBackToProject(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  async function handleOpenScene(targetSceneId: string): Promise<void> {
    await navigate({ to: projectSessionPath(projectId, targetSceneId) });
  }

  return (
    <StorySceneScreen
      onBackToProject={handleBackToProject}
      onOpenScene={handleOpenScene}
      projectId={projectId}
      sceneId={sceneId}
    />
  );
}

function ProjectSessionRouteScreen(): JSX.Element {
  const { projectId, sessionId } = projectSessionRoute.useParams();
  const { messageId } = projectSessionRoute.useSearch();
  const navigate = useNavigate();

  async function handleNavigateToSessionMessage(
    targetMessageId: string,
    targetSessionId: string,
  ): Promise<void> {
    await navigate({
      to: projectSessionPath(projectId, targetSessionId),
      search: { messageId: targetMessageId },
    });
  }

  async function handleProjectDeleted(): Promise<void> {
    await navigate({ to: routePaths.projects });
  }

  async function handleBackToProject(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  async function handleOpenScene(targetSceneId: string): Promise<void> {
    await navigate({ to: projectSessionPath(projectId, targetSceneId) });
  }

  async function handleOpenCompletionReview(): Promise<void> {
    await navigate({ to: projectSessionCompletionReviewPath(projectId, sessionId) });
  }

  return (
    <ProjectSessionScreen
      highlightedMessageId={messageId}
      navigateToSessionMessage={handleNavigateToSessionMessage}
      onBackToProject={handleBackToProject}
      onOpenCompletionReview={handleOpenCompletionReview}
      onOpenScene={handleOpenScene}
      onProjectDeleted={handleProjectDeleted}
      projectId={projectId}
      sessionId={sessionId}
    />
  );
}

function ProjectSessionCompletionReviewRouteScreen(): JSX.Element {
  const { projectId, sessionId } = projectSessionCompletionReviewRoute.useParams();
  const navigate = useNavigate();

  async function handleBackToSession(): Promise<void> {
    await navigate({ to: projectSessionPath(projectId, sessionId) });
  }

  return (
    <StorySceneCompletionReviewScreen
      onApplied={handleBackToSession}
      onBackToSession={handleBackToSession}
      projectId={projectId}
      sessionId={sessionId}
    />
  );
}

export const routeTree = rootRoute.addChildren([
  indexRoute,
  setupRoute,
  healthRoute,
  healthStartupRoute,
  projectsRoute,
  newProjectRoute,
  projectRoute,
  projectStoryDraftRoute,
  projectStoryMapRoute,
  projectStoryWorldWikiRoute,
  projectStoryMemoryRoute,
  projectStoryParametersRoute,
  projectStoryProfileFieldCreateRoute,
  projectStoryProfileFieldEditRoute,
  projectStoryProfileFieldsRoute,
  projectStoryCharacterWikiRoute,
  projectStoryGroupWikiRoute,
  projectStoryLocationWikiRoute,
  projectStoryRelationRoute,
  projectStoryStorylineWikiRoute,
  projectStoryCanonWikiRoute,
  projectStoryItemWikiRoute,
  projectStorySpeciesWikiRoute,
  projectStoryMagicSystemWikiRoute,
  projectStoryScenesRoute,
  projectStorySceneRoute,
  projectSessionRoute,
  projectSessionCompletionReviewRoute,
  settingsRoute,
  libraryRoute,
  libraryGroupsRoute,
  libraryTemplateCreateRoute,
  libraryTemplateEditRoute,
]);
