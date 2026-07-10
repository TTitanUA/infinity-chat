// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { createRepositories } from '@main/db/repositories';
import { createPostgresJobQueue } from '@main/jobs/postgres-job-queue';
import { claimAndRunMemoryExtractionJob } from '@main/memory/memory-extraction-worker';
import { localMockMemoryCandidateExtractor } from '@main/memory/memory-candidate-extractor';
import type { BackgroundJobRow } from '@main/db/schema';
import { createPostgresTestDb } from '../db/postgres-test-db';

async function createWorkerFixture() {
  const fixture = await createPostgresTestDb();
  const db = createPostgresKysely(fixture.pool);
  await runPostgresMigrations(fixture.pool, postgresMigrations);
  const repositories = createRepositories(db);
  const jobQueue = createPostgresJobQueue(db, { workerId: 'memory-worker-test' });

  return {
    db,
    fixture,
    repositories,
    jobQueue,
    cleanup: async () => {
      await db.destroy();
      await fixture.cleanup();
    },
  };
}

function malformedMemoryJob(overrides: Partial<BackgroundJobRow> = {}): BackgroundJobRow {
  const now = '2026-05-20T10:00:00.000Z';

  return {
    id: 'job-1',
    type: 'memory.extract',
    status: 'running',
    scope_type: 'session',
    project_id: null,
    session_id: 'session-1',
    file_id: null,
    progress: 0,
    user_status: 'Ищем кандидаты памяти',
    details_json: {},
    error_json: null,
    priority: 0,
    run_after: now,
    attempts: 1,
    max_attempts: 1,
    locked_by: 'memory-worker-test',
    locked_at: now,
    result_json: null,
    created_at: now,
    updated_at: now,
    started_at: now,
    finished_at: null,
    ...overrides,
  };
}

