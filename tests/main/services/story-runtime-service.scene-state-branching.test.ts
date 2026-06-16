// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import {
  createBackendFixture,
  createMockStoryProject,
  readySceneSettings,
  readStoryMechanicsMetadata,
  setStorySettings,
} from './story-runtime-service.test-harness';

describe('story runtime service scene-state branching integrity', () => {
  it('restores the legacy scene-state snapshot when rolling back a branch', async () => {
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter = createNarratorAdapter(capturedMessages);
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const seeded = await seedReadySceneWithTwoLegacyDeltas(fixture.backend);

      expect(seeded.secondLegacy.snapshot.revision).toBe(2);
      await expectCurrentSnapshotToEqual(fixture.backend, seeded.secondLegacy.snapshot);

      const result = await fixture.backend.services.storyRuntime.rollbackToMessage(
        {
          projectId: seeded.projectId,
          sessionId: seeded.sessionId,
          targetUserMessageId: seeded.secondUser.id,
          content: 'Second action, revised.',
        },
        vi.fn(),
      );
      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: seeded.sessionId,
        limit: 10,
      });
      const deltas = await fixture.backend.repositories.storyState.listDeltasForSession(
        seeded.sessionId,
      );

      expect(messages.map((message) => message.content)).toEqual([
        'First action.',
        'First legacy assistant.',
        'Second action, revised.',
        'Narrator branch 1',
      ]);
      expect(messages.some((message) => message.id === seeded.secondAssistant.id)).toBe(false);
      expect(result.assistantMessage.id).not.toBe(seeded.secondAssistant.id);
      expect(result.assistantMessage.content).toBe('Narrator branch 1');
      expect(deltas.map((delta) => delta.id)).toEqual([seeded.firstLegacy.delta.id]);
      await expectCurrentSnapshotToEqual(fixture.backend, seeded.firstLegacy.snapshot);
      expect(readStoryMechanicsMetadata(result.assistantMessage)).toBeUndefined();
      expect(capturedMessages).toHaveLength(1);
    } finally {
      await fixture.cleanup();
    }
  });

  it('restores the legacy scene-state snapshot when regenerating a branch', async () => {
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter = createNarratorAdapter(capturedMessages);
    const fixture = await createBackendFixture({ get: () => fakeAdapter });
    const instructions = 'Make the regenerated answer quieter.';

    try {
      const seeded = await seedReadySceneWithTwoLegacyDeltas(fixture.backend);

      expect(seeded.secondLegacy.snapshot.revision).toBe(2);
      await expectCurrentSnapshotToEqual(fixture.backend, seeded.secondLegacy.snapshot);

      const result = await fixture.backend.services.storyRuntime.regenerateAssistantMessage(
        {
          projectId: seeded.projectId,
          sessionId: seeded.sessionId,
          assistantMessageId: seeded.secondAssistant.id,
          instructions,
        },
        vi.fn(),
      );
      const messages = await fixture.backend.services.messages.listRecent({
        sessionId: seeded.sessionId,
        limit: 10,
      });
      const deltas = await fixture.backend.repositories.storyState.listDeltasForSession(
        seeded.sessionId,
      );

      expect(messages.map((message) => message.content)).toEqual([
        'First action.',
        'First legacy assistant.',
        'Second action.',
        'Narrator branch 1',
      ]);
      expect(messages.some((message) => message.id === seeded.secondAssistant.id)).toBe(false);
      expect(result.assistantMessage.id).not.toBe(seeded.secondAssistant.id);
      expect(result.assistantMessage.content).toBe('Narrator branch 1');
      expect(deltas.map((delta) => delta.id)).toEqual([seeded.firstLegacy.delta.id]);
      await expectCurrentSnapshotToEqual(fixture.backend, seeded.firstLegacy.snapshot);
      expect(JSON.stringify(capturedMessages)).toContain(instructions);
      expect(JSON.stringify(messages)).not.toContain(instructions);
      expect(readStoryMechanicsMetadata(result.assistantMessage)).toBeUndefined();
      expect(capturedMessages).toHaveLength(1);
    } finally {
      await fixture.cleanup();
    }
  });
});

