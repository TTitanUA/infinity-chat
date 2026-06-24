// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { TokenizerRuntime } from '@main/chat/tokenizer-runtime';
import {
  prepareStoryRegenerateAssistantTurn,
  prepareStoryRollbackTurn,
} from '@main/story/story-runtime-branching';
import {
  createBackendFixture,
  createMockStoryProject,
  readySceneSettings,
  setStorySettings,
} from '../services/story-runtime-service.test-harness';

describe('story runtime branching setup', () => {
  it('prepares rollback by replacing the target user message and deleting later branch messages', async () => {
    const tokenizerRuntime: TokenizerRuntime = {
      countText: vi.fn(async (input) => ({
        tokens: 23,
        source: 'exact',
        profile: input.profile ?? { kind: 'estimated' },
        tokenizer: {
          id: 'test-tokenizer',
          family: 'test',
          version: 1,
        },
      })),
      countMessages: vi.fn(async (input) => ({
        tokens: input.messages.length,
        source: 'exact',
        profile: input.profile ?? { kind: 'estimated' },
        tokenizer: {
          id: 'test-tokenizer',
          family: 'test',
          version: 1,
        },
      })),
    };
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);

      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());

      const targetUserMessage = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Я смотрю на фонтан.',
        status: 'complete',
      });
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Фонтан отвечает тихим светом.',
        status: 'complete',
      });
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Эта ветка должна исчезнуть.',
        status: 'complete',
      });

      const result = await prepareStoryRollbackTurn({
        repositories: fixture.backend.repositories,
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        targetUserMessageId: targetUserMessage.id,
        content: 'Я отступаю от фонтана.',
        tokenizerRuntime,
      });
      const remainingMessages = await fixture.backend.repositories.messages.listRecentMessages(
        project.defaultSession.id,
        10,
      );

      expect(tokenizerRuntime.countText).toHaveBeenCalledWith({
        text: 'Я отступаю от фонтана.',
        profile: { kind: 'estimated' },
      });
      expect(result.project.id).toBe(project.project.id);
      expect(result.session.id).toBe(project.defaultSession.id);
      expect(result.responsePlan.modelSelection.chatModel.id).toBe(project.project.chatModelId);
      expect(result.userMessage.id).toBe(targetUserMessage.id);
      expect(result.userMessage.content).toBe('Я отступаю от фонтана.');
      expect(result.userMessage.token_count).toBe(23);
      expect(remainingMessages.map((message) => message.id)).toEqual([targetUserMessage.id]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('prepares regenerate by selecting the nearest previous complete user message and deleting the assistant branch', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);

      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());

      const userMessage = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Я прислушиваюсь к подъезду.',
        status: 'complete',
      });
      const assistantMessage = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'В подъезде кто-то задерживает дыхание.',
        status: 'complete',
      });
      await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Эта альтернативная ветка должна исчезнуть.',
        status: 'complete',
      });

      const result = await prepareStoryRegenerateAssistantTurn({
        repositories: fixture.backend.repositories,
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        assistantMessageId: assistantMessage.id,
      });
      const remainingMessages = await fixture.backend.repositories.messages.listRecentMessages(
        project.defaultSession.id,
        10,
      );

      expect(result.project.id).toBe(project.project.id);
      expect(result.session.id).toBe(project.defaultSession.id);
      expect(result.responsePlan.modelSelection.chatModel.id).toBe(project.project.chatModelId);
      expect(result.userMessage.id).toBe(userMessage.id);
      expect(result.userMessage.content).toBe('Я прислушиваюсь к подъезду.');
      expect(remainingMessages.map((message) => message.id)).toEqual([userMessage.id]);
    } finally {
      await fixture.cleanup();
    }
  });

  it('deletes the discarded branch psyche proposals on regenerate instead of orphaning them', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);

      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());

      const holder = await fixture.backend.services.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Макс',
        summary: 'Лидер деревенской компании.',
        visibility: 'assistant-visible',
        attributes: { name: 'Макс' },
      });

      const userMessage = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'user',
        content: 'Я зову Макса.',
        status: 'complete',
      });
      const assistantMessage = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Макс лениво поворачивается.',
        status: 'complete',
      });

      await fixture.backend.repositories.storySubjective.createProposal({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        holderEntityId: holder.id,
        kind: 'currentThought',
        stateKey: 'default',
        proposedValue: {
          summary: 'Артем сегодня дерзкий — надо приструнить.',
          evidence: [],
          confidence: 0.6,
          polarity: 0,
          band: null,
          details: {},
        },
        source: 'agent',
        assistantMessageId: assistantMessage.id,
        userMessageId: userMessage.id,
      });

      const before = await fixture.backend.repositories.storySubjective.listPendingProposals({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });
      expect(before).toHaveLength(1);

      await prepareStoryRegenerateAssistantTurn({
        repositories: fixture.backend.repositories,
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        assistantMessageId: assistantMessage.id,
      });

      const after = await fixture.backend.repositories.storySubjective.listPendingProposals({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });
      // Удалены вместе с веткой, а не осиротели (source_message_id → NULL) в очереди ревью.
      expect(after).toHaveLength(0);
    } finally {
      await fixture.cleanup();
    }
  });
});
