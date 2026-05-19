// @vitest-environment node

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const packageJson = require('../../package.json') as {
  readonly scripts: Record<string, string>;
};

describe('Docker backend stack scripts', () => {
  it('exposes stable dev stack commands', () => {
    expect(packageJson.scripts['docker:dev:up']).toBe(
      'docker compose -f docker-compose.dev.yml up -d --build',
    );
    expect(packageJson.scripts['docker:dev:down']).toBe(
      'docker compose -f docker-compose.dev.yml down',
    );
    expect(packageJson.scripts['docker:dev:ps']).toBe(
      'docker compose -f docker-compose.dev.yml ps',
    );
    expect(packageJson.scripts['docker:dev:logs']).toBe(
      'docker compose -f docker-compose.dev.yml logs -f',
    );
  });
});
