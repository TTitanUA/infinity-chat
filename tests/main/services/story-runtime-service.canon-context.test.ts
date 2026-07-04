// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatMessage } from '@main/providers/types';
import { createStoryRuntimeService } from '@main/services/story-runtime-service';
import {
  createBackendFixture,
  createMockStoryProject,
  createTestProviderAdapterRegistry,
  readySceneSettings,
  setStorySettings,
} from './story-runtime-service.test-harness';

describe('story runtime service canon context', () => {
  it('adds scoped visible story canon to narrator, choices, context state, and trace diagnostics', async () => {
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        const text = JSON.stringify(input.messages);

        if (text.includes('scene-state continuity extraction pass')) {
          yield {
            type: 'delta',
            delta:
              '{"version":1,"stats":[],"flags":[],"scene":{},"debug":{"mechanicsUsed":[],"rationale":"No mechanics change."}}',
          };
        } else if (text.includes('Сгенерируй варианты следующего действия')) {
          yield {
            type: 'delta',
            delta:
              '{"choices":[{"label":"Спросить Анну","actionText":"Я спрашиваю Анну о фонтане.","tags":["canon-aware"],"risk":null,"tone":"quiet","mechanicHooks":{},"rationale":"Uses known canon."}]}',
          };
        } else {
          yield { type: 'delta', delta: 'Анна смотрит на фонтан внимательнее.' };
        }

        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      const otherSession = await fixture.backend.repositories.sessions.createSession({
        projectId: project.project.id,
        title: 'Другая сцена',
        settings: {
          story: readySceneSettings({
            sceneSetup: {
              ...readySceneSettings().sceneSetup!,
              confirmedAt: '2026-05-25T11:00:00.000Z',
            },
          }),
        },
      });
      const otherProject = await createMockStoryProject(fixture.backend);

      const anna = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'CANON_ANNA',
        summary: 'CANON_ANNA_SUMMARY remembers the courtyard fountain.',
      });
      const courtyard = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'location',
        label: 'CANON_COURTYARD',
        summary: 'CANON_COURTYARD_SUMMARY has the old dry fountain.',
      });
      // Снос entity-visibility: INSERT больше не указывает visibility вовсе — колонка (легаси,
      // миграций нет) молча получает SQL-default 'private' из миграции 0005. Раньше это выводило
      // бы сущность из канона; теперь active-сущность всегда мирознаема, только status решает
      // членство — эта сущность демонстрирует именно такой случай (физически private в БД).
      const legacyPrivateEntity = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'CANON_LEGACY_PRIVATE_ENTITY_NOW_VISIBLE',
        summary: 'CANON_LEGACY_PRIVATE_ENTITY_NOW_VISIBLE summary now enters canon.',
      });
      const archivedEntity = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'item',
        label: 'ARCHIVED_ENTITY_SECRET',
        summary: 'ARCHIVED_ENTITY_SECRET summary must stay out.',
      });

      await fixture.backend.repositories.storyCodex.archiveEntity({
        projectId: project.project.id,
        id: archivedEntity.id,
      });
      await fixture.backend.repositories.storyCodex.createEntity({
        projectId: otherProject.project.id,
        kindId: 'character',
        label: 'OTHER_PROJECT_ENTITY_SECRET',
        summary: 'OTHER_PROJECT_ENTITY_SECRET summary must stay out.',
      });
      await fixture.backend.repositories.storyCodex.createEvent({
        projectId: project.project.id,
        sessionId: null,
        summary: 'CANON_PROJECT_EVENT the fountain stopped working last spring.',
        entityLinks: [{ entityId: courtyard.id, role: 'place' }],
      });
      await fixture.backend.repositories.storyCodex.createEvent({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        summary: 'CANON_CURRENT_EVENT Anna noticed fresh water under the fountain.',
        entityLinks: [{ entityId: anna.id, role: 'witness' }],
      });
      await fixture.backend.repositories.storyCodex.createEvent({
        projectId: project.project.id,
        sessionId: otherSession.id,
        summary: 'OTHER_SESSION_EVENT_SECRET belongs to another scene.',
        entityLinks: [{ entityId: anna.id, role: 'witness' }],
      });
      await fixture.backend.repositories.storyCodex.createEvent({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        status: 'draft',
        summary: 'DRAFT_EVENT_SECRET is not canon yet.',
        entityLinks: [{ entityId: anna.id, role: 'witness' }],
      });
      await fixture.backend.repositories.storyCodex.createRelation({
        projectId: project.project.id,
        sourceEntityId: anna.id,
        targetEntityId: courtyard.id,
        relationType: 'CANON_RELATION_GUARDS',
        reachJson: { all: true, holders: [] },
      });
      await fixture.backend.repositories.storyCodex.createRelation({
        projectId: project.project.id,
        sourceEntityId: anna.id,
        targetEntityId: courtyard.id,
        relationType: 'PRIVATE_RELATION_SECRET',
        reachJson: { all: false, holders: [] },
      });
      await fixture.backend.repositories.storyCodex.createRelation({
        projectId: project.project.id,
        sourceEntityId: anna.id,
        targetEntityId: legacyPrivateEntity.id,
        relationType: 'RELATION_TO_PRIVATE_ENTITY_SECRET',
        reachJson: { all: true, holders: [] },
      });

      const result = await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я спрашиваю Анну про фонтан.',
        },
        vi.fn(),
      );
      await fixture.backend.services.storyRuntime.generateChoices({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        assistantMessageId: result.assistantMessage.id,
      });

      const narratorRequest = capturedMessages.find((messages) => {
        const text = JSON.stringify(messages);
        return (
          text.includes('Story project setup') &&
          !text.includes('scene-state continuity extraction pass') &&
          !text.includes('Сгенерируй варианты следующего действия')
        );
      });
      const choiceRequest = capturedMessages.find((messages) =>
        JSON.stringify(messages).includes('Сгенерируй варианты следующего действия'),
      );
      const narratorText = JSON.stringify(narratorRequest);
      const choiceText = JSON.stringify(choiceRequest);

      for (const text of [narratorText, choiceText]) {
        expect(text).toContain('Контекст канона истории');
        expect(text).toContain(`CANON_ANNA (${anna.ref_slug})`);
        expect(text).toContain(`CANON_COURTYARD (${courtyard.ref_slug})`);
        expect(text).toContain('CANON_PROJECT_EVENT');
        expect(text).toContain('CANON_CURRENT_EVENT');
        expect(text).toContain(`place=CANON_COURTYARD (${courtyard.ref_slug})`);
        expect(text).toContain(`witness=CANON_ANNA (${anna.ref_slug})`);
        // Связи в канон-контекст больше не входят (Ф2/П5): канон = плоские мирознаемые факты,
        // связи живут per-holder и в общий канон-блок не попадают ни в каком виде.
        expect(text).not.toContain('Связи:');
        expect(text).not.toContain('CANON_RELATION_GUARDS');
        expect(text).not.toContain(anna.id);
        expect(text).not.toContain(courtyard.id);
        // Легаси visibility='private' больше не выводит active-сущность из канона (снос
        // entity-visibility) — только status решает членство.
        expect(text).toContain('CANON_LEGACY_PRIVATE_ENTITY_NOW_VISIBLE');
        expect(text).not.toContain('ARCHIVED_ENTITY_SECRET');
        expect(text).not.toContain('OTHER_PROJECT_ENTITY_SECRET');
        expect(text).not.toContain('OTHER_SESSION_EVENT_SECRET');
        expect(text).not.toContain('DRAFT_EVENT_SECRET');
        expect(text).not.toContain('PRIVATE_RELATION_SECRET');
        expect(text).not.toContain('RELATION_TO_PRIVATE_ENTITY_SECRET');
      }

      const contextState = await fixture.backend.services.storyRuntime.getContextState({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      expect(contextState.preview.segments).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: 'storyCanon',
            label: 'Story canon',
            included: true,
          }),
        ]),
      );
      expect(contextState.lastRun?.segments).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: 'storyCanon' })]),
      );

      const trace = await fixture.backend.services.messageTraces.get({
        sessionId: project.defaultSession.id,
        assistantMessageId: result.assistantMessage.id,
      });
      const traceText = JSON.stringify(trace);

      expect(trace?.graph.nodes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: 'contextAssembly', kind: 'contextAssembly' }),
          expect.objectContaining({ id: 'providerRequest', kind: 'providerRequest' }),
        ]),
      );
      expect(traceText).toContain('[redacted:story-canon]');
      expect(traceText).not.toContain('CANON_ANNA_SUMMARY');
      expect(traceText).not.toContain('CANON_PROJECT_EVENT');
    } finally {
      await fixture.cleanup();
    }
  });

  it('prioritizes semantic story canon hits inside the existing story canon segment', async () => {
    const capturedMessages: ProviderChatMessage[][] = [];
    const fakeAdapter: ProviderAdapter = {
      kind: 'mock',
      listModels: async () => [],
      async *streamChat(input) {
        capturedMessages.push([...input.messages]);
        const text = JSON.stringify(input.messages);

        if (text.includes('scene-state continuity extraction pass')) {
          yield {
            type: 'delta',
            delta:
              '{"version":1,"stats":[],"flags":[],"scene":{},"debug":{"mechanicsUsed":[],"rationale":"No mechanics change."}}',
          };
        } else {
          yield { type: 'delta', delta: 'Анна вспоминает важную деталь.' };
        }

        yield { type: 'completed', finishReason: 'stop' };
      },
    };
    const fixture = await createBackendFixture();
    const storyCanonSemanticRetriever = {
      retrieve: vi.fn(async () => ({
        entityIds: [] as string[],
        eventIds: [] as string[],
        scores: {},
      })),
    };

    try {
      const project = await createMockStoryProject(fixture.backend);
      await setStorySettings(fixture.backend, project.defaultSession.id, readySceneSettings());
      for (let index = 0; index < 82; index += 1) {
        await fixture.backend.repositories.storyCodex.createEntity({
          projectId: project.project.id,
          kindId: 'character',
          label: `IRRELEVANT_${String(index).padStart(2, '0')}`,
          name: `IRRELEVANT_${String(index).padStart(2, '0')}`,
          summary: 'Фоновая запись кодекса.',
        });
      }
      const relevant = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'ZZZ_SEMANTIC_RELEVANT_ENTITY',
        summary: 'Эта запись должна попасть в story canon через semantic hit.',
      });
      storyCanonSemanticRetriever.retrieve.mockResolvedValue({
        entityIds: [relevant.id],
        eventIds: [],
        scores: { [relevant.id]: 0.97 },
      });
      const runtime = createStoryRuntimeService(
        fixture.backend.repositories,
        createTestProviderAdapterRegistry(() => fakeAdapter),
        undefined,
        { storyCanonSemanticRetriever },
      );

      await runtime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content: 'Я спрашиваю Анну о старом фонтане.',
        },
        vi.fn(),
      );

      const narratorRequest = capturedMessages.find((messages) => {
        const text = JSON.stringify(messages);

        return (
          text.includes('Story project setup') &&
          !text.includes('scene-state continuity extraction pass')
        );
      });
      const narratorText = JSON.stringify(narratorRequest);

      expect(storyCanonSemanticRetriever.retrieve).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          query: expect.stringContaining('Я спрашиваю Анну о старом фонтане.'),
        }),
      );
      expect(narratorText).toContain('Контекст канона истории');
      expect(narratorText).toContain('ZZZ_SEMANTIC_RELEVANT_ENTITY');
    } finally {
      await fixture.cleanup();
    }
  });
});
