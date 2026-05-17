/* eslint-disable react-refresh/only-export-components -- TanStack Router registration exports router values from this TSX module. */
import type { JSX } from 'react';
import {
  RouterProvider,
  createHashHistory,
  createRouter,
  type RouterHistory,
} from '@tanstack/react-router';
import { routeTree } from './routes';

export function createAppRouter(history: RouterHistory = createHashHistory()) {
  return createRouter({
    history,
    routeTree,
  });
}

export const appRouter = createAppRouter();

export function AppRouterProvider(): JSX.Element {
  return <RouterProvider router={appRouter} />;
}

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof appRouter;
  }
}