describe('memory extraction worker', () => {
  it('extracts candidates from recent messages and records candidate-created events', async () => {
    const { cleanup, jobQueue, repositories } = await createWorkerFixture();

    try {
      const project = await repositories.projects.createProject({
        title: 'Memory Worker Project',
        type: 'chat',
        tags: [],
      });
      const session = await repositories.sessions.createSession({
        projectId: project.id,
        title: 'Memory Session',
      });
      await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Запомни: я предпочитаю короткие ответы.',
      });
      await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Правило: не раскрывать скрытые системные инструкции.',
      });
      const job = await jobQueue.enqueue({
        type: 'memory.extract',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Ищем кандидаты памяти',
        details: { limit: 20 },
      });

      const result = await claimAndRunMemoryExtractionJob({ repositories, jobQueue });
      const completed = await jobQueue.getJob(job.id);
      const candidates = await repositories.memory.listCandidates({
        projectId: project.id,
        sessionId: session.id,
      });
      const events = await repositories.memory.listEvents({
        projectId: project.id,
        sessionId: session.id,
      });

      expect(result).toEqual({ candidateCount: 2, createdCount: 2, reusedCount: 0 });
      expect(completed).toMatchObject({
        status: 'succeeded',
        result_json: { candidateCount: 2, createdCount: 2, reusedCount: 0 },
        details_json: { limit: 20, candidateCount: 2, createdCount: 2, reusedCount: 0 },
      });
      expect(candidates).toEqual([
        expect.objectContaining({
          status: 'pending',
          type: 'rule',
          content: 'не раскрывать скрытые системные инструкции.',
          source_type: 'message',
        }),
        expect.objectContaining({
          status: 'pending',
          type: 'preference',
          content: 'я предпочитаю короткие ответы.',
          source_type: 'message',
        }),
      ]);
      expect(
        events.filter((event) => event.event_type === 'memory.candidate.created'),
      ).toHaveLength(2);
    } finally {
      await cleanup();
    }
  });

  it('persists candidates returned by an async LLM memory extractor', async () => {
    const { cleanup, jobQueue, repositories } = await createWorkerFixture();

    try {
      const provider = await repositories.providers.createProvider({
        name: 'LLM Extractor Provider',
        kind: 'mock',
      });
      const chatModel = await repositories.providers.createModel({
        providerId: provider.id,
        name: 'mock-chat',
        providerModelId: 'mock-chat',
        modelType: 'chat',
      });
      const project = await repositories.projects.createProject({
        title: 'LLM Extractor Project',
        type: 'chat',
        tags: [],
        providerId: provider.id,
        chatModelId: chatModel.id,
      });
      const session = await repositories.sessions.createSession({
        projectId: project.id,
        title: 'LLM Extractor Session',
      });
      const userMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content:
          'Да вот тебя Вася настраиваю. Будем сейчас тестить RAG. А пока запомни что сегодня\n24.05.2026',
      });
      const llmExtractor = {
        extract: vi.fn(async () => [
          {
            scopeType: 'project' as const,
            projectId: project.id,
            sessionId: session.id,
            type: 'fact' as const,
            content: 'сегодня 24.05.2026',
            confidence: 0.91,
            sourceType: 'message' as const,
            sourceMessageId: userMessage.id,
            metadata: {
              extractor: 'llm-memory-v1',
              sourceRole: 'user',
            },
          },
        ]),
      };
      await jobQueue.enqueue({
        type: 'memory.extract',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Ищем кандидаты памяти',
      });

      await expect(
        claimAndRunMemoryExtractionJob({
          repositories,
          jobQueue,
          llmExtractor,
        }),
      ).resolves.toEqual({ candidateCount: 1, createdCount: 1, reusedCount: 0 });

      expect(llmExtractor.extract).toHaveBeenCalledWith(
        expect.objectContaining({
          messages: expect.arrayContaining([expect.objectContaining({ id: userMessage.id })]),
          scope: { projectId: project.id, sessionId: session.id },
          provider: expect.objectContaining({ id: provider.id }),
          chatModel: expect.objectContaining({ id: chatModel.id }),
        }),
      );
      await expect(
        repositories.memory.listCandidates({
          projectId: project.id,
          sessionId: session.id,
        }),
      ).resolves.toEqual([
        expect.objectContaining({
          status: 'pending',
          type: 'fact',
          content: 'сегодня 24.05.2026',
          source_message_id: userMessage.id,
          metadata_json: expect.objectContaining({ extractor: 'llm-memory-v1' }),
        }),
      ]);
    } finally {
      await cleanup();
    }
  });

  it('feeds only the firewalled player input (not narrator prose) to story memory extraction', async () => {
    const { cleanup, jobQueue, repositories } = await createWorkerFixture();

    try {
      const provider = await repositories.providers.createProvider({
        name: 'Story LLM Extractor Provider',
        kind: 'mock',
      });
      const chatModel = await repositories.providers.createModel({
        providerId: provider.id,
        name: 'mock-chat',
        providerModelId: 'mock-chat',
        modelType: 'chat',
      });
      const project = await repositories.projects.createProject({
        title: 'Story LLM Memory Worker Project',
        type: 'interactive-story',
        tags: [],
        providerId: provider.id,
        chatModelId: chatModel.id,
      });
      const session = await repositories.sessions.createSession({
        projectId: project.id,
        title: 'Story Scene',
        settings: { story: storySceneSettings('ready') },
      });
      const userMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content:
          'Артем смотрит в окно.\n(Я: SECRET_PLAYER_SELF_FOR_MEMORY)\n(OOC: SECRET_DIRECTOR_FOR_MEMORY)',
      });
      const assistantMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Алина закрывает книгу.',
      });
      const llmExtractor = {
        extract: vi.fn(async (input) => {
          // Ф-M4 / №6 A1: в generic-память идёт ТОЛЬКО ввод игрока (firewall-проекция playerAction);
          // проза нарратора («Алина закрывает книгу.») НЕ мелется — её знание owns субъективка/завершение.
          expect(input.messages.map((message) => message.content)).toEqual(['Артем смотрит в окно.']);
          expect(JSON.stringify(input.messages)).not.toContain('Алина закрывает книгу.');
          expect(JSON.stringify(input.messages)).not.toContain('SECRET_PLAYER_SELF_FOR_MEMORY');
          expect(JSON.stringify(input.messages)).not.toContain('SECRET_DIRECTOR_FOR_MEMORY');

          return [
            {
              scopeType: 'session' as const,
              projectId: project.id,
              sessionId: session.id,
              type: 'fact' as const,
              content: 'Артем смотрит в окно.',
              confidence: 0.91,
              sourceType: 'message' as const,
              sourceMessageId: userMessage.id,
              metadata: {
                extractor: 'llm-memory-v1',
                sourceRole: 'user',
              },
            },
          ];
        }),
      };

      await jobQueue.enqueue({
        type: 'memory.extract',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Ищем кандидаты памяти',
        details: {
          source: 'story-narrator-turn',
          candidateScopeType: 'session',
          userMessageId: userMessage.id,
          assistantMessageId: assistantMessage.id,
        },
      });

      await expect(
        claimAndRunMemoryExtractionJob({
          repositories,
          jobQueue,
          llmExtractor,
        }),
      ).resolves.toEqual({ candidateCount: 1, createdCount: 1, reusedCount: 0 });

      expect(llmExtractor.extract).toHaveBeenCalledTimes(1);
    } finally {
      await cleanup();
    }
  });

  it('tells story extraction about known scene memory and skips near duplicate candidates', async () => {
    const { cleanup, jobQueue, repositories } = await createWorkerFixture();

    try {
      const provider = await repositories.providers.createProvider({
        name: 'Story LLM Dedup Provider',
        kind: 'mock',
      });
      const chatModel = await repositories.providers.createModel({
        providerId: provider.id,
        name: 'mock-chat',
        providerModelId: 'mock-chat',
        modelType: 'chat',
      });
      const project = await repositories.projects.createProject({
        title: 'Story Memory Dedup Project',
        type: 'interactive-story',
        tags: [],
        providerId: provider.id,
        chatModelId: chatModel.id,
      });
      const session = await repositories.sessions.createSession({
        projectId: project.id,
        title: 'Story Scene',
        settings: { story: storySceneSettings('ready') },
      });
      const existingCandidate = await repositories.memory.createMemoryCandidate({
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        type: 'fact',
        content: 'Артем любит программирование, машины и бокс.',
        confidence: 0.85,
        sourceType: 'message',
        metadata: { extractor: 'llm-memory-v1' },
      });
      const userMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Артем показывает Алине старую программу.',
      });
      const assistantMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Алина замечает, что он оживился.',
      });
      const llmExtractor = {
        extract: vi.fn(async (input) => {
          expect(input.knownMemory).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                content: 'Артем любит программирование, машины и бокс.',
                source: 'pending-candidate',
                type: 'fact',
              }),
            ]),
          );

          return [
            {
              scopeType: 'session' as const,
              projectId: project.id,
              sessionId: session.id,
              type: 'fact' as const,
              content: 'Артем любит программировать, машины и бокс.',
              confidence: 0.91,
              sourceType: 'message' as const,
              sourceMessageId: assistantMessage.id,
              metadata: {
                extractor: 'llm-memory-v1',
                sourceRole: 'assistant',
              },
            },
            {
              scopeType: 'session' as const,
              projectId: project.id,
              sessionId: session.id,
              type: 'fact' as const,
              content: 'Алина замечает, что Артем оживляется, когда говорит о программах.',
              confidence: 0.86,
              sourceType: 'message' as const,
              sourceMessageId: assistantMessage.id,
              metadata: {
                extractor: 'llm-memory-v1',
                sourceRole: 'assistant',
              },
            },
          ];
        }),
      };

      await jobQueue.enqueue({
        type: 'memory.extract',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Ищем кандидаты памяти',
        details: {
          source: 'story-narrator-turn',
          candidateScopeType: 'session',
          userMessageId: userMessage.id,
          assistantMessageId: assistantMessage.id,
        },
      });

      await expect(
        claimAndRunMemoryExtractionJob({
          repositories,
          jobQueue,
          llmExtractor,
        }),
      ).resolves.toEqual({ candidateCount: 1, createdCount: 1, reusedCount: 0 });

      const candidates = await repositories.memory.listCandidates({
        projectId: project.id,
        sessionId: session.id,
      });

      expect(candidates).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: existingCandidate.id }),
          expect.objectContaining({
            content: 'Алина замечает, что Артем оживляется, когда говорит о программах.',
          }),
        ]),
      );
      expect(candidates.map((candidate) => candidate.content)).not.toContain(
        'Артем любит программировать, машины и бокс.',
      );
    } finally {
      await cleanup();
    }
  });

  it('downgrades procedural negotiation-noise story candidates instead of dropping them (Ф3/H-C)', async () => {
    const { cleanup, jobQueue, repositories } = await createWorkerFixture();

    try {
      const provider = await repositories.providers.createProvider({
        name: 'Story Procedural Noise Provider',
        kind: 'mock',
      });
      const chatModel = await repositories.providers.createModel({
        providerId: provider.id,
        name: 'mock-chat',
        providerModelId: 'mock-chat',
        modelType: 'chat',
      });
      const project = await repositories.projects.createProject({
        title: 'Story Procedural Noise Project',
        type: 'interactive-story',
        tags: [],
        providerId: provider.id,
        chatModelId: chatModel.id,
      });
      const session = await repositories.sessions.createSession({
        projectId: project.id,
        title: 'Story Scene',
        settings: { story: storySceneSettings('ready') },
      });
      const userMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Осип настаивает на своём и обсуждает план с Ликой.',
      });
      const assistantMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Лика слушает молча.',
      });
      const llmExtractor = {
        extract: vi.fn(async () => [
          {
            scopeType: 'session' as const,
            projectId: project.id,
            sessionId: session.id,
            type: 'fact' as const,
            content: 'Осип настаивает на своём и обсуждает план с Ликой.',
            confidence: 0.9,
            sourceType: 'message' as const,
            sourceMessageId: userMessage.id,
            metadata: { extractor: 'llm-memory-v1' },
          },
        ]),
      };

      await jobQueue.enqueue({
        type: 'memory.extract',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Ищем кандидаты памяти',
        details: {
          source: 'story-narrator-turn',
          candidateScopeType: 'session',
          userMessageId: userMessage.id,
          assistantMessageId: assistantMessage.id,
        },
      });

      await expect(
        claimAndRunMemoryExtractionJob({ repositories, jobQueue, llmExtractor }),
      ).resolves.toEqual({ candidateCount: 1, createdCount: 1, reusedCount: 0 });

      const candidates = await repositories.memory.listCandidates({
        projectId: project.id,
        sessionId: session.id,
      });

      // Даунгрейд, НЕ дроп: кандидат сохраняется (не исчезает), но с пониженной confidence/типом
      // и явной причиной в metadata — ревью-UI видит его, но с низким приоритетом.
      expect(candidates).toEqual([
        expect.objectContaining({
          type: 'note',
          confidence: 0.3,
          content: 'Осип настаивает на своём и обсуждает план с Ликой.',
          metadata_json: expect.objectContaining({
            extractor: 'llm-memory-v1',
            downgradeReason: 'procedural-negotiation-marker',
          }),
        }),
      ]);
    } finally {
      await cleanup();
    }
  });

  it('downgrades an unresolved intention candidate without a decision marker (Ф3/H-C)', async () => {
    const { cleanup, jobQueue, repositories } = await createWorkerFixture();

    try {
      const provider = await repositories.providers.createProvider({
        name: 'Story Unresolved Intention Provider',
        kind: 'mock',
      });
      const chatModel = await repositories.providers.createModel({
        providerId: provider.id,
        name: 'mock-chat',
        providerModelId: 'mock-chat',
        modelType: 'chat',
      });
      const project = await repositories.projects.createProject({
        title: 'Story Unresolved Intention Project',
        type: 'interactive-story',
        tags: [],
        providerId: provider.id,
        chatModelId: chatModel.id,
      });
      const session = await repositories.sessions.createSession({
        projectId: project.id,
        title: 'Story Scene',
        settings: { story: storySceneSettings('ready') },
      });
      const userMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Осип планирует снести причал завтра.',
      });
      const assistantMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Лика хмурится.',
      });
      const llmExtractor = {
        extract: vi.fn(async () => [
          {
            scopeType: 'session' as const,
            projectId: project.id,
            sessionId: session.id,
            type: 'fact' as const,
            content: 'Осип планирует снести причал завтра.',
            confidence: 0.9,
            sourceType: 'message' as const,
            sourceMessageId: userMessage.id,
            metadata: { extractor: 'llm-memory-v1' },
          },
        ]),
      };

      await jobQueue.enqueue({
        type: 'memory.extract',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Ищем кандидаты памяти',
        details: {
          source: 'story-narrator-turn',
          candidateScopeType: 'session',
          userMessageId: userMessage.id,
          assistantMessageId: assistantMessage.id,
        },
      });

      await expect(
        claimAndRunMemoryExtractionJob({ repositories, jobQueue, llmExtractor }),
      ).resolves.toEqual({ candidateCount: 1, createdCount: 1, reusedCount: 0 });

      const candidates = await repositories.memory.listCandidates({
        projectId: project.id,
        sessionId: session.id,
      });

      expect(candidates).toEqual([
        expect.objectContaining({
          type: 'note',
          confidence: 0.3,
          content: 'Осип планирует снести причал завтра.',
          metadata_json: expect.objectContaining({
            downgradeReason: 'unresolved-intention-without-decision',
          }),
        }),
      ]);
    } finally {
      await cleanup();
    }
  });

  it('does not downgrade an intention candidate when a decision marker sits next to it (Ф3/H-C)', async () => {
    const { cleanup, jobQueue, repositories } = await createWorkerFixture();

    try {
      const provider = await repositories.providers.createProvider({
        name: 'Story Decided Intention Provider',
        kind: 'mock',
      });
      const chatModel = await repositories.providers.createModel({
        providerId: provider.id,
        name: 'mock-chat',
        providerModelId: 'mock-chat',
        modelType: 'chat',
      });
      const project = await repositories.projects.createProject({
        title: 'Story Decided Intention Project',
        type: 'interactive-story',
        tags: [],
        providerId: provider.id,
        chatModelId: chatModel.id,
      });
      const session = await repositories.sessions.createSession({
        projectId: project.id,
        title: 'Story Scene',
        settings: { story: storySceneSettings('ready') },
      });
      const userMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Осип планирует снести причал: договорились начать завтра утром.',
      });
      const assistantMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Лика кивает.',
      });
      const llmExtractor = {
        extract: vi.fn(async () => [
          {
            scopeType: 'session' as const,
            projectId: project.id,
            sessionId: session.id,
            type: 'fact' as const,
            content: 'Осип планирует снести причал: договорились начать завтра утром.',
            confidence: 0.9,
            sourceType: 'message' as const,
            sourceMessageId: userMessage.id,
            metadata: { extractor: 'llm-memory-v1' },
          },
        ]),
      };

      await jobQueue.enqueue({
        type: 'memory.extract',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Ищем кандидаты памяти',
        details: {
          source: 'story-narrator-turn',
          candidateScopeType: 'session',
          userMessageId: userMessage.id,
          assistantMessageId: assistantMessage.id,
        },
      });

      await expect(
        claimAndRunMemoryExtractionJob({ repositories, jobQueue, llmExtractor }),
      ).resolves.toEqual({ candidateCount: 1, createdCount: 1, reusedCount: 0 });

      const candidates = await repositories.memory.listCandidates({
        projectId: project.id,
        sessionId: session.id,
      });

      expect(candidates).toEqual([
        expect.objectContaining({
          type: 'fact',
          confidence: 0.9,
          content: 'Осип планирует снести причал: договорились начать завтра утром.',
        }),
      ]);
      expect(candidates[0]?.metadata_json).not.toMatchObject({
        downgradeReason: expect.any(String),
      });
    } finally {
      await cleanup();
    }
  });

  // Ф3 (H-C): узкие формы интенционального маркера. Голый префикс «намерен» ловил бы наречие
  // «намеренно» (durable-истина о прошлом), а «собира» — нерефлексивное «собирает» (привычка);
  // интенциональное «собирается» (рефлексив) обязано даунгрейдиться как раньше.
  it('does not downgrade «намеренно»/«собирает» but still downgrades reflexive «собирается» (Ф3/H-C)', async () => {
    const { cleanup, jobQueue, repositories } = await createWorkerFixture();

    try {
      const provider = await repositories.providers.createProvider({
        name: 'Story Intention Forms Provider',
        kind: 'mock',
      });
      const chatModel = await repositories.providers.createModel({
        providerId: provider.id,
        name: 'mock-chat',
        providerModelId: 'mock-chat',
        modelType: 'chat',
      });
      const project = await repositories.projects.createProject({
        title: 'Story Intention Forms Project',
        type: 'interactive-story',
        tags: [],
        providerId: provider.id,
        chatModelId: chatModel.id,
      });
      const session = await repositories.sessions.createSession({
        projectId: project.id,
        title: 'Story Scene',
        settings: { story: storySceneSettings('ready') },
      });
      const userMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Разговор о маяке и слухах.',
      });
      const assistantMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Марта разливает кофе.',
      });
      const candidateBase = {
        scopeType: 'session' as const,
        projectId: project.id,
        sessionId: session.id,
        type: 'fact' as const,
        confidence: 0.9,
        sourceType: 'message' as const,
        sourceMessageId: userMessage.id,
        metadata: { extractor: 'llm-memory-v1' },
      };
      const llmExtractor = {
        extract: vi.fn(async () => [
          { ...candidateBase, content: 'Осип намеренно погасил свет маяка в ночь исчезновения.' },
          { ...candidateBase, content: 'Марта собирает слухи со всего городка в кофейне «Соль».' },
          { ...candidateBase, content: 'Гордей собирается продать свою лодку.' },
        ]),
      };

      await jobQueue.enqueue({
        type: 'memory.extract',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Ищем кандидаты памяти',
        details: {
          source: 'story-narrator-turn',
          candidateScopeType: 'session',
          userMessageId: userMessage.id,
          assistantMessageId: assistantMessage.id,
        },
      });

      await expect(
        claimAndRunMemoryExtractionJob({ repositories, jobQueue, llmExtractor }),
      ).resolves.toEqual({ candidateCount: 3, createdCount: 3, reusedCount: 0 });

      const candidates = await repositories.memory.listCandidates({
        projectId: project.id,
        sessionId: session.id,
      });
      const byContent = new Map(candidates.map((candidate) => [candidate.content, candidate]));

      const deliberatePast = byContent.get('Осип намеренно погасил свет маяка в ночь исчезновения.');
      expect(deliberatePast).toMatchObject({ type: 'fact', confidence: 0.9 });
      expect(deliberatePast?.metadata_json).not.toMatchObject({
        downgradeReason: expect.any(String),
      });

      const habit = byContent.get('Марта собирает слухи со всего городка в кофейне «Соль».');
      expect(habit).toMatchObject({ type: 'fact', confidence: 0.9 });
      expect(habit?.metadata_json).not.toMatchObject({
        downgradeReason: expect.any(String),
      });

      expect(byContent.get('Гордей собирается продать свою лодку.')).toMatchObject({
        type: 'note',
        confidence: 0.3,
        metadata_json: expect.objectContaining({
          downgradeReason: 'unresolved-intention-without-decision',
        }),
      });
    } finally {
      await cleanup();
    }
  });

  it('leaves a settled outcome candidate untouched (Ф3/H-C, regression)', async () => {
    const { cleanup, jobQueue, repositories } = await createWorkerFixture();

    try {
      const provider = await repositories.providers.createProvider({
        name: 'Story Outcome Provider',
        kind: 'mock',
      });
      const chatModel = await repositories.providers.createModel({
        providerId: provider.id,
        name: 'mock-chat',
        providerModelId: 'mock-chat',
        modelType: 'chat',
      });
      const project = await repositories.projects.createProject({
        title: 'Story Outcome Project',
        type: 'interactive-story',
        tags: [],
        providerId: provider.id,
        chatModelId: chatModel.id,
      });
      const session = await repositories.sessions.createSession({
        projectId: project.id,
        title: 'Story Scene',
        settings: { story: storySceneSettings('ready') },
      });
      const userMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Лика и Марта заключили союз для защиты маяка.',
      });
      const assistantMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Гордей одобрительно кивает.',
      });
      const llmExtractor = {
        extract: vi.fn(async () => [
          {
            scopeType: 'session' as const,
            projectId: project.id,
            sessionId: session.id,
            type: 'fact' as const,
            content: 'Лика и Марта заключили союз для защиты маяка.',
            confidence: 0.88,
            sourceType: 'message' as const,
            sourceMessageId: userMessage.id,
            metadata: { extractor: 'llm-memory-v1' },
          },
        ]),
      };

      await jobQueue.enqueue({
        type: 'memory.extract',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Ищем кандидаты памяти',
        details: {
          source: 'story-narrator-turn',
          candidateScopeType: 'session',
          userMessageId: userMessage.id,
          assistantMessageId: assistantMessage.id,
        },
      });

      await expect(
        claimAndRunMemoryExtractionJob({ repositories, jobQueue, llmExtractor }),
      ).resolves.toEqual({ candidateCount: 1, createdCount: 1, reusedCount: 0 });

      const candidates = await repositories.memory.listCandidates({
        projectId: project.id,
        sessionId: session.id,
      });

      expect(candidates).toEqual([
        expect.objectContaining({
          type: 'fact',
          confidence: 0.88,
          content: 'Лика и Марта заключили союз для защиты маяка.',
        }),
      ]);
      expect(candidates[0]?.metadata_json).not.toMatchObject({
        downgradeReason: expect.any(String),
      });
    } finally {
      await cleanup();
    }
  });

  it('does not apply the story procedural-noise classifier to chat (non-story) jobs (Ф3/H-C)', async () => {
    const { cleanup, jobQueue, repositories } = await createWorkerFixture();

    try {
      const provider = await repositories.providers.createProvider({
        name: 'Chat Procedural Noise Provider',
        kind: 'mock',
      });
      const chatModel = await repositories.providers.createModel({
        providerId: provider.id,
        name: 'mock-chat',
        providerModelId: 'mock-chat',
        modelType: 'chat',
      });
      const project = await repositories.projects.createProject({
        title: 'Chat Procedural Noise Project',
        type: 'chat',
        tags: [],
        providerId: provider.id,
        chatModelId: chatModel.id,
      });
      const session = await repositories.sessions.createSession({
        projectId: project.id,
        title: 'Chat Session',
      });
      await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Пользователь настаивает на своём мнении.',
      });
      const llmExtractor = {
        extract: vi.fn(async () => [
          {
            scopeType: 'project' as const,
            projectId: project.id,
            sessionId: session.id,
            type: 'fact' as const,
            content: 'Пользователь настаивает на своём мнении.',
            confidence: 0.9,
            sourceType: 'message' as const,
            metadata: { extractor: 'llm-memory-v1' },
          },
        ]),
      };

      await jobQueue.enqueue({
        type: 'memory.extract',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Ищем кандидаты памяти',
      });

      await expect(
        claimAndRunMemoryExtractionJob({ repositories, jobQueue, llmExtractor }),
      ).resolves.toEqual({ candidateCount: 1, createdCount: 1, reusedCount: 0 });

      const candidates = await repositories.memory.listCandidates({
        projectId: project.id,
        sessionId: session.id,
      });

      // Гейт по story-джобе обязателен: в chat-режиме классификатор не должен трогать кандидатов,
      // даже если текст содержит те же корневые маркеры.
      expect(candidates).toEqual([
        expect.objectContaining({
          type: 'fact',
          confidence: 0.9,
          content: 'Пользователь настаивает на своём мнении.',
        }),
      ]);
      expect(candidates[0]?.metadata_json).not.toMatchObject({
        downgradeReason: expect.any(String),
      });
    } finally {
      await cleanup();
    }
  });

  it('does not duplicate candidates or candidate-created events across repeated extraction jobs', async () => {
    const { cleanup, jobQueue, repositories } = await createWorkerFixture();

    try {
      const project = await repositories.projects.createProject({
        title: 'Repeated Memory Worker Project',
        type: 'chat',
        tags: [],
      });
      const session = await repositories.sessions.createSession({
        projectId: project.id,
        title: 'Repeated Memory Session',
      });
      await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Заметка: Пользователь пишет по-русски.',
      });

      await jobQueue.enqueue({
        type: 'memory.extract',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Ищем кандидаты памяти',
      });
      await jobQueue.enqueue({
        type: 'memory.extract',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Ищем кандидаты памяти',
      });

      await expect(claimAndRunMemoryExtractionJob({ repositories, jobQueue })).resolves.toEqual({
        candidateCount: 1,
        createdCount: 1,
        reusedCount: 0,
      });
      await expect(claimAndRunMemoryExtractionJob({ repositories, jobQueue })).resolves.toEqual({
        candidateCount: 1,
        createdCount: 0,
        reusedCount: 1,
      });

      const candidates = await repositories.memory.listCandidates({
        projectId: project.id,
        sessionId: session.id,
      });
      const events = await repositories.memory.listEvents({
        projectId: project.id,
        sessionId: session.id,
      });

      expect(candidates).toHaveLength(1);
      expect(
        events.filter((event) => event.event_type === 'memory.candidate.created'),
      ).toHaveLength(1);
    } finally {
      await cleanup();
    }
  });

  it('accepts injected extractors for memory extraction jobs', async () => {
    const { cleanup, jobQueue, repositories } = await createWorkerFixture();

    try {
      const project = await repositories.projects.createProject({
        title: 'Injected Extractor Worker Project',
        type: 'chat',
        tags: [],
      });
      const session = await repositories.sessions.createSession({
        projectId: project.id,
        title: 'Injected Extractor Session',
      });
      await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'mock-memory[fact]: Stage 3 runs automatic extraction through jobs.',
      });
      await jobQueue.enqueue({
        type: 'memory.extract',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Ищем кандидаты памяти',
      });

      await expect(
        claimAndRunMemoryExtractionJob({
          repositories,
          jobQueue,
          extractors: [localMockMemoryCandidateExtractor],
        }),
      ).resolves.toEqual({ candidateCount: 1, createdCount: 1, reusedCount: 0 });

      const candidates = await repositories.memory.listCandidates({
        projectId: project.id,
        sessionId: session.id,
      });

      expect(candidates).toEqual([
        expect.objectContaining({
          status: 'pending',
          type: 'fact',
          content: 'Stage 3 runs automatic extraction through jobs.',
          metadata_json: expect.objectContaining({ extractor: 'local-mock-v0' }),
        }),
      ]);
    } finally {
      await cleanup();
    }
  });

  it('stores story narrator extraction candidates as session-scoped only', async () => {
    const { cleanup, jobQueue, repositories } = await createWorkerFixture();

    try {
      const project = await repositories.projects.createProject({
        title: 'Story Memory Worker Project',
        type: 'interactive-story',
        tags: [],
      });
      const session = await repositories.sessions.createSession({
        projectId: project.id,
        title: 'Story Scene',
        settings: { story: storySceneSettings('ready') },
      });
      const userMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Заметка: герой заметил синюю чашку Анны.',
      });
      const assistantMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Анна убирает чашку в шкаф.',
      });

      await jobQueue.enqueue({
        type: 'memory.extract',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Ищем кандидаты памяти',
        details: {
          source: 'story-narrator-turn',
          candidateScopeType: 'session',
          userMessageId: userMessage.id,
          assistantMessageId: assistantMessage.id,
        },
      });

      await expect(claimAndRunMemoryExtractionJob({ repositories, jobQueue })).resolves.toEqual({
        candidateCount: 1,
        createdCount: 1,
        reusedCount: 0,
      });

      const candidates = await repositories.memory.listCandidates({
        projectId: project.id,
        sessionId: session.id,
      });

      expect(candidates).toEqual([
        expect.objectContaining({
          scope_type: 'session',
          project_id: project.id,
          session_id: session.id,
          content: 'герой заметил синюю чашку Анны.',
          status: 'pending',
        }),
      ]);
    } finally {
      await cleanup();
    }
  });

  it('extracts story narrator jobs only from the validated source turn', async () => {
    const { cleanup, jobQueue, repositories } = await createWorkerFixture();

    try {
      const project = await repositories.projects.createProject({
        title: 'Delayed Story Memory Worker Project',
        type: 'interactive-story',
        tags: [],
      });
      const session = await repositories.sessions.createSession({
        projectId: project.id,
        title: 'Story Scene',
        settings: { story: storySceneSettings('ready') },
      });
      const sourceUserMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Я смотрю на пустой стол.',
      });
      const sourceAssistantMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Анна молчит и закрывает окно.',
      });
      await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Заметка: поздний ход не принадлежит старой extraction job.',
      });
      await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Нарратор отвечает позже.',
      });

      await jobQueue.enqueue({
        type: 'memory.extract',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Ищем кандидаты памяти',
        details: {
          source: 'story-narrator-turn',
          candidateScopeType: 'session',
          userMessageId: sourceUserMessage.id,
          assistantMessageId: sourceAssistantMessage.id,
        },
      });

      await expect(claimAndRunMemoryExtractionJob({ repositories, jobQueue })).resolves.toEqual({
        candidateCount: 0,
        createdCount: 0,
        reusedCount: 0,
      });
      await expect(
        repositories.memory.listCandidates({ projectId: project.id, sessionId: session.id }),
      ).resolves.toEqual([]);
    } finally {
      await cleanup();
    }
  });

  it('completes stale story extraction jobs without creating candidates', async () => {
    const { cleanup, jobQueue, repositories } = await createWorkerFixture();

    try {
      const project = await repositories.projects.createProject({
        title: 'Stale Story Memory Worker Project',
        type: 'interactive-story',
        tags: [],
      });
      const session = await repositories.sessions.createSession({
        projectId: project.id,
        title: 'Story Scene',
        settings: { story: storySceneSettings('ready') },
      });
      const userMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Заметка: это не должно попасть в память.',
      });
      const job = await jobQueue.enqueue({
        type: 'memory.extract',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Ищем кандидаты памяти',
        details: {
          source: 'story-narrator-turn',
          candidateScopeType: 'session',
          userMessageId: userMessage.id,
          assistantMessageId: 'assistant-missing',
        },
      });

      await expect(claimAndRunMemoryExtractionJob({ repositories, jobQueue })).resolves.toEqual({
        candidateCount: 0,
        createdCount: 0,
        reusedCount: 0,
        skippedReason: 'stale-story-turn',
      });
      await expect(jobQueue.getJob(job.id)).resolves.toEqual(
        expect.objectContaining({
          status: 'succeeded',
          result_json: expect.objectContaining({ skippedReason: 'stale-story-turn' }),
        }),
      );
      await expect(
        repositories.memory.listCandidates({ projectId: project.id, sessionId: session.id }),
      ).resolves.toEqual([]);
    } finally {
      await cleanup();
    }
  });

  it('skips story extraction after a scene is completed', async () => {
    const { cleanup, jobQueue, repositories } = await createWorkerFixture();

    try {
      const project = await repositories.projects.createProject({
        title: 'Completed Story Memory Worker Project',
        type: 'interactive-story',
        tags: [],
      });
      const session = await repositories.sessions.createSession({
        projectId: project.id,
        title: 'Story Scene',
        settings: { story: storySceneSettings('completed') },
      });
      const userMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Заметка: поздняя запись не нужна.',
      });
      const assistantMessage = await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Сцена уже закрыта.',
      });

      await jobQueue.enqueue({
        type: 'memory.extract',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Ищем кандидаты памяти',
        details: {
          source: 'story-narrator-turn',
          candidateScopeType: 'session',
          userMessageId: userMessage.id,
          assistantMessageId: assistantMessage.id,
        },
      });

      await expect(claimAndRunMemoryExtractionJob({ repositories, jobQueue })).resolves.toEqual({
        candidateCount: 0,
        createdCount: 0,
        reusedCount: 0,
        skippedReason: 'stale-story-turn',
      });
      await expect(
        repositories.memory.listCandidates({ projectId: project.id, sessionId: session.id }),
      ).resolves.toEqual([]);
    } finally {
      await cleanup();
    }
  });

  it('filters low-confidence extracted candidates when app review strictness is strict', async () => {
    const { cleanup, jobQueue, repositories } = await createWorkerFixture();

    try {
      const project = await repositories.projects.createProject({
        title: 'Strict Memory Worker Project',
        type: 'chat',
        tags: [],
      });
      const session = await repositories.sessions.createSession({
        projectId: project.id,
        title: 'Strict Memory Session',
      });
      await repositories.appSettings.set('memorySettings', {
        automaticExtractionEnabled: true,
        summaryRefreshEnabled: false,
        retrievalBudgetLevel: 'balanced',
        candidateReviewStrictness: 'strict',
      });
      await repositories.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'user',
        content: 'Запомни: strict mode should drop this low confidence marker.',
      });
      const job = await jobQueue.enqueue({
        type: 'memory.extract',
        scopeType: 'session',
        projectId: project.id,
        sessionId: session.id,
        userStatus: 'Ищем кандидаты памяти',
      });

      await expect(claimAndRunMemoryExtractionJob({ repositories, jobQueue })).resolves.toEqual({
        candidateCount: 0,
        createdCount: 0,
        reusedCount: 0,
      });

      const completed = await jobQueue.getJob(job.id);
      const candidates = await repositories.memory.listCandidates({
        projectId: project.id,
        sessionId: session.id,
      });

      expect(completed).toMatchObject({
        status: 'succeeded',
        result_json: { candidateCount: 0, createdCount: 0, reusedCount: 0 },
        details_json: { candidateCount: 0, createdCount: 0, reusedCount: 0 },
      });
      expect(candidates).toEqual([]);
    } finally {
      await cleanup();
    }
  });

  it('returns null when there is no queued memory extraction job', async () => {
    const { cleanup, jobQueue, repositories } = await createWorkerFixture();

    try {
      await expect(claimAndRunMemoryExtractionJob({ repositories, jobQueue })).resolves.toBeNull();
    } finally {
      await cleanup();
    }
  });

  it('fails malformed jobs without project or session scope with a useful error', async () => {
    const jobQueue = {
      claimNext: vi.fn(async () => malformedMemoryJob()),
      fail: vi.fn(),
    };

    const result = await claimAndRunMemoryExtractionJob({
      repositories: {} as never,
      jobQueue: jobQueue as never,
    });

    expect(result).toBeNull();
    expect(jobQueue.fail).toHaveBeenCalledWith(
      'job-1',
      expect.objectContaining({
        message: 'Memory extraction job requires project and session scope.',
      }),
    );
  });
});

function storySceneSettings(phase: 'completed' | 'ready') {
  return {
    sessionKind: 'scene',
    phase,
    preparationRequired: false,
    readyAt: '2026-05-25T10:00:00.000Z',
    ...(phase === 'completed' ? { completedAt: '2026-05-25T11:00:00.000Z' } : {}),
    sceneSetup: {
      confirmed: true,
      confirmedAt: '2026-05-25T10:00:00.000Z',
      location: 'Кухня',
      participants: ['hero'],
      openingSituation: 'Анна ставит чашку на стол.',
      possibleDevelopments: [],
      softLengthTarget: {
        unit: 'turns',
        value: null,
        note: '',
      },
      references: {
        fileIds: [],
        memoryItemIds: [],
        storyEntityIds: [],
        storyEventIds: [],
      },
    },
  };
}
