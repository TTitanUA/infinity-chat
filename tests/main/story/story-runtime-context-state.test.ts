// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { getStoryRuntimeContextState } from '@main/story/story-runtime-context-state';
import {
  createBackendFixture,
  createMockStoryProject,
  readySceneSettings,
  setStorySettings,
} from '../services/story-runtime-service.test-harness';

describe('story runtime context state', () => {
  it('previews prepared Story scene context without creating a state snapshot', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());

      await expect(
        fixture.backend.repositories.storyState.getCurrentSnapshot({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
        }),
      ).resolves.toBeNull();

      const contextState = await getStoryRuntimeContextState({
        repositories: fixture.backend.repositories,
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      expect(contextState.preview.segments).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: 'systemPrompt' }),
          expect.objectContaining({ id: 'storyCanon' }),
        ]),
      );
      await expect(
        fixture.backend.repositories.storyState.getCurrentSnapshot({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
        }),
      ).resolves.toBeNull();
    } finally {
      await fixture.cleanup();
    }
  });

  it('falls back to chat context state for draft Story scenes', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);

      const contextState = await getStoryRuntimeContextState({
        repositories: fixture.backend.repositories,
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      expect(contextState.model).toMatchObject({
        id: project.project.chatModelId,
        source: 'project',
      });
      expect(contextState.preview.segments).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: 'systemPrompt' })]),
      );
      expect(contextState.preview.segments).not.toEqual(
        expect.arrayContaining([expect.objectContaining({ id: 'storyCanon' })]),
      );
    } finally {
      await fixture.cleanup();
    }
  });
});
