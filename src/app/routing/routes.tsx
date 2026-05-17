/* eslint-disable react-refresh/only-export-components -- Code-based TanStack routes colocate route objects and route components. */
import type { JSX } from 'react';
import { Outlet, createRootRoute, createRoute } from '@tanstack/react-router';
import { AppShell } from '@app/shell/AppShell';
import { HealthScreen } from '@features/health/HealthScreen';
import { NewProjectScreen } from '@features/projects/NewProjectScreen';
import { ProjectScreen } from '@features/projects/ProjectScreen';
import { ProjectSessionScreen } from '@features/projects/ProjectSessionScreen';
import { ProjectsScreen } from '@features/projects/ProjectsScreen';
import { SettingsScreen } from '@features/settings/SettingsScreen';
import { SetupScreen } from '@features/setup/SetupScreen';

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
  component: SetupScreen,
});

const healthRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/health',
  component: HealthScreen,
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

const projectSessionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId/sessions/$sessionId',
  component: ProjectSessionRouteScreen,
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: SettingsScreen,
});

function RootLayout(): JSX.Element {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}

function ProjectRouteScreen(): JSX.Element {
  const { projectId } = projectRoute.useParams();

  return <ProjectScreen projectId={projectId} />;
}

function ProjectSessionRouteScreen(): JSX.Element {
  const { projectId, sessionId } = projectSessionRoute.useParams();

  return <ProjectSessionScreen projectId={projectId} sessionId={sessionId} />;
}

export const routeTree = rootRoute.addChildren([
  indexRoute,
  setupRoute,
  healthRoute,
  projectsRoute,
  newProjectRoute,
  projectRoute,
  projectSessionRoute,
  settingsRoute,
]);