function createNarratorAdapter(capturedMessages: ProviderChatMessage[][]): ProviderAdapter {
  return {
    kind: 'mock',
    listModels: async () => [],
    async *streamChat(input) {
      if (JSON.stringify(input.messages).includes('следишь за непрерывностью сцены')) {
        yield { type: 'delta', delta: '{"location":null,"newFacts":[]}' };
        yield { type: 'completed', finishReason: 'stop' };
        return;
      }
      capturedMessages.push([...input.messages]);
      yield { type: 'delta', delta: `Narrator branch ${capturedMessages.length}` };
      yield { type: 'completed', finishReason: 'stop' };
    },
  };
}

async function seedReadySceneWithTwoLegacyDeltas(
  backend: Awaited<ReturnType<typeof createBackendFixture>>['backend'],
) {
  const project = await createMockStoryProject(backend);
  const readySettings = readySceneSettings();
  await setStorySettings(backend, project.defaultSession.id, readySettings);

  const initialSnapshot = await backend.repositories.storyState.getOrCreateInitialSnapshot({
    projectId: project.project.id,
    sessionId: project.defaultSession.id,
    projectSettings: project.storySettings,
    sceneSetup: readySettings.sceneSetup!,
  });
  const firstUser = await backend.repositories.messages.appendMessage({
    projectId: project.project.id,
    sessionId: project.defaultSession.id,
    role: 'user',
    content: 'First action.',
    status: 'complete',
  });
  const firstAssistant = await backend.repositories.messages.appendMessage({
    projectId: project.project.id,
    sessionId: project.defaultSession.id,
    role: 'assistant',
    content: 'First legacy assistant.',
    status: 'complete',
  });
  const firstLegacy = await backend.repositories.storyState.applyDelta({
    projectId: project.project.id,
    sessionId: project.defaultSession.id,
    userMessageId: firstUser.id,
    assistantMessageId: firstAssistant.id,
    baseSnapshotId: initialSnapshot.id,
    delta: {
      version: 1,
      stats: [{ id: 'trust', value: 1, reason: 'First branch state.' }],
      flags: [{ id: 'knowsFountainRumor', value: true }],
      debug: { mechanicsUsed: ['trust'], rationale: 'First legacy branch delta.' },
    },
  });
  const secondUser = await backend.repositories.messages.appendMessage({
    projectId: project.project.id,
    sessionId: project.defaultSession.id,
    role: 'user',
    content: 'Second action.',
    status: 'complete',
  });
  const secondAssistant = await backend.repositories.messages.appendMessage({
    projectId: project.project.id,
    sessionId: project.defaultSession.id,
    role: 'assistant',
    content: 'Second legacy assistant.',
    status: 'complete',
  });
  const secondLegacy = await backend.repositories.storyState.applyDelta({
    projectId: project.project.id,
    sessionId: project.defaultSession.id,
    userMessageId: secondUser.id,
    assistantMessageId: secondAssistant.id,
    baseSnapshotId: firstLegacy.snapshot.id,
    delta: {
      version: 1,
      stats: [{ id: 'curiosity', value: 3, reason: 'Second branch state.' }],
      flags: [{ id: 'openedCourtyardGate', value: true }],
      debug: { mechanicsUsed: ['curiosity'], rationale: 'Second legacy branch delta.' },
    },
  });

  return {
    firstAssistant,
    firstLegacy,
    firstUser,
    projectId: project.project.id,
    secondAssistant,
    secondLegacy,
    secondUser,
    sessionId: project.defaultSession.id,
  };
}

async function expectCurrentSnapshotToEqual(
  backend: Awaited<ReturnType<typeof createBackendFixture>>['backend'],
  expectedSnapshot: Awaited<
    ReturnType<typeof backend.repositories.storyState.getOrCreateInitialSnapshot>
  >,
) {
  const currentSnapshot = await backend.repositories.storyState.getCurrentSnapshot({
    projectId: expectedSnapshot.project_id,
    sessionId: expectedSnapshot.session_id,
  });

  expect(currentSnapshot).toEqual(expectedSnapshot);
}
