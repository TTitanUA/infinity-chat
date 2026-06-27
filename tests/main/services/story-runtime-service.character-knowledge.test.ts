// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createBackendFixture, createMockStoryProject } from './story-runtime-service.test-harness';

describe('story runtime service character scene knowledge', () => {
  it('assembles the character-known relations, canon and seed memories with the firewall held', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);
      const repositories = fixture.backend.repositories;

      const max = await repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'KNOW_MAX',
        name: 'Макс',
        summary: 'KNOW_MAX_SUMMARY дерзкий лидер двора.',
        visibility: 'assistant-visible',
      });
      const alina = await repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'KNOW_ALINA',
        summary: 'KNOW_ALINA_SUMMARY сестра Макса.',
        visibility: 'assistant-visible',
      });
      const privateEntity = await repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'KNOW_PRIVATE_SECRET',
        summary: 'KNOW_PRIVATE_SECRET must stay out of canon.',
        visibility: 'private',
      });

      // Мирознаемая связь-родство (reach.all) — гарантированный факт всем, кто в сцене.
      await repositories.storyCodex.createRelation({
        projectId: project.project.id,
        sourceEntityId: max.id,
        targetEntityId: alina.id,
        relationType: 'сестра',
        reachJson: { all: true, holders: [] },
      });
      // Приватная связь-секрет, где Макс — сторона: доходит только до Макса.
      await repositories.storyCodex.createRelation({
        projectId: project.project.id,
        sourceEntityId: max.id,
        targetEntityId: privateEntity.id,
        relationType: 'KNOW_MAX_SECRET_TIE',
        reachJson: { all: false, holders: [max.id] },
      });

      await repositories.memory.createMemoryItem({
        scopeType: 'project',
        projectId: project.project.id,
        type: 'fact',
        content: 'KNOW_MEMORY Макс год назад поссорился с отцом.',
      });

      const knowledge = await fixture.backend.services.storyRuntime.getCharacterSceneKnowledge({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        entityId: max.id,
        sceneEntityIds: [max.id, alina.id],
        presentEntityIds: [max.id, alina.id],
        seedQuery: 'двор фонтан Макс',
      });

      const relationText = knowledge.relationFacts.join('\n');
      // Макс знает своё родство (мирознаемое) и собственный секрет.
      expect(relationText).toContain('сестра');
      expect(relationText).toContain('KNOW_MAX_SECRET_TIE');

      // Сид-память подобрана (без реранкера — упорядоченный фолбэк проектной памяти).
      expect(knowledge.memories.join('\n')).toContain('KNOW_MEMORY');

      // Канон гидрирован в текст и НЕ протекает приватной сущностью.
      expect(knowledge.canonContext ?? '').toContain('KNOW_MAX');
      expect(knowledge.canonContext ?? '').not.toContain('KNOW_PRIVATE_SECRET');
    } finally {
      await fixture.cleanup();
    }
  });

  it('recalls project memory and canon for an on-demand RAG query', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);
      const repositories = fixture.backend.repositories;

      const entity = await repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'RECALL_ELIDAS',
        summary: 'RECALL_ELIDAS_SUMMARY старый знакомый.',
        visibility: 'assistant-visible',
      });

      await repositories.memory.createMemoryItem({
        scopeType: 'project',
        projectId: project.project.id,
        type: 'fact',
        content: 'RECALL_MEMORY Элидас однажды спас Макса.',
      });

      const recall = await fixture.backend.services.storyRuntime.recallCharacterMemories({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        entityId: entity.id,
        query: 'что было между мной и Элидасом',
      });

      expect(recall.memories.join('\n')).toContain('RECALL_MEMORY');
      expect(recall.canonContext ?? '').toContain('RECALL_ELIDAS');
    } finally {
      await fixture.cleanup();
    }
  });
});
