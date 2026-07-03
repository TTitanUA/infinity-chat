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
  projectStoryCanonPath,
  projectStoryCharacterPath,
  projectStoryCharacterWikiPath,
  projectStoryGroupPath,
  projectStoryGroupWikiPath,
  projectStoryLocationPath,
  projectStoryLocationWikiPath,
  projectStoryProfileFieldCreatePath,
  projectStoryProfileFieldEditPath,
  projectStoryProfileFieldsPath,
  projectStoryRelationPath,
  projectStoryStorylinePath,
  routePaths,
} from '@app/routing/routePaths';
import { AppShell } from '@app/shell/AppShell';
import { HealthScreen } from '@features/health/HealthScreen';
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
  StoryCanonScreen,
  StoryCharacterScreen,
  StoryDraftScreen,
  StoryEntityWikiScreen,
  StoryGroupScreen,
  StoryLocationScreen,
  StoryMapScreen,
  StoryParametersScreen,
  StoryProfileFieldCreateScreen,
  StoryProfileFieldsScreen,
  StoryRelationScreen,
  StorySceneCompletionReviewScreen,
  StorySceneScreen,
  StoryStorylineScreen,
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

const projectStoryCharacterRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/characters/$characterId',
  component: ProjectStoryCharacterRouteScreen,
});

const projectStoryCharacterWikiRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/characters/$characterId/wiki',
  component: ProjectStoryCharacterWikiRouteScreen,
});

const projectStoryGroupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/groups/$groupId',
  component: ProjectStoryGroupRouteScreen,
});

const projectStoryGroupWikiRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/groups/$groupId/wiki',
  component: ProjectStoryGroupWikiRouteScreen,
});

const projectStoryLocationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/locations/$locationId',
  component: ProjectStoryLocationRouteScreen,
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
});

const projectStoryStorylineRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/storylines/$storylineId',
  component: ProjectStoryStorylineRouteScreen,
});

const projectStoryCanonRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/story/canon/$canonId',
  component: ProjectStoryCanonRouteScreen,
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

  return (
    <StoryAttributeLibraryScreen onBack={handleBack} onCreate={handleCreate} onEdit={handleEdit} />
  );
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

  function handleBackToProject(): void {
    void navigate({ to: projectPath(projectId) });
  }

  function handleOpenRelation(relationId: string): void {
    void navigate({ to: projectStoryRelationPath(projectId, relationId) });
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

  return (
    <StoryProfileFieldsScreen
      kindId={kindId}
      onBackToProject={handleBackToProject}
      onCreateField={handleCreateField}
      onEditField={handleEditField}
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

function ProjectStoryCharacterRouteScreen(): JSX.Element {
  const { characterId, projectId } = projectStoryCharacterRoute.useParams();
  const navigate = useNavigate();

  async function handleBackToProject(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  async function handleOpenProfileFields(): Promise<void> {
    await navigate({ to: projectStoryProfileFieldsPath(projectId, 'character') });
  }

  async function handleOpenWiki(): Promise<void> {
    await navigate({ to: projectStoryCharacterWikiPath(projectId, characterId) });
  }

  return (
    <StoryCharacterScreen
      characterId={characterId}
      onOpenProfileFields={handleOpenProfileFields}
      onOpenWiki={handleOpenWiki}
      onBackToProject={handleBackToProject}
      projectId={projectId}
    />
  );
}

// Общая фабрика TOC-обработчика для всех трёх вики-роутов (character/group/location): выбор
// сущности в оглавлении кодекса ведёт на её вики, если вики для этого вида есть, иначе — на
// классический экран вида. kindId без экрана вовсе (item/species/magic-system) — no-op, для них
// навигация ещё не построена нигде в приложении.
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

    if (kindId === 'rule') {
      await navigate({ to: projectStoryCanonPath(projectId, entityId) });
      return;
    }

    if (kindId === 'quest') {
      await navigate({ to: projectStoryStorylinePath(projectId, entityId) });
    }
  };
}

function ProjectStoryCharacterWikiRouteScreen(): JSX.Element {
  const { characterId, projectId } = projectStoryCharacterWikiRoute.useParams();
  const navigate = useNavigate();
  const handleOpenEntity = createCodexEntityNavigator(navigate, projectId);

  async function handleBackToProject(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  async function handleOpenClassic(): Promise<void> {
    await navigate({ to: projectStoryCharacterPath(projectId, characterId) });
  }

  return (
    <StoryEntityWikiScreen
      entityId={characterId}
      kindId="character"
      onBackToProject={handleBackToProject}
      onOpenClassic={handleOpenClassic}
      onOpenEntity={handleOpenEntity}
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

function ProjectStoryGroupRouteScreen(): JSX.Element {
  const { groupId, projectId } = projectStoryGroupRoute.useParams();
  const navigate = useNavigate();

  async function handleBackToProject(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  async function handleOpenProfileFields(): Promise<void> {
    await navigate({ to: projectStoryProfileFieldsPath(projectId, 'faction') });
  }

  async function handleOpenWiki(): Promise<void> {
    await navigate({ to: projectStoryGroupWikiPath(projectId, groupId) });
  }

  return (
    <StoryGroupScreen
      groupId={groupId}
      onOpenProfileFields={handleOpenProfileFields}
      onOpenWiki={handleOpenWiki}
      onBackToProject={handleBackToProject}
      projectId={projectId}
    />
  );
}

function ProjectStoryGroupWikiRouteScreen(): JSX.Element {
  const { groupId, projectId } = projectStoryGroupWikiRoute.useParams();
  const navigate = useNavigate();
  const handleOpenEntity = createCodexEntityNavigator(navigate, projectId);

  async function handleBackToProject(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  async function handleOpenClassic(): Promise<void> {
    await navigate({ to: projectStoryGroupPath(projectId, groupId) });
  }

  return (
    <StoryEntityWikiScreen
      entityId={groupId}
      kindId="faction"
      onBackToProject={handleBackToProject}
      onOpenClassic={handleOpenClassic}
      onOpenEntity={handleOpenEntity}
      projectId={projectId}
    />
  );
}

function ProjectStoryLocationRouteScreen(): JSX.Element {
  const { locationId, projectId } = projectStoryLocationRoute.useParams();
  const navigate = useNavigate();

  async function handleBackToProject(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  async function handleOpenProfileFields(): Promise<void> {
    await navigate({ to: projectStoryProfileFieldsPath(projectId, 'location') });
  }

  async function handleOpenWiki(): Promise<void> {
    await navigate({ to: projectStoryLocationWikiPath(projectId, locationId) });
  }

  return (
    <StoryLocationScreen
      locationId={locationId}
      onOpenProfileFields={handleOpenProfileFields}
      onOpenWiki={handleOpenWiki}
      onBackToProject={handleBackToProject}
      projectId={projectId}
    />
  );
}

function ProjectStoryLocationWikiRouteScreen(): JSX.Element {
  const { locationId, projectId } = projectStoryLocationWikiRoute.useParams();
  const navigate = useNavigate();
  const handleOpenEntity = createCodexEntityNavigator(navigate, projectId);

  async function handleBackToProject(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  async function handleOpenClassic(): Promise<void> {
    await navigate({ to: projectStoryLocationPath(projectId, locationId) });
  }

  return (
    <StoryEntityWikiScreen
      entityId={locationId}
      kindId="location"
      onBackToProject={handleBackToProject}
      onOpenClassic={handleOpenClassic}
      onOpenEntity={handleOpenEntity}
      projectId={projectId}
    />
  );
}

function ProjectStoryRelationRouteScreen(): JSX.Element {
  const { projectId, relationId } = projectStoryRelationRoute.useParams();
  const navigate = useNavigate();

  async function handleBackToProject(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  return (
    <StoryRelationScreen
      onBackToProject={handleBackToProject}
      projectId={projectId}
      relationId={relationId}
    />
  );
}

function ProjectStoryStorylineRouteScreen(): JSX.Element {
  const { projectId, storylineId } = projectStoryStorylineRoute.useParams();
  const navigate = useNavigate();

  async function handleBackToProject(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  async function handleOpenProfileFields(): Promise<void> {
    await navigate({ to: projectStoryProfileFieldsPath(projectId, 'quest') });
  }

  return (
    <StoryStorylineScreen
      onBackToProject={handleBackToProject}
      onOpenProfileFields={handleOpenProfileFields}
      projectId={projectId}
      storylineId={storylineId}
    />
  );
}

function ProjectStoryCanonRouteScreen(): JSX.Element {
  const { canonId, projectId } = projectStoryCanonRoute.useParams();
  const navigate = useNavigate();

  async function handleBackToProject(): Promise<void> {
    await navigate({ to: projectPath(projectId) });
  }

  async function handleOpenProfileFields(): Promise<void> {
    await navigate({ to: projectStoryProfileFieldsPath(projectId, 'rule') });
  }

  return (
    <StoryCanonScreen
      canonId={canonId}
      onBackToProject={handleBackToProject}
      onOpenProfileFields={handleOpenProfileFields}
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
  projectStoryMemoryRoute,
  projectStoryParametersRoute,
  projectStoryProfileFieldCreateRoute,
  projectStoryProfileFieldEditRoute,
  projectStoryProfileFieldsRoute,
  projectStoryCharacterRoute,
  projectStoryCharacterWikiRoute,
  projectStoryGroupRoute,
  projectStoryGroupWikiRoute,
  projectStoryLocationRoute,
  projectStoryLocationWikiRoute,
  projectStoryRelationRoute,
  projectStoryStorylineRoute,
  projectStoryCanonRoute,
  projectStorySceneRoute,
  projectSessionRoute,
  projectSessionCompletionReviewRoute,
  settingsRoute,
  libraryRoute,
  libraryTemplateCreateRoute,
  libraryTemplateEditRoute,
]);
