import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// The server Docker image installs production deps from the ROOT package.json
// with `npm ci --omit=dev --no-workspaces` (see docker/server/Dockerfile). That
// flag deliberately ignores the packages/* workspaces so the image never ships
// the web SPA's React stack. The consequence: every runtime dependency the
// @infinity/server bundle needs must ALSO be declared at the repo root, at the
// same version. This test guards against drift between the two manifests.
//
// @infinity/shared is excluded: the Vite SSR build inlines it into the bundle
// (alias-resolved), so it is never required as a node_modules package at runtime.

function readJson(relativePath: string): { dependencies?: Record<string, string> } {
  return JSON.parse(readFileSync(resolve(process.cwd(), relativePath), 'utf8'));
}

describe('server runtime manifest', () => {
  const rootDeps = readJson('package.json').dependencies ?? {};
  const serverDeps = readJson('packages/server/package.json').dependencies ?? {};
  const bundledWorkspaceDeps = new Set(['@infinity/shared']);

  const externalServerDeps = Object.entries(serverDeps).filter(
    ([name]) => !bundledWorkspaceDeps.has(name),
  );

  it('mirrors every external @infinity/server runtime dep at the repo root', () => {
    for (const [name, version] of externalServerDeps) {
      expect(rootDeps[name], `root package.json must declare ${name} for the server image`).toBe(
        version,
      );
    }
  });

  it('keeps the root production manifest free of the web SPA stack', () => {
    const webOnly = ['react', 'react-dom', '@xyflow/react', 'lucide-react', 'zustand'];

    for (const name of webOnly) {
      expect(rootDeps[name], `${name} belongs to @infinity/web, not the server image`).toBeUndefined();
    }
  });
});
