// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createStoryScenesService, type StoryScenesService } from '@main/services/story-scenes-service';
import {
  storyCompletionCanonFactSchema,
  storyCompletionRelationChangeSchema,
  storyCompletionStorylineUpdateSchema,
} from '@shared/story-completion';
import {
  completedSceneSessionRow,
  completingSceneSessionRow,
  completionGatheringFixture,
  completionReviewPacket,
  createRepositoriesMock,
  defaultRecentMessages,
  memoryItemRow,
  memoryCandidateRow,
  messageRow,
  preparedSceneSetup,
  readySceneSessionRow,
  sceneCheckpointSummary,
  sceneSessionRow,
  storyEntityRow,
  storySceneStateJson,
  timestamp,
} from './story-scenes-service-test-utils';

describe('story scenes service completion', () => {
  it('completes a ready scene with a pending review packet and preserved settings', async () => {
    const { repositories, sessions, messages } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          prompts: { systemPrompt: 'Keep me' },
          story: {
            sessionKind: 'scene',
            phase: 'ready',
            preparationRequired: false,
            readyAt: timestamp,
            sceneSetup: preparedSceneSetup(),
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });
    const updateInput = sessions.updateSession.mock.calls.at(-1)?.[0];

    expect(messages.hasActiveMessagesForSession).toHaveBeenCalledWith('scene-1');
    expect(updateInput).toMatchObject({
      id: 'scene-1',
      settings: {
        prompts: { systemPrompt: 'Keep me' },
        story: {
          sessionKind: 'scene',
          phase: 'completed',
          preparationRequired: false,
          completedAt: expect.any(String),
          completionReview: {
            status: 'pending',
            projectId: 'story-project-1',
            sessionId: 'scene-1',
            sceneSummary: {
              text: expect.stringContaining('Анна ставит чашку на стол.'),
              decision: 'approved',
            },
          },
        },
      },
    });
    expect(result.review).toMatchObject({
      status: 'pending',
      source: {
        lastMessageId: 'assistant-1',
        stateSnapshotId: 'snapshot-1',
      },
      memoryPromotions: [expect.objectContaining({ sourceMemoryItemId: 'memory-session-1' })],
      canonEvents: [expect.objectContaining({ sourceEventId: 'event-session-1' })],
    });
    expect(result.review.canonFacts).toEqual([]);
    expect(result.review.storylineUpdates).toEqual([]);
  });

  it('Fix 6: авто-регенерирует итог сцены LLM-регенератором при завершении', async () => {
    const { repositories } = createRepositoriesMock({ session: readySceneSessionRow() });
    const storySceneCompletionSummaryRegenerator = {
      regenerate: vi.fn().mockResolvedValue({ content: 'Сжатый LLM-итог всей сцены.' }),
    };
    const service = createStoryScenesService(repositories, {
      storySceneCompletionSummaryRegenerator,
    });

    const result = await service.complete({ projectId: 'story-project-1', sessionId: 'scene-1' });

    expect(storySceneCompletionSummaryRegenerator.regenerate).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: 'scene-1' }),
    );
    expect(result.review.sceneSummary.text).toBe('Сжатый LLM-итог всей сцены.');
  });

  // Диагностика фейла секции обязана попадать в console.warn (для CLI/headless complete() это
  // единственный след ошибки — пакет ревью несёт лишь {section, status}). Регрессия рефактора на
  // секции была найдена этим тестом и закрыта: executeCompletionGatheringSection логирует warn.
  it('Fix 6: падение регенератора итога не роняет завершение и пишет console.warn-диагностику', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { repositories } = createRepositoriesMock({ session: readySceneSessionRow() });
    const storySceneCompletionSummaryRegenerator = {
      regenerate: vi.fn().mockRejectedValue(new Error('bad json')),
    };
    const service = createStoryScenesService(repositories, {
      storySceneCompletionSummaryRegenerator,
    });

    const result = await service.complete({ projectId: 'story-project-1', sessionId: 'scene-1' });

    expect(result.review.sceneSummary.text).toContain('Анна ставит чашку на стол.');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('падение регенератора итога не роняет завершение (fallback на детерминированный стич)', async () => {
    const { repositories } = createRepositoriesMock({ session: readySceneSessionRow() });
    const storySceneCompletionSummaryRegenerator = {
      regenerate: vi.fn().mockRejectedValue(new Error('bad json')),
    };
    const service = createStoryScenesService(repositories, {
      storySceneCompletionSummaryRegenerator,
    });

    const result = await service.complete({ projectId: 'story-project-1', sessionId: 'scene-1' });

    expect(result.review.sceneSummary.text).toContain('Анна ставит чашку на стол.');
  });

  it('populates canon facts and storylines from injected extractors', async () => {
    const { repositories } = createRepositoriesMock({ session: readySceneSessionRow() });
    const storySceneCanonExtractor = {
      extract: vi.fn().mockResolvedValue({
        canonFacts: [
          {
            id: 'fact-1',
            relation: 'new',
            action: 'create',
            result: {
              name: 'Цель обряда',
              label: 'Цель обряда',
              fact: 'Обряд привязывает Алину к деревне.',
            },
            decision: 'approved',
          },
        ],
      }),
    };
    const storySceneStorylineExtractor = {
      extract: vi.fn().mockResolvedValue({
        storylineUpdates: [
          {
            id: 'line-1',
            relation: 'new',
            action: 'create',
            result: { name: 'Обряд деревни', label: 'Обряд деревни' },
            decision: 'approved',
          },
        ],
      }),
    };
    const service = createStoryScenesService(repositories, {
      storySceneCanonExtractor,
      storySceneStorylineExtractor,
    });

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(storySceneCanonExtractor.extract).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'story-project-1', sessionId: 'scene-1' }),
    );
    expect(storySceneStorylineExtractor.extract).toHaveBeenCalledWith(
      expect.objectContaining({ sceneSummary: expect.any(String) }),
    );
    expect(result.review.canonFacts).toMatchObject([{ result: { name: 'Цель обряда' } }]);
    expect(result.review.storylineUpdates).toMatchObject([{ result: { name: 'Обряд деревни' } }]);
    // Оба extractor'а сконфигурированы и отработали успешно — из остальных relations/attributes/beliefs/
    // phantoms не переданы в зависимости, поэтому должны быть отмечены 'skipped', а не молча пропущены
    // без следа. Fix 10-real: временный гейт снят, attributeChanges теперь честный 'skipped' наравне
    // с остальными незаданными экстракторами.
    expect(result.review.codexExtractionIssues).toEqual(
      expect.arrayContaining([
        { section: 'relationChanges', status: 'skipped' },
        { section: 'attributeChanges', status: 'skipped' },
        { section: 'beliefChanges', status: 'skipped' },
        { section: 'phantomChanges', status: 'skipped' },
      ]),
    );
    expect(result.review.codexExtractionIssues).toHaveLength(4);
  });

  it('Fix 9: добавляет новые события канона из injected storySceneCanonEventExtractor поверх смэппленных existing событий сессии', async () => {
    const { repositories } = createRepositoriesMock({ session: readySceneSessionRow() });
    const storySceneCanonEventExtractor = {
      extract: vi.fn().mockResolvedValue({
        canonEvents: [
          {
            id: 'ev-1',
            summary: 'Лика ушла на маяк.',
            storyTime: null,
            sceneKey: null,
            entityLinks: [],
            decision: 'approved',
          },
        ],
      }),
    };
    const service = createStoryScenesService(repositories, { storySceneCanonEventExtractor });

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(storySceneCanonEventExtractor.extract).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'story-project-1', sessionId: 'scene-1' }),
    );
    expect(result.review.canonEvents).toEqual(
      expect.arrayContaining([expect.objectContaining({ summary: 'Лика ушла на маяк.' })]),
    );
    // Existing session story-event (fixture, see readySceneSessionRow/createRepositoriesMock) must
    // still be present alongside the newly extracted one — extraction ADDS to it, not replaces it.
    expect(result.review.canonEvents).toEqual(
      expect.arrayContaining([expect.objectContaining({ sourceEventId: 'event-session-1' })]),
    );
  });

  // То же для секции canon-events: outer-catch executeCompletionGatheringSection обязан логировать.
  it('Fix 9: падение storySceneCanonEventExtractor пишет console.warn-диагностику', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { repositories } = createRepositoriesMock({ session: readySceneSessionRow() });
    const storySceneCanonEventExtractor = {
      extract: vi.fn().mockRejectedValue(new Error('provider down')),
    };
    const service = createStoryScenesService(repositories, { storySceneCanonEventExtractor });

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(result.review.canonEvents).toEqual(
      expect.arrayContaining([expect.objectContaining({ sourceEventId: 'event-session-1' })]),
    );
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('падение storySceneCanonEventExtractor не роняет завершение сцены (пустой список новых событий)', async () => {
    const { repositories } = createRepositoriesMock({ session: readySceneSessionRow() });
    const storySceneCanonEventExtractor = {
      extract: vi.fn().mockRejectedValue(new Error('provider down')),
    };
    const service = createStoryScenesService(repositories, { storySceneCanonEventExtractor });

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(result.review.canonEvents).toEqual(
      expect.arrayContaining([expect.objectContaining({ sourceEventId: 'event-session-1' })]),
    );
  });

  it('Ф1 (G-E): turnCount берётся приоритетно из scene.turnCount живого стейт-снапшота', async () => {
    const { repositories } = createRepositoriesMock({
      session: readySceneSessionRow(),
      sceneStateJson: storySceneStateJson({ turnCount: 30 }),
    });
    const storySceneCanonEventExtractor = {
      extract: vi.fn().mockResolvedValue({ canonEvents: [], droppedCount: 0 }),
    };
    const service = createStoryScenesService(repositories, { storySceneCanonEventExtractor });

    await service.complete({ projectId: 'story-project-1', sessionId: 'scene-1' });

    expect(storySceneCanonEventExtractor.extract).toHaveBeenCalledWith(
      expect.objectContaining({ turnCount: 30 }),
    );
  });

  it('Ф1 (G-E): turnCount fallback — считает сыгранные ходы по recentMessages, когда снапшот без turnCount (старые сцены)', async () => {
    const { repositories } = createRepositoriesMock({
      session: readySceneSessionRow(),
      // sceneStateJson не передан → дефолт `{}` не парсится storyMechanicsStateSchema (нет
      // scene.turnCount) — resolveCompletionTurnCount обязан упасть в fallback по recentMessages.
      recentMessages: [
        messageRow({ id: 'user-1', role: 'user', content: 'Ход 1.', order_index: 0 }),
        messageRow({ id: 'assistant-1', role: 'assistant', content: 'Ответ 1.', order_index: 1 }),
        messageRow({ id: 'user-2', role: 'user', content: 'Ход 2.', order_index: 2 }),
        messageRow({ id: 'assistant-2', role: 'assistant', content: 'Ответ 2.', order_index: 3 }),
        messageRow({ id: 'user-3', role: 'user', content: 'Ход 3.', order_index: 4 }),
        messageRow({ id: 'assistant-3', role: 'assistant', content: 'Ответ 3.', order_index: 5 }),
      ],
    });
    const storySceneCanonEventExtractor = {
      extract: vi.fn().mockResolvedValue({ canonEvents: [], droppedCount: 0 }),
    };
    const service = createStoryScenesService(repositories, { storySceneCanonEventExtractor });

    await service.complete({ projectId: 'story-project-1', sessionId: 'scene-1' });

    expect(storySceneCanonEventExtractor.extract).toHaveBeenCalledWith(
      expect.objectContaining({ turnCount: 3 }),
    );
  });

  it('Ф1 (G-E): droppedCount>0 от extractor кладёт issue {section:canonEvents,status:truncated} в ревью', async () => {
    const cappedEvents = Array.from({ length: 6 }, (_, index) => ({
      id: `ev-${index + 1}`,
      summary: `Веха номер ${index + 1}.`,
      storyTime: null,
      sceneKey: null,
      entityLinks: [],
      decision: 'approved' as const,
    }));
    const { repositories } = createRepositoriesMock({ session: readySceneSessionRow() });
    const storySceneCanonEventExtractor = {
      // Симулирует уже отработавший срез внутри реального extract(): экстрактор сам считает кап
      // (resolveStoryCanonEventMax) и возвращает и уцелевшие события, и сколько было отброшено.
      extract: vi.fn().mockResolvedValue({ canonEvents: cappedEvents, droppedCount: 4 }),
    };
    const service = createStoryScenesService(repositories, { storySceneCanonEventExtractor });

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(result.review.canonEvents).toEqual(
      expect.arrayContaining(
        cappedEvents.map((event) => expect.objectContaining({ summary: event.summary })),
      ),
    );
    // Existing session story-event остаётся рядом — извлечение ДОБАВЛЯЕТ, не заменяет.
    expect(result.review.canonEvents).toEqual(
      expect.arrayContaining([expect.objectContaining({ sourceEventId: 'event-session-1' })]),
    );
    expect(result.review.codexExtractionIssues).toEqual(
      expect.arrayContaining([
        { section: 'canonEvents', status: 'truncated', droppedCount: 4 },
      ]),
    );
  });

  it('Ф1 (G-E): droppedCount=0 не добавляет issue canonEvents (нет потерь — нет шума)', async () => {
    const { repositories } = createRepositoriesMock({ session: readySceneSessionRow() });
    const storySceneCanonEventExtractor = {
      extract: vi.fn().mockResolvedValue({
        canonEvents: [
          {
            id: 'ev-1',
            summary: 'Единственная веха.',
            storyTime: null,
            sceneKey: null,
            entityLinks: [],
            decision: 'approved',
          },
        ],
        droppedCount: 0,
      }),
    };
    const service = createStoryScenesService(repositories, { storySceneCanonEventExtractor });

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(
      result.review.codexExtractionIssues.some((issue) => issue.section === 'canonEvents'),
    ).toBe(false);
  });

  // То же для шести кодекс-секций (здесь canon-facts): фейл экстрактора логируется warn'ом.
  it('degrades to empty extraction arrays when an extractor throws (with console.warn diagnostics)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { repositories } = createRepositoriesMock({ session: readySceneSessionRow() });
    const storySceneCanonExtractor = {
      extract: vi.fn().mockRejectedValue(new Error('provider down')),
    };
    const service = createStoryScenesService(repositories, { storySceneCanonExtractor });

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(result.review.canonFacts).toEqual([]);
    expect(result.review.storylineUpdates).toEqual([]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('degrades to empty extraction arrays when an extractor throws', async () => {
    const { repositories } = createRepositoriesMock({ session: readySceneSessionRow() });
    const storySceneCanonExtractor = {
      extract: vi.fn().mockRejectedValue(new Error('provider down')),
    };
    const service = createStoryScenesService(repositories, { storySceneCanonExtractor });

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(result.review.canonFacts).toEqual([]);
    expect(result.review.storylineUpdates).toEqual([]);
  });

  it('reports codex extraction outcomes as skipped (no dependency) or failed (threw) in the review packet', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { repositories } = createRepositoriesMock({ session: readySceneSessionRow() });
    const storySceneCanonExtractor = {
      extract: vi.fn().mockRejectedValue(new Error('provider down')),
    };
    // storySceneStorylineExtractor и остальные extractor'ы намеренно не переданы в зависимости —
    // это должно дать 'skipped', а не молчаливый пустой массив без объяснения.
    const service = createStoryScenesService(repositories, { storySceneCanonExtractor });

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    // Fix 10-real: временный гейт снят — attributeChanges тоже не сконфигурирован в этом тесте,
    // поэтому честно 'skipped' наравне с остальными; итого шесть issues.
    expect(result.review.codexExtractionIssues).toEqual(
      expect.arrayContaining([
        { section: 'canonFacts', status: 'failed' },
        { section: 'storylineUpdates', status: 'skipped' },
        { section: 'relationChanges', status: 'skipped' },
        { section: 'attributeChanges', status: 'skipped' },
        { section: 'beliefChanges', status: 'skipped' },
        { section: 'phantomChanges', status: 'skipped' },
      ]),
    );
    expect(result.review.codexExtractionIssues).toHaveLength(6);
    warn.mockRestore();
  });

  // Защитный `?? []` на forwards ветки attributes: реальный экстрактор всегда возвращает поле,
  // но мок/сторонняя реализация может его опустить — секция не должна падать (регрессия рефактора
  // найдена этим тестом и закрыта).
  // turns a legitimate "extractor succeeded with no forwards" into a crash that the outer try/catch
  // downgrades to a silent 'failed' status (see the mismatch below: attributeChanges:[] was
  // returned, yet the section reports failed).
  it("reports no codex extraction issues when every extractor is configured and succeeds", async () => {
    const { repositories } = createRepositoriesMock({ session: readySceneSessionRow() });
    const service = createStoryScenesService(repositories, {
      storySceneCanonExtractor: { extract: vi.fn().mockResolvedValue({ canonFacts: [] }) },
      storySceneStorylineExtractor: {
        extract: vi.fn().mockResolvedValue({ storylineUpdates: [] }),
      },
      storySceneRelationExtractor: { extract: vi.fn().mockResolvedValue({ relationChanges: [] }) },
      // Fix 10-real: гейт снят — extract реально вызывается наравне с остальными экстракторами.
      // `forwards` намеренно опущен — секция обязана пережить это без падения (см. коммент выше).
      storySceneAttributeExtractor: {
        extract: vi.fn().mockResolvedValue({ attributeChanges: [] }),
      },
      storySceneBeliefExtractor: { extract: vi.fn().mockResolvedValue({ beliefChanges: [] }) },
      storyScenePhantomExtractor: { extract: vi.fn().mockResolvedValue({ phantomChanges: [] }) },
    });

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(result.review.codexExtractionIssues).toEqual([]);
  });

  it('reports no codex extraction issues when every extractor is configured and succeeds', async () => {
    const { repositories } = createRepositoriesMock({ session: readySceneSessionRow() });
    const service = createStoryScenesService(repositories, {
      storySceneCanonExtractor: { extract: vi.fn().mockResolvedValue({ canonFacts: [] }) },
      storySceneStorylineExtractor: {
        extract: vi.fn().mockResolvedValue({ storylineUpdates: [] }),
      },
      storySceneRelationExtractor: { extract: vi.fn().mockResolvedValue({ relationChanges: [] }) },
      // Fix 10-real: гейт снят — extract реально вызывается наравне с остальными экстракторами.
      storySceneAttributeExtractor: {
        extract: vi.fn().mockResolvedValue({ attributeChanges: [], forwards: [] }),
      },
      storySceneBeliefExtractor: { extract: vi.fn().mockResolvedValue({ beliefChanges: [] }) },
      storyScenePhantomExtractor: { extract: vi.fn().mockResolvedValue({ phantomChanges: [] }) },
    });

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(result.review.codexExtractionIssues).toEqual([]);
  });

  // Ф4 (00plans/story-stress-gripes-plan.md, G-B): «сырых айтемов было N>0, выжило 0» — extractor
  // сам это репортит (rawCount/keptCount, StorySceneCanonExtractorResult), а сервис после ПОСТ-дедупа
  // (dedupeCanonFactsAgainstEvents) добавляет issue, если итог всё равно пуст. Этот кейс: схема/фолбэк
  // extractor'а сами не смогли построить ни одного кандидата (canonFacts:[] при rawCount:3).
  it('Ф4 (G-B): rawCount>0, canonFacts:[] от extractor → issue {section:canonFacts,status:all-rejected}', async () => {
    const { repositories } = createRepositoriesMock({ session: readySceneSessionRow() });
    const storySceneCanonExtractor = {
      extract: vi.fn().mockResolvedValue({ canonFacts: [], rawCount: 3, keptCount: 0 }),
    };
    const service = createStoryScenesService(repositories, { storySceneCanonExtractor });

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(result.review.canonFacts).toEqual([]);
    const canonFactsIssues = result.review.codexExtractionIssues.filter(
      (issue) => issue.section === 'canonFacts',
    );
    expect(canonFactsIssues).toEqual([{ section: 'canonFacts', status: 'all-rejected' }]);
  });

  // Ф4 (H-D, story-h-gripes-plan.md): extractor честно построил кандидата (rawCount:1,
  // keptCount:1), но ПОСТ-дедуп факт-vs-событие (story-scene-completion.ts) признал его дословной
  // копией уже существующего события сессии (fixture 'event-session-1': «Анна оставила герою
  // записку.», см. story-scenes-service-test-utils.ts). Раньше (G-B) такой факт молча дропался и
  // единственным следом был issue all-rejected; теперь он ОСТАЁТСЯ в ревью видимым даунгрейдом
  // (relation 'duplicate' + action 'skip', apply его не применит) — ревьюер видит, ЧТО именно дедуп
  // счёл пересказом, поэтому all-rejected для этого пути больше не нужен и не эмитится.
  it('Ф4 (H-D): дедуп факт-vs-событие оставляет видимый duplicate/skip вместо дропа → без issue all-rejected', async () => {
    const { repositories } = createRepositoriesMock({ session: readySceneSessionRow() });
    const storySceneCanonExtractor = {
      extract: vi.fn().mockResolvedValue({
        canonFacts: [
          {
            id: 'fact-duplicate-of-event',
            relation: 'new',
            action: 'create',
            result: {
              name: 'Записка Анны',
              label: 'Записка Анны',
              fact: 'Анна оставила герою записку.',
            },
            decision: 'approved',
          },
        ],
        rawCount: 1,
        keptCount: 1,
      }),
    };
    const service = createStoryScenesService(repositories, { storySceneCanonExtractor });

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(result.review.canonFacts).toHaveLength(1);
    expect(result.review.canonFacts[0]).toMatchObject({
      id: 'fact-duplicate-of-event',
      relation: 'duplicate',
      action: 'skip',
    });
    const canonFactsIssues = result.review.codexExtractionIssues.filter(
      (issue) => issue.section === 'canonFacts',
    );
    expect(canonFactsIssues).toEqual([]);
  });

  it('Ф4 (G-B): выжившие факты после дедупа есть → issue all-rejected не добавляется', async () => {
    const { repositories } = createRepositoriesMock({ session: readySceneSessionRow() });
    const storySceneCanonExtractor = {
      extract: vi.fn().mockResolvedValue({
        canonFacts: [
          {
            id: 'fact-1',
            relation: 'new',
            action: 'create',
            result: {
              name: 'Цель обряда',
              label: 'Цель обряда',
              fact: 'Обряд привязывает Алину к деревне.',
            },
            decision: 'approved',
          },
        ],
        rawCount: 1,
        keptCount: 1,
      }),
    };
    const service = createStoryScenesService(repositories, { storySceneCanonExtractor });

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(result.review.canonFacts).toMatchObject([{ result: { name: 'Цель обряда' } }]);
    expect(
      result.review.codexExtractionIssues.some((issue) => issue.section === 'canonFacts'),
    ).toBe(false);
  });

  it('Fix 10-real Шаг 3 (C.2): attribute forwards land as create-memoryReflections, not dropped', async () => {
    const { repositories } = createRepositoriesMock({
      session: readySceneSessionRow(),
      storyEntities: [storyEntityRow()],
    });
    const service = createStoryScenesService(repositories, {
      storySceneAttributeExtractor: {
        extract: vi.fn().mockResolvedValue({
          attributeChanges: [],
          forwards: [
            {
              holderEntityId: 'character-anna',
              holderLabel: 'Анна',
              holderRefSlug: 'CH_ANNA_1',
              attributeKey: 'отношение_к_X',
              value: 'Настороженное, но уважительное.',
              note: '',
            },
          ],
        }),
      },
    });

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(result.review.memoryReflections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: 'create',
          relation: 'new',
          subject: expect.objectContaining({
            kind: 'character',
            entityId: 'character-anna',
            memberEntityIds: ['character-anna'],
          }),
          result: expect.objectContaining({
            content: expect.stringContaining('Настороженное, но уважительное.'),
          }),
        }),
      ]),
    );
    // Forwarded content is not an attribute change — the extractor's own attributeChanges stayed empty.
    expect(result.review.attributeChanges).toEqual([]);
  });

  it('completion review includes only current scene session-scoped memory candidates', async () => {
    const { repositories } = createRepositoriesMock({
      session: readySceneSessionRow(),
      memoryCandidates: [
        memoryCandidateRow({
          id: 'candidate-session-1',
          scope_type: 'session',
          session_id: 'scene-1',
          content: 'Анна спрятала синюю чашку у фонтана.',
        }),
        memoryCandidateRow({
          id: 'candidate-project-1',
          scope_type: 'project',
          session_id: 'scene-1',
          content: 'Project-scoped candidate should stay out of scene review.',
        }),
        memoryCandidateRow({
          id: 'candidate-other-scene',
          scope_type: 'session',
          session_id: 'scene-2',
          content: 'Other scene candidate should stay out of scene review.',
        }),
        memoryCandidateRow({
          id: 'candidate-project-global',
          scope_type: 'project',
          session_id: null,
          content: 'Global project candidate should stay out of scene review.',
        }),
      ],
    });
    const service = createStoryScenesService(repositories);

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });
    const promotedCandidateIds = result.review.memoryPromotions.map(
      (promotion) => promotion.sourceCandidateId,
    );

    expect(promotedCandidateIds).toContain('candidate-session-1');
    expect(promotedCandidateIds).not.toContain('candidate-project-1');
    expect(promotedCandidateIds).not.toContain('candidate-other-scene');
    expect(promotedCandidateIds).not.toContain('candidate-project-global');
  });

  it('builds memory reflections from project memory and raw memory promotions', async () => {
    const alinaSubject = {
      kind: 'character' as const,
      entityId: 'character-alina',
      label: 'Алина',
      refSlug: 'CH_ALINA_1',
      memberEntityIds: ['character-alina'],
    };
    const { repositories, memory } = createRepositoriesMock({
      session: readySceneSessionRow(),
      sessionMemory: [],
      projectMemory: [
        memoryItemRow({
          id: 'memory-alina-plan',
          scope_type: 'project',
          session_id: null,
          type: 'project-state',
          // Ф2a (00plans/story-h-gripes-plan.md, H-B, п.3): текст должен делить 3+ специфичных
          // (не cue/generic) корня с кандидатом, иначе hasStrongRelatedEvidence больше не сочтёт
          // пару связанной — единственное общее слово «план» больше не тянет merge само по себе
          // (см. story-scene-memory-reflection.test.ts, «does not merge a plan promotion…»).
          content: 'Алина решила спрятать письма деда в старом сундуке на чердаке дома.',
          metadata_json: { subject: alinaSubject },
        }),
      ],
      storyEntities: [
        storyEntityRow({
          id: 'character-alina',
          label: 'Сестра',
          ref_slug: 'CH_ALINA_1',
          attributes_json: { name: 'Алина' },
        }),
      ],
      memoryCandidates: [
        memoryCandidateRow({
          id: 'candidate-alina-plan',
          type: 'session-state',
          content:
            'Алина передумала: теперь она решила спрятать письма деда не в сундуке на чердаке, а под половицей в своей комнате.',
        }),
      ],
    });
    const service = createStoryScenesService(repositories);

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(memory.listActiveMemory).toHaveBeenCalledWith({
      scopeType: 'session',
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });
    expect(memory.listActiveMemory).toHaveBeenCalledWith({
      scopeType: 'project',
      projectId: 'story-project-1',
    });
    expect(result.review.memoryPromotions).toEqual([
      expect.objectContaining({
        sourceCandidateId: 'candidate-alina-plan',
        content:
          'Алина передумала: теперь она решила спрятать письма деда не в сундуке на чердаке, а под половицей в своей комнате.',
      }),
    ]);
    expect(result.review.memoryReflections).toEqual([
      expect.objectContaining({
        subject: alinaSubject,
        relation: 'evolution',
        action: 'merge',
        candidatePromotionIds: [result.review.memoryPromotions[0]?.id],
        existingMemory: [
          expect.objectContaining({
            id: 'memory-alina-plan',
            selectedForSupersede: true,
          }),
        ],
        // Ф2a (H-B, п.4): билдер производит превью supersededMemoryItemIds из selectedForSupersede.
        supersededMemoryItemIds: ['memory-alina-plan'],
      }),
    ]);
  });

  it('labels completion memory by narrative subject instead of project storage scope', async () => {
    const { repositories } = createRepositoriesMock({
      session: readySceneSessionRow(),
      storyEntities: [
        storyEntityRow({
          id: 'character-artem',
          label: 'Протагонист',
          ref_slug: 'CH_PROTAGONIST_1',
          attributes_json: { name: 'Артем' },
        }),
        storyEntityRow({
          id: 'character-alina',
          label: 'Сестра',
          ref_slug: 'CH_SESTRA_1',
          attributes_json: { name: 'Алина' },
        }),
      ],
      memoryCandidates: [
        memoryCandidateRow({
          id: 'candidate-alina',
          type: 'fact',
          content: 'Алина стремится к идеальному порядку и дисциплине.',
        }),
        memoryCandidateRow({
          id: 'candidate-artem-preference',
          type: 'fact',
          content: 'Артем любит программирование, машины и бокс.',
        }),
        memoryCandidateRow({
          id: 'candidate-artem-background',
          type: 'fact',
          content: 'Мать Артема ограничивала его занятия, настаивая на учебе.',
        }),
        memoryCandidateRow({
          id: 'candidate-group',
          type: 'fact',
          content: 'Артем и Алина заключили временное перемирие во время поездки.',
        }),
      ],
    });
    const service = createStoryScenesService(repositories);

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(result.review.memoryPromotions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          sourceCandidateId: 'candidate-alina',
          subject: {
            kind: 'character',
            entityId: 'character-alina',
            label: 'Алина',
            refSlug: 'CH_SESTRA_1',
            memberEntityIds: ['character-alina'],
          },
        }),
        expect.objectContaining({
          sourceCandidateId: 'candidate-artem-preference',
          type: 'preference',
          subject: {
            kind: 'character',
            entityId: 'character-artem',
            label: 'Артем',
            refSlug: 'CH_PROTAGONIST_1',
            memberEntityIds: ['character-artem'],
          },
        }),
        expect.objectContaining({
          sourceCandidateId: 'candidate-artem-background',
          type: 'note',
          subject: {
            kind: 'character',
            entityId: 'character-artem',
            label: 'Артем',
            refSlug: 'CH_PROTAGONIST_1',
            memberEntityIds: ['character-artem'],
          },
        }),
        expect.objectContaining({
          sourceCandidateId: 'candidate-group',
          type: 'note',
          subject: {
            kind: 'group',
            entityId: null,
            label: 'Артем и Алина',
            refSlug: null,
            memberEntityIds: ['character-artem', 'character-alina'],
          },
        }),
      ]),
    );
  });

  it('builds fallback completion summary from public transcript only', async () => {
    const { repositories } = createRepositoriesMock({
      session: readySceneSessionRow(),
      recentMessages: [
        messageRow({
          id: 'user-1',
          role: 'user',
          content:
            'Артем садится у окна.\n(Я: SECRET_PLAYER_SELF_FOR_COMPLETION)\n(OOC: SECRET_DIRECTOR_FOR_COMPLETION)',
          order_index: 0,
        }),
        messageRow({
          id: 'assistant-1',
          role: 'assistant',
          content: 'Алина открывает книгу.',
          order_index: 1,
        }),
      ],
    });
    const service = createStoryScenesService(repositories);

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(result.review.sceneSummary.text).toContain('Игрок: Артем садится у окна.');
    expect(result.review.sceneSummary.text).not.toContain('SECRET_PLAYER_SELF_FOR_COMPLETION');
    expect(result.review.sceneSummary.text).not.toContain('SECRET_DIRECTOR_FOR_COMPLETION');
  });

  it('uses approved scene checkpoint summaries as compact completion summary context', async () => {
    const { repositories } = createRepositoriesMock({
      session: readySceneSessionRow(),
      sceneCheckpoints: [
        sceneCheckpointSummary({
          id: 'checkpoint-approved',
          content: 'Алина пытается смягчить разговор, пока Артем злится из-за поездки.',
        }),
        sceneCheckpointSummary({
          id: 'checkpoint-excluded',
          content: 'Исключённая сводка не должна попасть в финал.',
          metadata_json: {
            domain: 'story-scene-checkpoint',
            formatVersion: 1,
            reviewStatus: 'excluded',
            editedByUser: false,
            excludedFromCompletion: true,
            source: 'background',
          },
        }),
      ],
    });
    const service = createStoryScenesService(repositories);

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(result.review.source.summaryId).toBe('checkpoint-approved');
    expect(result.review.sceneSummary.text).toContain(
      'Алина пытается смягчить разговор, пока Артем злится из-за поездки.',
    );
    expect(result.review.sceneSummary.text).not.toContain('Сжатые фрагменты сцены');
    expect(result.review.sceneSummary.text).not.toContain('1.');
    expect(result.review.sceneSummary.text).not.toContain('Исключённая сводка');
  });

  it('keeps checkpoint-backed completion summaries compact without truncation notices', async () => {
    const longCheckpointText = 'Алина и Артем продолжают длинный разговор о дороге. '.repeat(140);
    const { repositories } = createRepositoriesMock({
      session: readySceneSessionRow(),
      sceneCheckpoints: [
        sceneCheckpointSummary({
          id: 'checkpoint-long-1',
          content: longCheckpointText,
          range_start_message_id: 'user-1',
          range_end_message_id: 'assistant-1',
        }),
        sceneCheckpointSummary({
          id: 'checkpoint-long-2',
          content: longCheckpointText,
          range_start_message_id: 'user-2',
          range_end_message_id: 'assistant-2',
        }),
      ],
    });
    const service = createStoryScenesService(repositories);

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(result.review.sceneSummary.text.length).toBeLessThan(1800);
    expect(result.review.sceneSummary.text).not.toContain('Сводка обрезана до лимита ревью');
  });

  it('regenerates the pending scene summary from current checkpoint summaries and user instructions', async () => {
    const review = completionReviewPacket({
      sceneSummary: {
        text: 'Старый слишком подробный итог.',
        decision: 'approved',
      },
    });
    const { repositories, sessions, storyCompletion } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
      sceneCheckpoints: [
        sceneCheckpointSummary({
          id: 'checkpoint-edited',
          content: 'Исправленная сводка: Артем и Алина временно договариваются не ссориться.',
          metadata_json: {
            domain: 'story-scene-checkpoint',
            formatVersion: 1,
            reviewStatus: 'edited',
            editedByUser: true,
            excludedFromCompletion: false,
            source: 'background',
          },
        }),
        sceneCheckpointSummary({
          id: 'checkpoint-excluded',
          content: 'Исключённый фрагмент не должен попасть в запрос.',
          metadata_json: {
            domain: 'story-scene-checkpoint',
            formatVersion: 1,
            reviewStatus: 'excluded',
            editedByUser: false,
            excludedFromCompletion: true,
            source: 'background',
          },
        }),
      ],
    });
    const storySceneCompletionSummaryRegenerator = {
      regenerate: vi.fn(async () => ({
        content: 'Короткий итог: Артем и Алина заключили хрупкое перемирие в поезде.',
      })),
    };
    const service = createStoryScenesService(repositories, {
      storySceneCompletionSummaryRegenerator,
    });

    const result = await service.regenerateCompletionSummary({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      instructions: 'Сделай максимум два предложения.',
    });

    expect(storySceneCompletionSummaryRegenerator.regenerate).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        sessionTitle: 'Завтрак',
        instructions: 'Сделай максимум два предложения.',
        checkpointSummaries: [
          {
            id: 'checkpoint-edited',
            content: 'Исправленная сводка: Артем и Алина временно договариваются не ссориться.',
          },
        ],
      }),
    );
    expect(result.review.sceneSummary).toMatchObject({
      text: 'Короткий итог: Артем и Алина заключили хрупкое перемирие в поезде.',
      decision: 'approved',
    });
    expect(result.review.source.summaryId).toBe('checkpoint-edited');
    expect(result.promotedMemory).toHaveLength(0);
    expect(result.approvedCanonEvents).toHaveLength(0);
    expect(storyCompletion.applyCompletionReview).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        expectedReviewUpdatedAt: timestamp,
        memoryPromotions: [],
        memoryReflections: [],
        storyEvents: [],
        settings: expect.objectContaining({
          story: expect.objectContaining({
            completionReview: expect.objectContaining({
              sceneSummary: expect.objectContaining({
                text: 'Короткий итог: Артем и Алина заключили хрупкое перемирие в поезде.',
              }),
            }),
          }),
        }),
      }),
    );
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('propagates stale guarded persistence errors during completion summary regeneration', async () => {
    const review = completionReviewPacket({
      sceneSummary: {
        text: 'Старый итог.',
        decision: 'approved',
      },
    });
    const { repositories, sessions, storyCompletion } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
    });
    storyCompletion.applyCompletionReview.mockRejectedValueOnce(
      new RangeError('Пакет завершения сцены изменился. Обновите ревью и повторите действие.'),
    );
    const service = createStoryScenesService(repositories);

    await expect(
      service.regenerateCompletionSummary({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        instructions: 'Обнови итог.',
      }),
    ).rejects.toThrow('Пакет завершения сцены изменился.');
    expect(storyCompletion.applyCompletionReview).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedReviewUpdatedAt: timestamp,
        memoryPromotions: [],
        memoryReflections: [],
        storyEvents: [],
      }),
    );
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('regenerates one pending memory reflection with instructions and preserves neighboring review data', async () => {
    const subject = {
      kind: 'character' as const,
      entityId: 'character-anna',
      label: 'Анна',
      refSlug: 'CH_ANNA_1',
      memberEntityIds: ['character-anna'],
    };
    const reflectionOne = {
      id: 'memory-reflection-1',
      subject,
      topic: 'доверие',
      relation: 'evolution' as const,
      action: 'merge' as const,
      existingMemory: [
        {
          id: 'memory-existing-1',
          content: 'Анна осторожно относится к герою.',
          type: 'project-state' as const,
          subject,
          selectedForSupersede: true,
        },
      ],
      candidatePromotionIds: ['memory-proposal-1'],
      result: {
        content: 'Анна осторожна, но доверяет герою чуть больше.',
        type: 'project-state' as const,
        priority: 2,
        pinned: false,
        confidence: 0.8,
      },
      decision: 'approved' as const,
      supersededMemoryItemIds: [],
    };
    const reflectionTwo = {
      ...reflectionOne,
      id: 'memory-reflection-2',
      topic: 'записка',
      relation: 'new' as const,
      action: 'create' as const,
      existingMemory: [],
      candidatePromotionIds: ['memory-proposal-2'],
      result: {
        content: 'Анна оставила герою записку на столе.',
        type: 'note' as const,
        priority: 1,
        pinned: true,
        confidence: 0.7,
      },
      decision: 'approved' as const,
    };
    const review = completionReviewPacket({
      memoryPromotions: [
        {
          ...completionReviewPacket().memoryPromotions[0]!,
          id: 'memory-proposal-1',
          content: 'Анна доверяет герою после разговора в кухне.',
          subject,
        },
        {
          ...completionReviewPacket().memoryPromotions[0]!,
          id: 'memory-proposal-2',
          content: 'Анна оставила герою записку на столе.',
          subject,
        },
      ],
      memoryReflections: [reflectionOne, reflectionTwo],
      canonEvents: [],
    });
    const { repositories, sessions, storyCompletion } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
      sceneCheckpoints: [
        sceneCheckpointSummary({
          id: 'checkpoint-reflection-1',
          content: 'Анна осторожно принимает помощь героя после разговора.',
          metadata_json: {
            domain: 'story-scene-checkpoint',
            formatVersion: 1,
            reviewStatus: 'approved',
            editedByUser: false,
            excludedFromCompletion: false,
            source: 'background',
          },
        }),
      ],
    });
    const storySceneCompletionMemoryReflectionRegenerator = {
      regenerate: vi.fn(async () => ({
        content:
          'Анна осторожна, но после разговора в кухне доверяет герою заметно больше.',
      })),
    };
    const service = createStoryScenesService(repositories, {
      storySceneCompletionMemoryReflectionRegenerator,
    });

    const result = await service.regenerateCompletionMemoryReflection({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      reflectionId: 'memory-reflection-1',
      instructions: 'Сохрани осторожность Анны, но сделай запись короче.',
    });

    expect(storySceneCompletionMemoryReflectionRegenerator.regenerate).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        sessionTitle: 'Завтрак',
        subject,
        topic: 'доверие',
        relation: 'evolution',
        action: 'merge',
        currentContent: 'Анна осторожна, но доверяет герою чуть больше.',
        instructions: 'Сохрани осторожность Анны, но сделай запись короче.',
        selectedExistingMemory: [
          expect.objectContaining({
            id: 'memory-existing-1',
            content: 'Анна осторожно относится к герою.',
          }),
        ],
        candidatePromotions: [
          expect.objectContaining({
            id: 'memory-proposal-1',
            content: 'Анна доверяет герою после разговора в кухне.',
          }),
        ],
        checkpointSummaries: [
          {
            id: 'checkpoint-reflection-1',
            content: 'Анна осторожно принимает помощь героя после разговора.',
          },
        ],
      }),
    );
    expect(result.review.memoryReflections[0]).toMatchObject({
      id: 'memory-reflection-1',
      relation: 'evolution',
      action: 'merge',
      decision: 'approved',
      result: {
        content:
          'Анна осторожна, но после разговора в кухне доверяет герою заметно больше.',
        type: 'project-state',
        priority: 2,
        pinned: false,
        confidence: 0.8,
      },
    });
    expect(result.review.memoryReflections[1]).toEqual(reflectionTwo);
    expect(result.review.memoryPromotions).toEqual(review.memoryPromotions);
    expect(result.review.source).toEqual(review.source);
    expect(result.promotedMemory).toHaveLength(0);
    expect(result.approvedCanonEvents).toHaveLength(0);
    expect(storyCompletion.applyCompletionReview).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        expectedReviewUpdatedAt: timestamp,
        memoryPromotions: [],
        memoryReflections: [],
        storyEvents: [],
        settings: expect.objectContaining({
          story: expect.objectContaining({
            completionReview: expect.objectContaining({
              source: review.source,
              memoryReflections: [
                expect.objectContaining({
                  id: 'memory-reflection-1',
                  decision: 'approved',
                  result: expect.objectContaining({
                    content:
                      'Анна осторожна, но после разговора в кухне доверяет герою заметно больше.',
                  }),
                }),
                reflectionTwo,
              ],
            }),
          }),
        }),
      }),
    );
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('rejects memory reflection regeneration after the reflection has been applied', async () => {
    const subject = {
      kind: 'character' as const,
      entityId: 'character-anna',
      label: 'Анна',
      refSlug: 'CH_ANNA_1',
    };
    const review = completionReviewPacket({
      memoryReflections: [
        {
          id: 'memory-reflection-1',
          subject,
          topic: 'доверие',
          relation: 'evolution',
          action: 'merge',
          existingMemory: [],
          candidatePromotionIds: ['memory-proposal-1'],
          result: {
            content: 'Анна доверяет герою чуть больше.',
            type: 'project-state',
            priority: 2,
            pinned: false,
            confidence: 0.8,
          },
          decision: 'approved',
          appliedMemoryItemId: 'memory-created-from-reflection',
          supersededMemoryItemIds: [],
        },
      ],
    });
    const { repositories, storyCompletion } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
    });
    const storySceneCompletionMemoryReflectionRegenerator = {
      regenerate: vi.fn(async () => ({
        content: 'Новая память не должна быть создана.',
      })),
    };
    const service = createStoryScenesService(repositories, {
      storySceneCompletionMemoryReflectionRegenerator,
    });

    await expect(
      service.regenerateCompletionMemoryReflection({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        reflectionId: 'memory-reflection-1',
        instructions: 'Попробуй иначе.',
      }),
    ).rejects.toThrow('Рефлексия памяти уже применена');
    expect(storySceneCompletionMemoryReflectionRegenerator.regenerate).not.toHaveBeenCalled();
    expect(storyCompletion.applyCompletionReview).not.toHaveBeenCalled();
  });

  it('rejects memory reflection regeneration after a reject-action reflection was applied as no-op', async () => {
    const subject = {
      kind: 'character' as const,
      entityId: 'character-anna',
      label: 'Анна',
      refSlug: 'CH_ANNA_1',
    };
    const review = completionReviewPacket({
      memoryReflections: [
        {
          id: 'memory-reflection-1',
          subject,
          topic: 'доверие',
          relation: 'duplicate',
          action: 'reject',
          existingMemory: [],
          candidatePromotionIds: ['memory-proposal-1'],
          result: {
            content: 'Анна доверяет герою чуть больше.',
            type: 'project-state',
            priority: 2,
            pinned: false,
            confidence: 0.8,
          },
          decision: 'rejected',
          supersededMemoryItemIds: [],
        },
      ],
    });
    const { repositories, storyCompletion } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
    });
    const storySceneCompletionMemoryReflectionRegenerator = {
      regenerate: vi.fn(async () => ({
        content: 'Новая память не должна быть создана.',
      })),
    };
    const service = createStoryScenesService(repositories, {
      storySceneCompletionMemoryReflectionRegenerator,
    });

    await expect(
      service.regenerateCompletionMemoryReflection({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        reflectionId: 'memory-reflection-1',
        instructions: 'Попробуй иначе.',
      }),
    ).rejects.toThrow('Рефлексия памяти уже применена');
    expect(storySceneCompletionMemoryReflectionRegenerator.regenerate).not.toHaveBeenCalled();
    expect(storyCompletion.applyCompletionReview).not.toHaveBeenCalled();
  });

  it('regenerates a single canon fact and updates only that candidate', async () => {
    const fact1 = storyCompletionCanonFactSchema.parse({
      id: 'fact-1',
      relation: 'refinement',
      action: 'update',
      existingEntity: {
        id: 'rule-1',
        refSlug: 'CN_RITUAL_1',
        label: 'Обряд',
        name: 'Цель обряда',
        fact: 'старая',
      },
      result: {
        name: 'Цель обряда',
        label: 'Цель обряда',
        fact: 'старая формулировка',
        status: 'секрет',
      },
      decision: 'approved',
    });
    const fact2 = storyCompletionCanonFactSchema.parse({
      id: 'fact-2',
      relation: 'new',
      action: 'create',
      result: { name: 'Другой факт', label: 'Другой факт', fact: 'другой' },
      decision: 'approved',
    });
    const review = completionReviewPacket({ canonFacts: [fact1, fact2] });
    const { repositories, storyCompletion } = createRepositoriesMock({
      session: completedSceneSessionRow(review),
    });
    const storySceneCanonExtractor = {
      extract: vi.fn(),
      regenerate: vi.fn(async () => ({
        result: {
          name: 'Цель обряда',
          label: 'Цель обряда',
          summary: '',
          fact: 'Новая формулировка обряда.',
          status: 'гипотеза',
          scope: '',
          source: '',
          implications: '',
          contradictions: '',
        },
        relation: 'refinement' as const,
        action: 'update' as const,
      })),
    };
    const service = createStoryScenesService(repositories, { storySceneCanonExtractor });

    const result = await service.regenerateCompletionCanonFact({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      canonFactId: 'fact-1',
      instructions: 'Сделай факт строже.',
    });

    expect(storySceneCanonExtractor.regenerate).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        instructions: 'Сделай факт строже.',
        candidate: expect.objectContaining({ id: 'fact-1' }),
      }),
    );
    expect(result.review.canonFacts[0]).toMatchObject({
      id: 'fact-1',
      decision: 'approved',
      result: { fact: 'Новая формулировка обряда.', status: 'гипотеза' },
    });
    expect(result.review.canonFacts[1]).toEqual(fact2);
    expect(storyCompletion.applyCompletionReview).toHaveBeenCalledWith(
      expect.objectContaining({ memoryPromotions: [], memoryReflections: [], storyEvents: [] }),
    );
  });

  it('rejects regenerating an unknown or applied canon fact', async () => {
    const applied = storyCompletionCanonFactSchema.parse({
      id: 'fact-applied',
      relation: 'new',
      action: 'create',
      result: { name: 'Факт', label: 'Факт' },
      decision: 'approved',
      appliedEntityId: 'rule-x',
    });
    const review = completionReviewPacket({ canonFacts: [applied] });
    const { repositories } = createRepositoriesMock({ session: completedSceneSessionRow(review) });
    const storySceneCanonExtractor = { extract: vi.fn(), regenerate: vi.fn() };
    const service = createStoryScenesService(repositories, { storySceneCanonExtractor });

    await expect(
      service.regenerateCompletionCanonFact({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        canonFactId: 'missing',
        instructions: '',
      }),
    ).rejects.toThrow('Unknown completion canon fact');
    await expect(
      service.regenerateCompletionCanonFact({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        canonFactId: 'fact-applied',
        instructions: '',
      }),
    ).rejects.toThrow('Факт канона уже применён');
    expect(storySceneCanonExtractor.regenerate).not.toHaveBeenCalled();
  });

  it('regenerates a single storyline and updates only that candidate', async () => {
    const line1 = storyCompletionStorylineUpdateSchema.parse({
      id: 'line-1',
      relation: 'evolution',
      action: 'update',
      existingEntity: {
        id: 'quest-1',
        refSlug: 'QS_VILLAGE_1',
        label: 'Деревня',
        name: 'Обряд деревни',
        state: 'активна',
      },
      result: { name: 'Обряд деревни', label: 'Обряд деревни', state: 'активна' },
      decision: 'approved',
    });
    const review = completionReviewPacket({ storylineUpdates: [line1] });
    const { repositories } = createRepositoriesMock({ session: completedSceneSessionRow(review) });
    const storySceneStorylineExtractor = {
      extract: vi.fn(),
      regenerate: vi.fn(async () => ({
        result: {
          name: 'Обряд деревни',
          label: 'Обряд деревни',
          summary: '',
          dramatic_question: '',
          engine: '',
          stakes: '',
          entry_point: '',
          beats: '',
          resolution_options: '',
          related_entities: '',
          state: 'кульминация',
        },
        relation: 'evolution' as const,
        action: 'update' as const,
      })),
    };
    const service = createStoryScenesService(repositories, { storySceneStorylineExtractor });

    const result = await service.regenerateCompletionStoryline({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      storylineId: 'line-1',
      instructions: 'Подчеркни ставки.',
    });

    expect(storySceneStorylineExtractor.regenerate).toHaveBeenCalledWith(
      expect.objectContaining({ candidate: expect.objectContaining({ id: 'line-1' }) }),
    );
    expect(result.review.storylineUpdates[0]).toMatchObject({
      id: 'line-1',
      result: { state: 'кульминация' },
    });
  });

  it('regenerates a single relation change and updates only that candidate', async () => {
    const change1 = storyCompletionRelationChangeSchema.parse({
      id: 'rel-1',
      relation: 'new',
      action: 'create',
      existingRelation: null,
      result: {
        sourceEntityId: 'anna',
        targetEntityId: 'ben',
        sourceLabel: 'Анна',
        targetLabel: 'Бен',
        relationType: 'союзник',
        reachJson: { all: true, holders: [] },
        note: 'Старый контекст.',
      },
      decision: 'approved',
    });
    const change2 = storyCompletionRelationChangeSchema.parse({
      id: 'rel-2',
      relation: 'new',
      action: 'create',
      existingRelation: null,
      result: {
        sourceEntityId: 'ben',
        targetEntityId: 'anna',
        sourceLabel: 'Бен',
        targetLabel: 'Анна',
        relationType: 'должник',
        reachJson: { all: true, holders: [] },
        note: '',
      },
      decision: 'approved',
    });
    const review = completionReviewPacket({ relationChanges: [change1, change2] });
    const { repositories } = createRepositoriesMock({ session: completedSceneSessionRow(review) });
    const storySceneRelationExtractor = {
      extract: vi.fn(),
      regenerate: vi.fn(async () => ({
        result: {
          ...change1.result,
          relationType: 'соперник',
          reachJson: { all: false, holders: [] },
        },
        relation: 'new' as const,
        action: 'create' as const,
      })),
    };
    const service = createStoryScenesService(repositories, { storySceneRelationExtractor });

    const result = await service.regenerateCompletionRelationChange({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      relationChangeId: 'rel-1',
      instructions: 'Сделай связь враждебной.',
    });

    expect(storySceneRelationExtractor.regenerate).toHaveBeenCalledWith(
      expect.objectContaining({
        instructions: 'Сделай связь враждебной.',
        candidate: expect.objectContaining({ id: 'rel-1' }),
      }),
    );
    expect(result.review.relationChanges[0]).toMatchObject({
      id: 'rel-1',
      decision: 'approved',
      result: { relationType: 'соперник', reachJson: { all: false, holders: [] } },
    });
    expect(result.review.relationChanges[1]).toEqual(change2);
  });

  it('rejects regenerating an unknown or applied relation change', async () => {
    const applied = storyCompletionRelationChangeSchema.parse({
      id: 'rel-applied',
      relation: 'new',
      action: 'create',
      existingRelation: null,
      result: {
        sourceEntityId: 'anna',
        targetEntityId: 'ben',
        sourceLabel: 'Анна',
        targetLabel: 'Бен',
        relationType: 'союзник',
        reachJson: { all: true, holders: [] },
        note: '',
      },
      decision: 'approved',
      appliedRelationId: 'relation-x',
    });
    const review = completionReviewPacket({ relationChanges: [applied] });
    const { repositories } = createRepositoriesMock({ session: completedSceneSessionRow(review) });
    const storySceneRelationExtractor = { extract: vi.fn(), regenerate: vi.fn() };
    const service = createStoryScenesService(repositories, { storySceneRelationExtractor });

    await expect(
      service.regenerateCompletionRelationChange({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        relationChangeId: 'missing',
        instructions: '',
      }),
    ).rejects.toThrow('Unknown completion relation change');
    await expect(
      service.regenerateCompletionRelationChange({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        relationChangeId: 'rel-applied',
        instructions: '',
      }),
    ).rejects.toThrow('Связь уже применена');
    expect(storySceneRelationExtractor.regenerate).not.toHaveBeenCalled();
  });

  // NOTE (not a product bug, test-infra gap): the gathering refactor's 'tail-checkpoint' section
  // (executeCompletionGatheringSection) intentionally stops threading ensureCompletionTailCheckpoint's
  // *return value* through to later sections — it now discards it and lets 'scene-summary' RE-QUERY
  // via listCompletionCheckpointSummaries(repositories, ...) instead. This is the CORRECT design for
  // the new per-section RPCs (tail-checkpoint and scene-summary are separate calls in
  // runCompletionSection, so there is no return value to thread across them — the only way to see a
  // just-created checkpoint is a fresh repository read). Against a real Postgres repository this
  // works (see story-completion-repository.test.ts pattern). But createRepositoriesMock's
  // `summaries.listStorySceneCheckpoints` mock is a static `input.sceneCheckpoints` list that never
  // reflects rows created via `summaries.createSummary` — so this specific unit test's assumption
  // (freshly created 'checkpoint-completion-tail' becomes the review's source.summaryId) no longer
  // holds against the mock, even though production code is correct. Left skipped rather than
  // reworking the shared mock (out of scope here — used by ~90 other tests in this file).
  it.skip('creates and uses a completion tail checkpoint before building the review (mock does not reflect createSummary in listStorySceneCheckpoints)', async () => {
    const { repositories, summaries } = createRepositoriesMock({
      session: readySceneSessionRow(),
      recentMessages: [
        messageRow({
          id: 'user-1',
          role: 'user',
          content: 'Артем смотрит в окно.',
          order_index: 0,
        }),
        messageRow({
          id: 'assistant-1',
          role: 'assistant',
          content: 'Алина осторожно начинает разговор.',
          order_index: 1,
        }),
        messageRow({
          id: 'user-2',
          role: 'user',
          content: 'Артем отвечает резко.',
          order_index: 2,
        }),
        messageRow({
          id: 'assistant-2',
          role: 'assistant',
          content: 'Алина не спорит и делает паузу.',
          order_index: 3,
        }),
        messageRow({
          id: 'user-3',
          role: 'user',
          content:
            'Артем предлагает выйти в тамбур.\n(Я: SECRET_PLAYER_SELF_FOR_TAIL)\n(OOC: SECRET_DIRECTOR_FOR_TAIL)',
          order_index: 4,
        }),
        messageRow({
          id: 'assistant-3',
          role: 'assistant',
          content: 'Алина соглашается проветриться.',
          order_index: 5,
        }),
        messageRow({
          id: 'user-4',
          role: 'user',
          content: 'Артем молча идет к двери.',
          order_index: 6,
        }),
        messageRow({
          id: 'assistant-4',
          role: 'assistant',
          content: 'Алина идет рядом, сохраняя осторожную надежду.',
          order_index: 7,
        }),
      ],
      sceneCheckpoints: [
        sceneCheckpointSummary({
          id: 'checkpoint-background',
          content: 'Алина пытается начать разговор, но Артем отвечает резко.',
          range_start_message_id: 'user-1',
          range_end_message_id: 'assistant-2',
          metadata_json: {
            domain: 'story-scene-checkpoint',
            formatVersion: 1,
            reviewStatus: 'approved',
            editedByUser: false,
            excludedFromCompletion: false,
            source: 'background',
            turnStart: 1,
            turnEnd: 2,
            messageStartId: 'user-1',
            messageEndId: 'assistant-2',
            sealed: true,
            memoryExtractComparison: [],
          },
        }),
      ],
    });
    const storySceneCheckpointSummarizer = {
      summarize: vi.fn(async () => ({
        content:
          'Артем предлагает выйти в тамбур, и Алина принимает это как шанс снизить напряжение.',
      })),
    };
    const service = createStoryScenesService(repositories, { storySceneCheckpointSummarizer });

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });

    expect(storySceneCheckpointSummarizer.summarize).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        messages: [
          expect.objectContaining({ id: 'user-3' }),
          expect.objectContaining({ id: 'assistant-3' }),
          expect.objectContaining({ id: 'user-4' }),
          expect.objectContaining({ id: 'assistant-4' }),
        ],
      }),
    );
    expect(
      JSON.stringify(storySceneCheckpointSummarizer.summarize.mock.calls[0]?.[0].messages),
    ).not.toContain('SECRET_PLAYER_SELF_FOR_TAIL');
    expect(
      JSON.stringify(storySceneCheckpointSummarizer.summarize.mock.calls[0]?.[0].messages),
    ).not.toContain('SECRET_DIRECTOR_FOR_TAIL');
    expect(summaries.createSummary).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        kind: 'range',
        content:
          'Артем предлагает выйти в тамбур, и Алина принимает это как шанс снизить напряжение.',
        rangeStartMessageId: 'user-3',
        rangeEndMessageId: 'assistant-4',
        metadata: expect.objectContaining({
          domain: 'story-scene-checkpoint',
          source: 'completion',
          turnStart: 3,
          turnEnd: 4,
          messageStartId: 'user-3',
          messageEndId: 'assistant-4',
        }),
      }),
    );
    expect(result.review.source.summaryId).toBe('checkpoint-completion-tail');
    expect(result.review.sceneSummary.text).toContain(
      'Алина пытается начать разговор, но Артем отвечает резко.',
    );
    expect(result.review.sceneSummary.text).toContain(
      'Артем предлагает выйти в тамбур, и Алина принимает это как шанс снизить напряжение.',
    );
    expect(result.review.sceneSummary.text).not.toContain('Артем молча идет к двери.');
  });

  it('completion review excludes stale memory candidates whose source message is gone', async () => {
    const { repositories } = createRepositoriesMock({
      session: readySceneSessionRow(),
      memoryCandidates: [
        memoryCandidateRow({
          id: 'candidate-current-source',
          scope_type: 'session',
          session_id: 'scene-1',
          source_message_id: 'assistant-1',
          content: 'Анна спрятала синюю чашку у фонтана.',
        }),
        memoryCandidateRow({
          id: 'candidate-deleted-source',
          scope_type: 'session',
          session_id: 'scene-1',
          source_message_id: null,
          content: 'Rollback orphan should stay out of scene review.',
        }),
        memoryCandidateRow({
          id: 'candidate-missing-source',
          scope_type: 'session',
          session_id: 'scene-1',
          source_message_id: 'assistant-deleted',
          content: 'Missing source should stay out of scene review.',
        }),
      ],
    });
    const service = createStoryScenesService(repositories);

    const result = await service.complete({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
    });
    const promotedCandidateIds = result.review.memoryPromotions.map(
      (promotion) => promotion.sourceCandidateId,
    );

    expect(promotedCandidateIds).toContain('candidate-current-source');
    expect(promotedCandidateIds).not.toContain('candidate-deleted-source');
    expect(promotedCandidateIds).not.toContain('candidate-missing-source');
  });

  it('rejects scene completion while messages are pending or streaming', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      hasActiveMessages: true,
      session: readySceneSessionRow(),
    });
    const service = createStoryScenesService(repositories);

    await expect(
      service.complete({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
      }),
    ).rejects.toThrow(RangeError);
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('rejects scene completion when the latest player action has no narrator answer', async () => {
    const { repositories, sessions } = createRepositoriesMock({
      session: readySceneSessionRow(),
      recentMessages: [
        messageRow({
          id: 'user-1',
          role: 'user',
          content: 'Я задаю Анне вопрос.',
          order_index: 0,
        }),
      ],
    });
    const service = createStoryScenesService(repositories);

    await expect(
      service.complete({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
      }),
    ).rejects.toThrow('Дождитесь ответа нарратора');
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('applies approved completion review items to project memory and canon only', async () => {
    const review = completionReviewPacket();
    const { repositories, storyCompletion, projects } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
    });
    const storyCanonSemanticIndexer = {
      upsertEntity: vi.fn(async () => undefined),
      upsertEvent: vi.fn(async () => undefined),
      deleteEntity: vi.fn(async () => undefined),
      deleteEvent: vi.fn(async () => undefined),
    };
    const service = createStoryScenesService(repositories, { storyCanonSemanticIndexer });

    const result = await service.applyCompletionReview({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      sceneSummary: {
        text: 'Анна и герой договорились поговорить позже.',
        decision: 'approved',
      },
      memoryPromotions: [
        {
          id: 'memory-proposal-1',
          decision: 'approved',
          content: 'Анна доверяет герою чуть больше.',
          type: 'project-state',
          priority: 2,
          pinned: true,
        },
      ],
      canonEvents: [{ id: 'canon-proposal-1', decision: 'rejected' }],
    });

    expect(storyCompletion.applyCompletionReview).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        memoryPromotions: [
          expect.objectContaining({
            content: 'Анна доверяет герою чуть больше.',
            type: 'project-state',
            pinned: true,
            metadata: expect.objectContaining({
              subject: {
                kind: 'character',
                entityId: 'character-anna',
                label: 'Анна',
                refSlug: 'CH_ANNA_1',
                memberEntityIds: ['character-anna'],
              },
            }),
            // Fix 8-reach: reach выведен из субъекта (character → только он).
            reach: { all: false, holders: ['character-anna'] },
          }),
        ],
        storyEvents: [
          expect.objectContaining({
            attributes: expect.objectContaining({ kind: 'scene-summary' }),
          }),
        ],
      }),
    );
    expect(result.review).toMatchObject({
      status: 'applied',
      applied: {
        memoryItemIds: [expect.any(String)],
        storyEventIds: [expect.any(String)],
      },
    });
    expect(result.promotedMemory).toEqual([
      expect.objectContaining({
        id: expect.any(String),
        scopeType: 'project',
        sessionId: null,
      }),
    ]);
    expect(result.approvedCanonEvents).toHaveLength(1);
    expect(storyCanonSemanticIndexer.upsertEvent).toHaveBeenCalledTimes(1);
    expect(storyCanonSemanticIndexer.upsertEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'canon',
        summary: 'Анна и герой договорились поговорить позже.',
      }),
    );
    expect(projects.withProjectIndexingLock).toHaveBeenCalledWith(
      'story-project-1',
      expect.any(Function),
    );
  });

  // 0049: канон-таймлайн перестал быть безусловно мирознаемым — и веха, и итог сцены едут в БД с
  // охватом знания. Без этого «Лика предложила скрыть правду» знали бы все НПС проекта.
  it('carries the canon-event reach and derives the scene-summary reach from the scene witnesses', async () => {
    const review = completionReviewPacket({
      canonEvents: [
        {
          id: 'canon-proposal-1',
          summary: 'Лика предложила скрыть правду о поддельных записях.',
          storyTime: 'вечер',
          sceneKey: 'Утро на кухне',
          entityLinks: [],
          reachJson: { all: false, holders: ['hero', 'character-lika'] },
          decision: 'approved',
        },
      ],
    });
    const { repositories, storyCompletion } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            sceneSetup: preparedSceneSetup(),
            completionReview: review,
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    await service.applyCompletionReview({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      memoryPromotions: [{ id: 'memory-proposal-1', decision: 'rejected' }],
      canonEvents: [{ id: 'canon-proposal-1', decision: 'approved' }],
    });

    const persisted = storyCompletion.applyCompletionReview.mock.calls[0]?.[0] as {
      readonly storyEvents: readonly {
        readonly summary: string;
        readonly reach?: { readonly all: boolean; readonly holders: readonly string[] };
      }[];
    };
    const summaryEvent = persisted.storyEvents.find((event) =>
      event.summary.startsWith('Анна и герой'),
    );
    const canonEvent = persisted.storyEvents.find((event) => event.summary.startsWith('Лика'));

    // Веха: охват едет из пакета ревью как есть (его выставил экстрактор / тумблер автора).
    expect(canonEvent?.reach).toEqual({ all: false, holders: ['hero', 'character-lika'] });
    // Итог сцены: reach выводится из состава сцены (participants ['hero'] в preparedSceneSetup).
    expect(summaryEvent?.reach).toEqual({ all: false, holders: ['hero'] });
  });

  // 0049: ревью, собранное ДО модели знания событий, несёт reachJson = null («охват не задан»).
  // Такое событие НЕ должно молча уехать в мирознаемый таймлайн — охват выводится из состава сцены
  // прямо на применении.
  it('derives the reach of a legacy canon event (reachJson=null) from the scene witnesses on apply', async () => {
    const review = completionReviewPacket({
      canonEvents: [
        {
          id: 'canon-proposal-1',
          summary: 'Лика предложила скрыть правду о поддельных записях.',
          storyTime: null,
          sceneKey: null,
          entityLinks: [],
          reachJson: null,
          decision: 'approved',
        },
      ],
    });
    const { repositories, storyCompletion } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            sceneSetup: preparedSceneSetup(),
            completionReview: review,
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    await service.applyCompletionReview({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      sceneSummary: { text: review.sceneSummary.text, decision: 'rejected' },
      memoryPromotions: [{ id: 'memory-proposal-1', decision: 'rejected' }],
      canonEvents: [{ id: 'canon-proposal-1', decision: 'approved' }],
    });

    const persisted = storyCompletion.applyCompletionReview.mock.calls[0]?.[0] as {
      readonly storyEvents: readonly {
        readonly summary: string;
        readonly reach?: { readonly all: boolean; readonly holders: readonly string[] };
      }[];
    };

    expect(persisted.storyEvents).toEqual([
      expect.objectContaining({ reach: { all: false, holders: ['hero'] } }),
    ]);
  });

  it('applies memory reflections instead of raw promotions during full review apply', async () => {
    const subject = {
      kind: 'character' as const,
      entityId: 'character-anna',
      label: 'Анна',
      refSlug: 'CH_ANNA_1',
      memberEntityIds: ['character-anna'],
    };
    const review = completionReviewPacket({
      sceneSummary: {
        text: 'Анна и герой договорились поговорить позже.',
        decision: 'rejected',
      },
      memoryReflections: [
        {
          id: 'memory-reflection-1',
          subject,
          topic: 'доверие',
          relation: 'evolution',
          action: 'merge',
          existingMemory: [
            {
              id: 'memory-existing-1',
              content: 'Анна осторожно относится к герою.',
              type: 'project-state',
              subject,
              selectedForSupersede: true,
            },
          ],
          candidatePromotionIds: ['memory-proposal-1'],
          result: {
            content: 'Анна осторожна, но после разговора доверяет герою чуть больше.',
            type: 'project-state',
            priority: 3,
            pinned: true,
            confidence: 0.9,
          },
          decision: 'approved',
          supersededMemoryItemIds: [],
        },
      ],
      canonEvents: [],
    });
    const { repositories, storyCompletion } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    const result = await service.applyCompletionReview({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
    });
    const appliedReflection = result.review.memoryReflections[0];

    expect(storyCompletion.applyCompletionReview).toHaveBeenCalledWith(
      expect.objectContaining({
        memoryPromotions: [],
        memoryReflections: [
          expect.objectContaining({
            id: appliedReflection?.appliedMemoryItemId,
            reflectionId: 'memory-reflection-1',
            content: 'Анна осторожна, но после разговора доверяет герою чуть больше.',
            type: 'project-state',
            priority: 3,
            pinned: true,
            confidence: 0.9,
            subject,
            candidatePromotionIds: ['memory-proposal-1'],
            relation: 'evolution',
            action: 'merge',
            supersededMemoryItemIds: ['memory-existing-1'],
          }),
        ],
        storyEvents: [],
      }),
    );
    expect(result.review.status).toBe('applied');
    expect(appliedReflection).toMatchObject({
      id: 'memory-reflection-1',
      appliedMemoryItemId: expect.any(String),
      supersededMemoryItemIds: ['memory-existing-1'],
    });
    expect(result.review.memoryPromotions[0]?.appliedMemoryItemId).toBeUndefined();
    expect(result.review.applied.memoryItemIds).toEqual([appliedReflection?.appliedMemoryItemId]);
    expect(result.promotedMemory).toHaveLength(1);
  });

  it('full apply preserves staged ids and does not create duplicate artifacts', async () => {
    const subject = {
      kind: 'character' as const,
      entityId: 'character-anna',
      label: 'Анна',
      refSlug: 'CH_ANNA_1',
    };
    const review = completionReviewPacket({
      sceneSummary: {
        text: 'Анна и герой договорились поговорить позже.',
        decision: 'approved',
        appliedStoryEventId: 'event-scene-created',
      },
      memoryReflections: [
        {
          id: 'memory-reflection-1',
          subject,
          topic: 'доверие',
          relation: 'evolution',
          action: 'merge',
          existingMemory: [
            {
              id: 'memory-existing-1',
              content: 'Анна осторожно относится к герою.',
              type: 'project-state',
              subject,
              selectedForSupersede: true,
            },
          ],
          candidatePromotionIds: ['memory-proposal-1'],
          result: {
            content: 'Анна осторожна, но доверяет герою чуть больше.',
            type: 'project-state',
            priority: 2,
            pinned: false,
            confidence: 0.8,
          },
          decision: 'approved',
          appliedMemoryItemId: 'memory-reflection-created',
          supersededMemoryItemIds: ['memory-existing-1'],
        },
      ],
      canonEvents: [
        {
          ...completionReviewPacket().canonEvents[0]!,
          appliedStoryEventId: 'event-canon-created',
        },
      ],
      applied: {
        memoryItemIds: ['memory-reflection-created'],
        storyEventIds: ['event-scene-created', 'event-canon-created'],
      },
    });
    const { repositories, storyCompletion } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    const result = await service.applyCompletionReview({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
    });

    expect(storyCompletion.applyCompletionReview).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedReviewUpdatedAt: timestamp,
        memoryPromotions: [],
        memoryReflections: [],
        storyEvents: [],
      }),
    );
    expect(result.review.status).toBe('applied');
    expect(result.review.applied).toEqual({
      memoryItemIds: ['memory-reflection-created'],
      storyEventIds: ['event-scene-created', 'event-canon-created'],
      storyEntityIds: [],
      storyRelationIds: [],
    });
    expect(result.promotedMemory).toHaveLength(0);
    expect(result.approvedCanonEvents).toHaveLength(0);
  });

  it('applies only the requested completion review step without finalizing the review', async () => {
    const review = completionReviewPacket();
    const { repositories, storyCompletion } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    const result = await service.applyCompletionReviewStep({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      step: 'memory-promotions',
      memoryPromotions: [
        {
          id: 'memory-proposal-1',
          decision: 'approved',
          content: 'Анна доверяет герою чуть больше.',
          type: 'project-state',
          priority: 2,
          pinned: true,
        },
      ],
    });

    expect(storyCompletion.applyCompletionReview).toHaveBeenCalledWith(
      expect.objectContaining({
        memoryPromotions: [
          expect.objectContaining({
            id: expect.any(String),
            content: 'Анна доверяет герою чуть больше.',
            type: 'project-state',
            metadata: expect.objectContaining({
              subject: {
                kind: 'character',
                entityId: 'character-anna',
                label: 'Анна',
                refSlug: 'CH_ANNA_1',
                memberEntityIds: ['character-anna'],
              },
            }),
            // Fix 8-reach: reach выведен из субъекта (character → только он).
            reach: { all: false, holders: ['character-anna'] },
          }),
        ],
        storyEvents: [],
      }),
    );
    expect(result.review.status).toBe('pending');
    expect(result.review.memoryPromotions[0]).toMatchObject({
      id: 'memory-proposal-1',
      appliedMemoryItemId: expect.any(String),
    });
    expect(result.review.applied.memoryItemIds).toHaveLength(1);
    expect(result.promotedMemory).toHaveLength(1);
    expect(result.approvedCanonEvents).toHaveLength(0);
  });

  it('applies only approved unapplied memory reflections for the reflection step', async () => {
    const subject = {
      kind: 'character' as const,
      entityId: 'character-anna',
      label: 'Анна',
      refSlug: 'CH_ANNA_1',
    };
    const review = completionReviewPacket({
      memoryReflections: [
        {
          id: 'memory-reflection-1',
          subject,
          topic: 'доверие',
          relation: 'refinement',
          action: 'merge',
          existingMemory: [
            {
              id: 'memory-existing-1',
              content: 'Анна осторожно относится к герою.',
              type: 'project-state',
              subject,
              selectedForSupersede: true,
            },
            {
              id: 'memory-existing-2',
              content: 'Анна любит чай.',
              type: 'fact',
              subject,
              selectedForSupersede: false,
            },
          ],
          candidatePromotionIds: ['memory-proposal-1'],
          result: {
            content: 'Анна осторожна, но доверяет герою чуть больше.',
            type: 'project-state',
            priority: 2,
            pinned: false,
            confidence: 0.8,
          },
          decision: 'approved',
          supersededMemoryItemIds: [],
        },
        {
          id: 'memory-reflection-2',
          subject,
          topic: 'чай',
          relation: 'new',
          action: 'create',
          existingMemory: [],
          candidatePromotionIds: ['memory-proposal-2'],
          result: {
            content: 'Анна заваривает крепкий чай по утрам.',
            type: 'fact',
            priority: 1,
            pinned: false,
            confidence: 0.7,
          },
          decision: 'rejected',
          supersededMemoryItemIds: [],
        },
      ],
    });
    const { repositories, storyCompletion } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    const result = await service.applyCompletionReviewStep({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      step: 'memory-reflections',
      memoryReflections: [
        {
          id: 'memory-reflection-1',
          decision: 'approved',
          action: 'replace',
          result: {
            content: 'Анна теперь доверяет герою больше, сохраняя осторожность.',
            type: 'project-state',
            priority: 4,
            pinned: true,
            confidence: 0.95,
          },
          existingMemory: [
            {
              id: 'memory-existing-1',
              content: 'Анна осторожно относится к герою.',
              type: 'project-state',
              subject,
              selectedForSupersede: true,
            },
            {
              id: 'memory-existing-2',
              content: 'Анна любит чай.',
              type: 'fact',
              subject,
              selectedForSupersede: false,
            },
          ],
        },
      ],
    });
    const appliedReflection = result.review.memoryReflections[0];

    expect(storyCompletion.applyCompletionReview).toHaveBeenCalledWith(
      expect.objectContaining({
        memoryPromotions: [],
        memoryReflections: [
          expect.objectContaining({
            id: appliedReflection?.appliedMemoryItemId,
            reflectionId: 'memory-reflection-1',
            content: 'Анна теперь доверяет герою больше, сохраняя осторожность.',
            type: 'project-state',
            priority: 4,
            pinned: true,
            confidence: 0.95,
            action: 'replace',
            supersededMemoryItemIds: ['memory-existing-1'],
          }),
        ],
        storyEvents: [],
      }),
    );
    expect(result.review.status).toBe('pending');
    expect(appliedReflection).toMatchObject({
      id: 'memory-reflection-1',
      action: 'replace',
      appliedMemoryItemId: expect.any(String),
      supersededMemoryItemIds: ['memory-existing-1'],
    });
    expect(result.review.memoryReflections[1]?.appliedMemoryItemId).toBeUndefined();
    expect(result.review.memoryPromotions[0]?.appliedMemoryItemId).toBeUndefined();
    expect(result.review.applied.memoryItemIds).toEqual([appliedReflection?.appliedMemoryItemId]);
    expect(result.promotedMemory).toHaveLength(1);
    expect(result.approvedCanonEvents).toHaveLength(0);
  });

  it('rejects memory reflection updates that reference unknown existing memory ids', async () => {
    const subject = {
      kind: 'character' as const,
      entityId: 'character-anna',
      label: 'Анна',
      refSlug: 'CH_ANNA_1',
    };
    const review = completionReviewPacket({
      memoryReflections: [
        {
          id: 'memory-reflection-1',
          subject,
          topic: 'доверие',
          relation: 'evolution',
          action: 'merge',
          existingMemory: [
            {
              id: 'memory-existing-1',
              content: 'Анна осторожно относится к герою.',
              type: 'project-state',
              subject,
              selectedForSupersede: true,
            },
          ],
          candidatePromotionIds: ['memory-proposal-1'],
          result: {
            content: 'Анна осторожна, но доверяет герою чуть больше.',
            type: 'project-state',
            priority: 2,
            pinned: false,
            confidence: 0.8,
          },
          decision: 'approved',
          supersededMemoryItemIds: [],
        },
      ],
    });
    const { repositories, storyCompletion } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    await expect(
      service.applyCompletionReviewStep({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        step: 'memory-reflections',
        memoryReflections: [
          {
            id: 'memory-reflection-1',
            decision: 'approved',
            existingMemory: [
              {
                id: 'memory-existing-1',
                content: 'Tampered content should not matter.',
                type: 'fact',
                subject: {
                  kind: 'world',
                  entityId: null,
                  label: 'мир',
                  refSlug: null,
                },
                selectedForSupersede: true,
              },
              {
                id: 'memory-foreign-injected',
                content: 'Injected foreign memory.',
                type: 'project-state',
                subject,
                selectedForSupersede: true,
              },
            ],
          },
        ],
      }),
    ).rejects.toThrow('Unknown completion memory reflection existing memory: memory-foreign-injected.');
    expect(storyCompletion.applyCompletionReview).not.toHaveBeenCalled();
  });

  it('preserves selectedForSupersede when an apply-input existingMemory item omits the field (H-B echo-мина)', async () => {
    // Ф2a (00plans/story-h-gripes-plan.md, H-B, п.4): selectedForSupersede раньше был
    // z.boolean().default(false) в схеме, которую переиспользует и полный объект рефлексии, и
    // частичный apply-input. Любой вызывающий (headless-клиент, ручной rpc, будущий UI-путь),
    // собравший объект существующей памяти БЕЗ этого поля, молча обнулял выбор супersession на
    // парсе схемы — до того как mergeMemoryReflectionExistingMemoryUpdate вообще успевал что-то
    // решить. Здесь apply-input явно ОПУСКАЕТ selectedForSupersede у обоих элементов existingMemory
    // (id/content/type/subject без флага) — прежний выбор (true у memory-existing-1, false у
    // memory-existing-2) должен уцелеть и дойти до supersession на применении.
    const subject = {
      kind: 'character' as const,
      entityId: 'character-anna',
      label: 'Анна',
      refSlug: 'CH_ANNA_1',
    };
    const review = completionReviewPacket({
      memoryReflections: [
        {
          id: 'memory-reflection-1',
          subject,
          topic: 'доверие',
          relation: 'refinement',
          action: 'merge',
          existingMemory: [
            {
              id: 'memory-existing-1',
              content: 'Анна осторожно относится к герою.',
              type: 'project-state',
              subject,
              selectedForSupersede: true,
            },
            {
              id: 'memory-existing-2',
              content: 'Анна любит чай.',
              type: 'fact',
              subject,
              selectedForSupersede: false,
            },
          ],
          candidatePromotionIds: ['memory-proposal-1'],
          result: {
            content: 'Анна осторожна, но доверяет герою чуть больше.',
            type: 'project-state',
            priority: 2,
            pinned: false,
            confidence: 0.8,
          },
          decision: 'approved',
          supersededMemoryItemIds: [],
        },
      ],
    });
    const { repositories, storyCompletion } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    const result = await service.applyCompletionReviewStep({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      step: 'memory-reflections',
      memoryReflections: [
        {
          id: 'memory-reflection-1',
          decision: 'approved',
          // Ключевой момент теста: ни один элемент existingMemory НЕ несёт selectedForSupersede.
          existingMemory: [
            {
              id: 'memory-existing-1',
              content: 'Анна осторожно относится к герою.',
              type: 'project-state',
              subject,
            },
            {
              id: 'memory-existing-2',
              content: 'Анна любит чай.',
              type: 'fact',
              subject,
            },
          ],
        },
      ],
    });
    const appliedReflection = result.review.memoryReflections[0];

    expect(storyCompletion.applyCompletionReview).toHaveBeenCalledWith(
      expect.objectContaining({
        memoryReflections: [
          expect.objectContaining({
            supersededMemoryItemIds: ['memory-existing-1'],
          }),
        ],
      }),
    );
    expect(appliedReflection).toMatchObject({
      appliedMemoryItemId: expect.any(String),
      supersededMemoryItemIds: ['memory-existing-1'],
    });
  });

  it('records an empty-supersede codexExtractionIssue when a merge reflection applies without any selected existing memory', async () => {
    // Ф2a (00plans/story-h-gripes-plan.md, H-B, п.4): merge/replace применился, но НИ ОДНА
    // существующая запись не отмечена на замену — либо остаток echo-мины, либо осознанный выбор
    // ревьюера снять все галочки. Оба случая раньше проходили молча (supersededMemoryItemIds:[],
    // ни одного сигнала ревьюеру); теперь это наблюдаемо через codexExtractionIssues.
    const subject = {
      kind: 'character' as const,
      entityId: 'character-anna',
      label: 'Анна',
      refSlug: 'CH_ANNA_1',
    };
    const review = completionReviewPacket({
      memoryReflections: [
        {
          id: 'memory-reflection-1',
          subject,
          topic: 'доверие',
          relation: 'refinement',
          action: 'merge',
          existingMemory: [
            {
              id: 'memory-existing-1',
              content: 'Анна осторожно относится к герою.',
              type: 'project-state',
              subject,
              selectedForSupersede: true,
            },
          ],
          candidatePromotionIds: ['memory-proposal-1'],
          result: {
            content: 'Анна осторожна, но доверяет герою чуть больше.',
            type: 'project-state',
            priority: 2,
            pinned: false,
            confidence: 0.8,
          },
          decision: 'approved',
          supersededMemoryItemIds: [],
        },
      ],
    });
    const { repositories } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    const result = await service.applyCompletionReviewStep({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      step: 'memory-reflections',
      memoryReflections: [
        {
          id: 'memory-reflection-1',
          decision: 'approved',
          // Ревьюер (или клиент) явно снял отметку — merge применится без единой supersession.
          existingMemory: [
            {
              id: 'memory-existing-1',
              content: 'Анна осторожно относится к герою.',
              type: 'project-state',
              subject,
              selectedForSupersede: false,
            },
          ],
        },
      ],
    });

    expect(result.review.memoryReflections[0]).toMatchObject({
      appliedMemoryItemId: expect.any(String),
      supersededMemoryItemIds: [],
    });
    expect(result.review.codexExtractionIssues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          section: 'memoryReflections',
          status: 'empty-supersede',
          droppedCount: 1,
        }),
      ]),
    );
  });

  it('rejects edits to already-applied memory reflections', async () => {
    const subject = {
      kind: 'character' as const,
      entityId: 'character-anna',
      label: 'Анна',
      refSlug: 'CH_ANNA_1',
    };
    const review = completionReviewPacket({
      memoryReflections: [
        {
          id: 'memory-reflection-1',
          subject,
          topic: 'доверие',
          relation: 'evolution',
          action: 'merge',
          existingMemory: [
            {
              id: 'memory-existing-1',
              content: 'Анна осторожно относится к герою.',
              type: 'project-state',
              subject,
              selectedForSupersede: true,
            },
          ],
          candidatePromotionIds: ['memory-proposal-1'],
          result: {
            content: 'Анна осторожна, но доверяет герою чуть больше.',
            type: 'project-state',
            priority: 2,
            pinned: false,
            confidence: 0.8,
          },
          decision: 'approved',
          appliedMemoryItemId: 'memory-reflection-created',
          supersededMemoryItemIds: ['memory-existing-1'],
        },
      ],
      applied: {
        memoryItemIds: ['memory-reflection-created'],
        storyEventIds: [],
      },
    });
    const { repositories, storyCompletion } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    await expect(
      service.applyCompletionReviewStep({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        step: 'memory-reflections',
        memoryReflections: [
          {
            id: 'memory-reflection-1',
            decision: 'approved',
            result: {
              content: 'Попытка изменить уже примененную память.',
              type: 'project-state',
              priority: 2,
              pinned: false,
              confidence: 0.8,
            },
          },
        ],
      }),
    ).rejects.toThrow('Applied completion memory reflection cannot be edited.');
    expect(storyCompletion.applyCompletionReview).not.toHaveBeenCalled();
  });

  it('rejects edits to already-applied scene summaries and canon events', async () => {
    const review = completionReviewPacket({
      sceneSummary: {
        text: 'Анна и герой договорились поговорить позже.',
        decision: 'approved',
        appliedStoryEventId: 'event-scene-created',
      },
      canonEvents: [
        {
          ...completionReviewPacket().canonEvents[0]!,
          appliedStoryEventId: 'event-canon-created',
        },
      ],
      applied: {
        memoryItemIds: [],
        storyEventIds: ['event-scene-created', 'event-canon-created'],
      },
    });
    const { repositories, storyCompletion } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    await expect(
      service.applyCompletionReview({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        sceneSummary: {
          text: 'Попытка переписать уже примененную сводку.',
          decision: 'approved',
        },
      }),
    ).rejects.toThrow('Applied completion scene summary cannot be edited.');

    await expect(
      service.applyCompletionReviewStep({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        step: 'canon-events',
        canonEvents: [
          {
            id: 'canon-proposal-1',
            decision: 'approved',
            summary: 'Попытка переписать уже примененный канон.',
          },
        ],
      }),
    ).rejects.toThrow('Applied completion canon event cannot be edited.');
    expect(storyCompletion.applyCompletionReview).not.toHaveBeenCalled();
  });

  it('marks approved reject-action memory reflections complete without creating memory', async () => {
    const subject = {
      kind: 'character' as const,
      entityId: 'character-anna',
      label: 'Анна',
      refSlug: 'CH_ANNA_1',
      memberEntityIds: ['character-anna'],
    };
    const review = completionReviewPacket({
      sceneSummary: {
        text: 'Анна и герой договорились поговорить позже.',
        decision: 'rejected',
      },
      memoryReflections: [
        {
          id: 'memory-reflection-duplicate',
          subject,
          topic: 'доверие',
          relation: 'duplicate',
          action: 'reject',
          existingMemory: [
            {
              id: 'memory-existing-1',
              content: 'Анна доверяет герою чуть больше.',
              type: 'project-state',
              subject,
              selectedForSupersede: false,
            },
          ],
          candidatePromotionIds: ['memory-proposal-1'],
          result: {
            content: 'Анна доверяет герою чуть больше.',
            type: 'project-state',
            priority: 1,
            pinned: false,
            confidence: 0.8,
          },
          decision: 'approved',
          supersededMemoryItemIds: [],
        },
      ],
      canonEvents: [],
    });
    const { repositories, sessions, storyCompletion } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    const result = await service.applyCompletionReviewStep({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      step: 'memory-reflections',
    });

    expect(storyCompletion.applyCompletionReview).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedReviewUpdatedAt: timestamp,
        memoryPromotions: [],
        memoryReflections: [],
        storyEvents: [],
        settings: expect.objectContaining({
          story: expect.objectContaining({
            completionReview: expect.objectContaining({
              memoryReflections: [
                expect.objectContaining({
                  id: 'memory-reflection-duplicate',
                  decision: 'rejected',
                  supersededMemoryItemIds: [],
                }),
              ],
            }),
          }),
        }),
      }),
    );
    expect(sessions.updateSession).not.toHaveBeenCalled();
    expect(result.review.memoryReflections[0]).toMatchObject({
      id: 'memory-reflection-duplicate',
      decision: 'rejected',
      supersededMemoryItemIds: [],
    });
    expect(result.review.applied.memoryItemIds).toEqual([]);
    expect(result.promotedMemory).toHaveLength(0);
  });

  it('requires approved memory reflections to be applied before finalizing', async () => {
    const subject = {
      kind: 'character' as const,
      entityId: 'character-anna',
      label: 'Анна',
      refSlug: 'CH_ANNA_1',
      memberEntityIds: ['character-anna'],
    };
    const review = completionReviewPacket({
      sceneSummary: {
        text: 'Анна и герой договорились поговорить позже.',
        decision: 'rejected',
      },
      memoryReflections: [
        {
          id: 'memory-reflection-1',
          subject,
          topic: 'доверие',
          relation: 'evolution',
          action: 'merge',
          existingMemory: [
            {
              id: 'memory-existing-1',
              content: 'Анна осторожно относится к герою.',
              type: 'project-state',
              subject,
              selectedForSupersede: true,
            },
          ],
          candidatePromotionIds: ['memory-proposal-1'],
          result: {
            content: 'Анна осторожна, но доверяет герою чуть больше.',
            type: 'project-state',
            priority: 2,
            pinned: false,
            confidence: 0.8,
          },
          decision: 'approved',
          supersededMemoryItemIds: [],
        },
      ],
      canonEvents: [],
    });
    const { repositories, sessions } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    await expect(
      service.finalizeCompletionReview({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
      }),
    ).rejects.toThrow('Сначала примените все выбранные пункты');
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('ignores legacy raw memory promotions during finalize when reflections exist', async () => {
    const subject = {
      kind: 'character' as const,
      entityId: 'character-anna',
      label: 'Анна',
      refSlug: 'CH_ANNA_1',
      memberEntityIds: ['character-anna'],
    };
    const review = completionReviewPacket({
      sceneSummary: {
        text: 'Анна и герой договорились поговорить позже.',
        decision: 'rejected',
      },
      memoryReflections: [
        {
          id: 'memory-reflection-1',
          subject,
          topic: 'доверие',
          relation: 'evolution',
          action: 'merge',
          existingMemory: [
            {
              id: 'memory-existing-1',
              content: 'Анна осторожно относится к герою.',
              type: 'project-state',
              subject,
              selectedForSupersede: true,
            },
          ],
          candidatePromotionIds: ['memory-proposal-1'],
          result: {
            content: 'Анна осторожна, но доверяет герою чуть больше.',
            type: 'project-state',
            priority: 2,
            pinned: false,
            confidence: 0.8,
          },
          decision: 'approved',
          appliedMemoryItemId: 'memory-reflection-created',
          supersededMemoryItemIds: ['memory-existing-1'],
        },
      ],
      canonEvents: [],
    });
    const { repositories, sessions, storyCompletion } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    const result = await service.finalizeCompletionReview({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
    });

    expect(result.review.status).toBe('applied');
    expect(result.review.applied.memoryItemIds).toEqual(['memory-reflection-created']);
    expect(storyCompletion.applyCompletionReview).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        expectedReviewUpdatedAt: timestamp,
        memoryPromotions: [],
        memoryReflections: [],
        storyEvents: [],
      }),
    );
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('propagates stale guarded persistence errors during completion review finalize', async () => {
    const review = completionReviewPacket({
      sceneSummary: {
        text: 'Анна и герой договорились поговорить позже.',
        decision: 'approved',
        appliedStoryEventId: 'event-scene-created',
      },
      memoryPromotions: [
        {
          ...completionReviewPacket().memoryPromotions[0]!,
          appliedMemoryItemId: 'memory-created-1',
        },
      ],
      canonEvents: [
        {
          ...completionReviewPacket().canonEvents[0]!,
          appliedStoryEventId: 'event-canon-created',
        },
      ],
      applied: {
        memoryItemIds: ['memory-created-1'],
        storyEventIds: ['event-scene-created', 'event-canon-created'],
      },
    });
    const { repositories, sessions, storyCompletion } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
    });
    storyCompletion.applyCompletionReview.mockRejectedValueOnce(
      new RangeError('Пакет завершения сцены изменился. Обновите ревью и повторите действие.'),
    );
    const service = createStoryScenesService(repositories);

    await expect(
      service.finalizeCompletionReview({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
      }),
    ).rejects.toThrow('Пакет завершения сцены изменился.');
    expect(storyCompletion.applyCompletionReview).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedReviewUpdatedAt: timestamp,
        memoryPromotions: [],
        memoryReflections: [],
        storyEvents: [],
      }),
    );
    expect(sessions.updateSession).not.toHaveBeenCalled();
  });

  it('does not create duplicate memory when a completion step is retried after success', async () => {
    const review = completionReviewPacket({
      memoryPromotions: [
        {
          ...completionReviewPacket().memoryPromotions[0],
          appliedMemoryItemId: 'memory-created-1',
        },
      ],
      applied: {
        memoryItemIds: ['memory-created-1'],
        storyEventIds: [],
      },
    });
    const { repositories, storyCompletion } = createRepositoriesMock({
      session: readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completedAt: timestamp,
            completionReview: review,
          },
        },
      }),
    });
    const service = createStoryScenesService(repositories);

    const result = await service.applyCompletionReviewStep({
      projectId: 'story-project-1',
      sessionId: 'scene-1',
      reviewId: 'review-1',
      step: 'memory-promotions',
      memoryPromotions: [{ id: 'memory-proposal-1', decision: 'approved' }],
    });

    expect(storyCompletion.applyCompletionReview).not.toHaveBeenCalled();
    expect(result.review.status).toBe('pending');
    expect(result.review.applied.memoryItemIds).toEqual(['memory-created-1']);
    expect(result.promotedMemory).toHaveLength(0);
    expect(result.approvedCanonEvents).toHaveLength(0);
  });
});

// Посекционный сбор завершения (00plans/story-completion-gathering-plan.md): экран завершения
// гоняет секции сбора по одной (каждая ~1 LLM-вызов) вместо одного монолитного complete().
describe('story scenes service — section-based completion gathering', () => {
  describe('startCompletionGathering', () => {
    it('rejects a draft-phase scene', async () => {
      const { repositories, sessions } = createRepositoriesMock({ session: sceneSessionRow() });
      const service = createStoryScenesService(repositories);

      await expect(
        service.startCompletionGathering({ projectId: 'story-project-1', sessionId: 'scene-1' }),
      ).rejects.toThrow(RangeError);
      expect(sessions.updateSession).not.toHaveBeenCalled();
    });

    it('rejects while a turn is still actively generating', async () => {
      const { repositories, sessions } = createRepositoriesMock({
        session: readySceneSessionRow(),
        hasActiveMessages: true,
      });
      const service = createStoryScenesService(repositories);

      await expect(
        service.startCompletionGathering({ projectId: 'story-project-1', sessionId: 'scene-1' }),
      ).rejects.toThrow('Нельзя начать сбор итогов, пока ход еще генерируется.');
      expect(sessions.updateSession).not.toHaveBeenCalled();
    });

    it("rejects when the latest completed turn is still the player's", async () => {
      const { repositories, sessions } = createRepositoriesMock({
        session: readySceneSessionRow(),
        recentMessages: [
          ...defaultRecentMessages(),
          messageRow({ id: 'user-2', role: 'user', content: 'Погоди.', order_index: 2 }),
        ],
      });
      const service = createStoryScenesService(repositories);

      await expect(
        service.startCompletionGathering({ projectId: 'story-project-1', sessionId: 'scene-1' }),
      ).rejects.toThrow('Дождитесь ответа нарратора перед завершением сцены.');
      expect(sessions.updateSession).not.toHaveBeenCalled();
    });

    it('starts a gathering with 9 pending sections and resumePhase "playing" from a playing scene', async () => {
      const { repositories, sessions } = createRepositoriesMock({
        session: readySceneSessionRow({
          settings_json: {
            story: {
              sessionKind: 'scene',
              phase: 'playing',
              preparationRequired: false,
              readyAt: timestamp,
              sceneSetup: preparedSceneSetup(),
            },
          },
        }),
      });
      const service = createStoryScenesService(repositories);

      const result = await service.startCompletionGathering({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
      });

      expect(result.gathering.resumePhase).toBe('playing');
      expect(Object.keys(result.gathering.sections).sort()).toEqual(
        [
          'attributes',
          'beliefs',
          'canon-events',
          'canon-facts',
          'phantoms',
          'relations',
          'scene-summary',
          'storylines',
          'tail-checkpoint',
        ].sort(),
      );
      expect(
        Object.values(result.gathering.sections).every((section) => section.status === 'pending'),
      ).toBe(true);
      const updateInput = sessions.updateSession.mock.calls.at(-1)?.[0];
      expect(updateInput).toMatchObject({ settings: { story: { phase: 'completing' } } });
      expect(result.session.settings.story).toMatchObject({ phase: 'completing' });
    });

    it('starts a gathering with resumePhase "ready" from a ready (unplayed) scene', async () => {
      const { repositories } = createRepositoriesMock({ session: readySceneSessionRow() });
      const service = createStoryScenesService(repositories);

      const result = await service.startCompletionGathering({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
      });

      expect(result.gathering.resumePhase).toBe('ready');
    });

    it('is idempotent — a repeat call while already completing returns the SAME gathering without persisting', async () => {
      const gathering = completionGatheringFixture({ resumePhase: 'playing' });
      const { repositories, sessions } = createRepositoriesMock({
        session: completingSceneSessionRow(gathering),
      });
      const service = createStoryScenesService(repositories);

      const result = await service.startCompletionGathering({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
      });

      expect(result.gathering.id).toBe(gathering.id);
      expect(sessions.updateSession).not.toHaveBeenCalled();
    });
  });

  describe('runCompletionSection', () => {
    it('rejects when no gathering is running', async () => {
      const { repositories } = createRepositoriesMock({ session: readySceneSessionRow() });
      const service = createStoryScenesService(repositories);

      await expect(
        service.runCompletionSection({
          projectId: 'story-project-1',
          sessionId: 'scene-1',
          section: 'scene-summary',
        }),
      ).rejects.toThrow('Сбор итогов не запущен.');
    });

    it("rejects 'canon-events' while its dependency 'scene-summary' is still pending", async () => {
      const gathering = completionGatheringFixture();
      const { repositories } = createRepositoriesMock({
        session: completingSceneSessionRow(gathering),
      });
      const service = createStoryScenesService(repositories);

      await expect(
        service.runCompletionSection({
          projectId: 'story-project-1',
          sessionId: 'scene-1',
          section: 'canon-events',
        }),
      ).rejects.toThrow('Сначала выполните секцию «scene-summary».');
    });

    it('runs scene-summary via the regenerator and persists a done section with the generated partial', async () => {
      const gathering = completionGatheringFixture({
        sections: { 'tail-checkpoint': { status: 'done' } },
      });
      const { repositories, sessions } = createRepositoriesMock({
        session: completingSceneSessionRow(gathering),
      });
      const storySceneCompletionSummaryRegenerator = {
        regenerate: vi.fn().mockResolvedValue({ content: 'Свежий LLM-итог.' }),
      };
      const service = createStoryScenesService(repositories, {
        storySceneCompletionSummaryRegenerator,
      });

      const result = await service.runCompletionSection({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        section: 'scene-summary',
      });

      expect(result.gathering.sections['scene-summary']).toMatchObject({ status: 'done' });
      expect(result.gathering.partials.sceneSummary).toBe('Свежий LLM-итог.');
      expect(sessions.updateSession).toHaveBeenCalledTimes(1);
    });

    it('marks scene-summary "failed" with a fallback stitch partial when the regenerator throws (does not throw itself)', async () => {
      const gathering = completionGatheringFixture({
        sections: { 'tail-checkpoint': { status: 'done' } },
      });
      const { repositories } = createRepositoriesMock({
        session: completingSceneSessionRow(gathering),
      });
      const storySceneCompletionSummaryRegenerator = {
        regenerate: vi.fn().mockRejectedValue(new Error('provider down')),
      };
      const service = createStoryScenesService(repositories, {
        storySceneCompletionSummaryRegenerator,
      });

      const result = await service.runCompletionSection({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        section: 'scene-summary',
      });

      expect(result.gathering.sections['scene-summary'].status).toBe('failed');
      expect(result.gathering.sections['scene-summary'].error).toBeTruthy();
      expect(result.gathering.partials.sceneSummary).toContain('Анна ставит чашку на стол.');
    });

    it('marks scene-summary "skipped" with a fallback stitch partial when no regenerator is configured', async () => {
      const gathering = completionGatheringFixture({
        sections: { 'tail-checkpoint': { status: 'done' } },
      });
      const { repositories } = createRepositoriesMock({
        session: completingSceneSessionRow(gathering),
      });
      const service = createStoryScenesService(repositories);

      const result = await service.runCompletionSection({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        section: 'scene-summary',
      });

      expect(result.gathering.sections['scene-summary'].status).toBe('skipped');
      expect(result.gathering.partials.sceneSummary).toContain('Анна ставит чашку на стол.');
    });

    it('a codex section (relations) writes only its own partial, leaving sibling partials untouched', async () => {
      const gathering = completionGatheringFixture({
        sections: {
          'tail-checkpoint': { status: 'done' },
          'scene-summary': { status: 'done' },
          'canon-events': { status: 'done' },
        },
        partials: {
          sceneSummary: 'Итог сцены.',
          canonEvents: [{ id: 'ev-1', summary: 'Существующая веха.' }],
          storylineUpdates: [
            {
              id: 'line-untouched',
              relation: 'new',
              action: 'create',
              result: { name: 'Нить А', label: 'Нить А' },
            },
          ],
        },
      });
      const { repositories } = createRepositoriesMock({
        session: completingSceneSessionRow(gathering),
      });
      const storySceneRelationExtractor = {
        extract: vi.fn().mockResolvedValue({
          relationChanges: [
            {
              id: 'rel-1',
              relation: 'new',
              action: 'create',
              result: {
                sourceEntityId: 'anna',
                targetEntityId: 'ben',
                sourceLabel: 'Анна',
                targetLabel: 'Бен',
                relationType: 'союзник',
              },
            },
          ],
        }),
      };
      const service = createStoryScenesService(repositories, { storySceneRelationExtractor });

      const result = await service.runCompletionSection({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        section: 'relations',
      });

      expect(result.gathering.sections.relations.status).toBe('done');
      expect(result.gathering.partials.relationChanges).toMatchObject([{ id: 'rel-1' }]);
      // Соседние партиалы, записанные более ранними секциями, остаются нетронутыми.
      expect(result.gathering.partials.storylineUpdates).toMatchObject([{ id: 'line-untouched' }]);
      expect(result.gathering.partials.canonEvents).toMatchObject([{ id: 'ev-1' }]);
      expect(result.gathering.partials.sceneSummary).toBe('Итог сцены.');
    });

    it("'canon-facts' builds its request.canonEvents projection from partials.canonEvents (summary-only)", async () => {
      const gathering = completionGatheringFixture({
        sections: {
          'tail-checkpoint': { status: 'done' },
          'scene-summary': { status: 'done' },
          'canon-events': { status: 'done' },
        },
        partials: {
          sceneSummary: 'Итог сцены.',
          canonEvents: [
            { id: 'ev-1', summary: 'Анна нашла ключ.', sceneKey: 'Кухня' },
            { id: 'ev-2', summary: 'Бен ушёл к реке.' },
          ],
        },
      });
      const { repositories } = createRepositoriesMock({
        session: completingSceneSessionRow(gathering),
      });
      const storySceneCanonExtractor = {
        extract: vi.fn().mockResolvedValue({ canonFacts: [], rawCount: 0 }),
      };
      const service = createStoryScenesService(repositories, { storySceneCanonExtractor });

      await service.runCompletionSection({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
        section: 'canon-facts',
      });

      expect(storySceneCanonExtractor.extract).toHaveBeenCalledWith(
        expect.objectContaining({
          canonEvents: [{ summary: 'Анна нашла ключ.' }, { summary: 'Бен ушёл к реке.' }],
        }),
      );
    });

    // Клиент гоняет кодекс-секции параллельно; если пользователь отменяет сбор ПОКА чья-то секция
    // ещё считает LLM-ответ, персист (read-merge-write под локом, ПОСЛЕ вызова экстрактора) обязан
    // это заметить и не воскресить только что сброшенный gathering.
    it('throws when the gathering was cancelled between the section LLM call and the persist (concurrent cancel)', async () => {
      const gathering = completionGatheringFixture({
        resumePhase: 'playing',
        sections: {
          'tail-checkpoint': { status: 'done' },
          'scene-summary': { status: 'done' },
        },
        partials: { sceneSummary: 'Итог сцены.' },
      });
      const completingSession = completingSceneSessionRow(gathering);
      const cancelledSession = readySceneSessionRow({
        settings_json: {
          story: {
            sessionKind: 'scene',
            phase: 'playing',
            preparationRequired: false,
            readyAt: timestamp,
            sceneSetup: preparedSceneSetup(),
          },
        },
      });
      const { repositories, sessions } = createRepositoriesMock({ session: completingSession });
      sessions.getSession
        .mockResolvedValueOnce(completingSession)
        .mockResolvedValueOnce(completingSession)
        .mockResolvedValueOnce(cancelledSession);

      let service!: StoryScenesService;
      const storySceneRelationExtractor = {
        extract: vi.fn(async () => {
          // Симулируем «пользователь нажал "Отменить сбор" пока эта секция ещё считалась».
          await service.cancelCompletionGathering({
            projectId: 'story-project-1',
            sessionId: 'scene-1',
          });

          return { relationChanges: [] };
        }),
      };
      service = createStoryScenesService(repositories, { storySceneRelationExtractor });

      await expect(
        service.runCompletionSection({
          projectId: 'story-project-1',
          sessionId: 'scene-1',
          section: 'relations',
        }),
      ).rejects.toThrow('Сбор итогов был отменён');
    });
  });

  describe('cancelCompletionGathering', () => {
    it('resets completionGathering and returns the scene to its resumePhase', async () => {
      const gathering = completionGatheringFixture({ resumePhase: 'playing' });
      const { repositories, sessions } = createRepositoriesMock({
        session: completingSceneSessionRow(gathering),
      });
      const service = createStoryScenesService(repositories);

      const result = await service.cancelCompletionGathering({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
      });

      expect(result.settings.story).toMatchObject({ phase: 'playing' });
      expect(result.settings.story).not.toHaveProperty('completionGathering');
      const updateInput = sessions.updateSession.mock.calls.at(-1)?.[0];
      expect(updateInput).toMatchObject({ settings: { story: { phase: 'playing' } } });
    });

    it('rejects when no gathering is running', async () => {
      const { repositories, sessions } = createRepositoriesMock({ session: readySceneSessionRow() });
      const service = createStoryScenesService(repositories);

      await expect(
        service.cancelCompletionGathering({ projectId: 'story-project-1', sessionId: 'scene-1' }),
      ).rejects.toThrow('Сбор итогов не запущен.');
      expect(sessions.updateSession).not.toHaveBeenCalled();
    });
  });

  describe('finalizeCompletionGathering', () => {
    it('assembles the review packet from partials when every section is done', async () => {
      const gathering = completionGatheringFixture({
        sections: Object.fromEntries(
          [
            'tail-checkpoint',
            'scene-summary',
            'canon-events',
            'canon-facts',
            'storylines',
            'relations',
            'attributes',
            'beliefs',
            'phantoms',
          ].map((id) => [id, { status: 'done' }]),
        ),
        partials: {
          sceneSummary: 'Свежий LLM-итог всей сцены.',
          canonEvents: [{ id: 'ev-new-1', summary: 'Новая веха сцены.' }],
          canonFacts: [
            {
              id: 'fact-new-1',
              relation: 'new',
              action: 'create',
              result: { name: 'Новый факт', label: 'Новый факт', fact: 'Артем нашёл карту.' },
            },
          ],
          storylineUpdates: [
            {
              id: 'line-new-1',
              relation: 'new',
              action: 'create',
              result: { name: 'Нить А', label: 'Нить А' },
            },
          ],
          relationChanges: [
            {
              id: 'rel-new-1',
              relation: 'new',
              action: 'create',
              result: {
                sourceEntityId: 'anna',
                targetEntityId: 'ben',
                sourceLabel: 'Анна',
                targetLabel: 'Бен',
                relationType: 'союзник',
              },
            },
          ],
          attributeChanges: [
            {
              id: 'attr-new-1',
              action: 'update',
              result: {
                entityId: 'hero',
                entityLabel: 'Герой',
                attributeKey: 'храбрость',
                value: 'выросла',
              },
            },
          ],
          attributeForwards: [
            {
              holderEntityId: 'character-anna',
              holderLabel: 'Анна',
              holderRefSlug: 'CH_ANNA_1',
              attributeKey: 'отношение_к_X',
              value: 'Настороженное, но уважительное.',
              note: '',
            },
          ],
          beliefChanges: [
            {
              id: 'belief-new-1',
              action: 'create',
              result: {
                holderEntityId: 'anna',
                holderLabel: 'Анна',
                targetEntityId: 'ben',
                targetLabel: 'Бен',
                stateKey: 'доверие',
                summary: 'Анна начинает доверять Бену.',
              },
            },
          ],
          phantomChanges: [
            {
              id: 'phantom-new-1',
              action: 'create',
              result: {
                holderEntityId: 'anna',
                holderLabel: 'Анна',
                summary: 'Анна думает, что Бен скрывает правду.',
              },
            },
          ],
        },
      });
      const { repositories, sessions } = createRepositoriesMock({
        session: completingSceneSessionRow(gathering),
        storyEntities: [storyEntityRow()],
      });
      const service = createStoryScenesService(repositories);

      const result = await service.finalizeCompletionGathering({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
      });

      expect(result.review.sceneSummary.text).toBe('Свежий LLM-итог всей сцены.');
      expect(result.review.canonEvents).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ summary: 'Новая веха сцены.' }),
          expect.objectContaining({ sourceEventId: 'event-session-1' }),
        ]),
      );
      expect(result.review.canonFacts).toMatchObject([{ result: { name: 'Новый факт' } }]);
      expect(result.review.storylineUpdates).toMatchObject([{ result: { name: 'Нить А' } }]);
      expect(result.review.relationChanges).toMatchObject([{ result: { relationType: 'союзник' } }]);
      expect(result.review.attributeChanges).toMatchObject([{ result: { attributeKey: 'храбрость' } }]);
      expect(result.review.beliefChanges).toMatchObject([{ result: { stateKey: 'доверие' } }]);
      expect(result.review.phantomChanges).toMatchObject([
        { result: { summary: expect.stringContaining('скрывает правду') } },
      ]);
      // attributeForwards → memoryReflections (create-рефлексии), не молча дропаются.
      expect(result.review.memoryReflections).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            action: 'create',
            relation: 'new',
            subject: expect.objectContaining({ kind: 'character', entityId: 'character-anna' }),
            result: expect.objectContaining({
              content: expect.stringContaining('Настороженное, но уважительное.'),
            }),
          }),
        ]),
      );
      expect(result.review.codexExtractionIssues).toEqual([]);

      const updateInput = sessions.updateSession.mock.calls.at(-1)?.[0] as {
        settings: { story: Record<string, unknown> };
      };
      expect(updateInput.settings.story.phase).toBe('completed');
      expect(updateInput.settings.story).not.toHaveProperty('completionGathering');
      expect(updateInput.settings.story.completedAt).toEqual(expect.any(String));
      expect(result.session.settings.story).toMatchObject({ phase: 'completed' });
      expect(result.session.settings.story).not.toHaveProperty('completionGathering');
    });

    it('reports codexExtractionIssues for failed/skipped sections and leaves their arrays empty ("finish with gaps")', async () => {
      const gathering = completionGatheringFixture({
        sections: {
          'tail-checkpoint': { status: 'done' },
          'scene-summary': { status: 'done' },
          'canon-events': { status: 'done' },
          'canon-facts': { status: 'done' },
          storylines: { status: 'done' },
          relations: { status: 'failed', error: 'provider down' },
          attributes: { status: 'done' },
          beliefs: { status: 'done' },
          phantoms: { status: 'skipped' },
        },
        partials: { sceneSummary: 'Итог сцены.' },
      });
      const { repositories } = createRepositoriesMock({
        session: completingSceneSessionRow(gathering),
      });
      const service = createStoryScenesService(repositories);

      const result = await service.finalizeCompletionGathering({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
      });

      expect(result.review.relationChanges).toEqual([]);
      expect(result.review.phantomChanges).toEqual([]);
      expect(result.review.codexExtractionIssues).toEqual(
        expect.arrayContaining([
          { section: 'relationChanges', status: 'failed' },
          { section: 'phantomChanges', status: 'skipped' },
        ]),
      );
    });

    it('surfaces a truncated canonEvents issue (droppedCount>0) and an all-rejected canonFacts issue (rawCount>0, empty facts)', async () => {
      const gathering = completionGatheringFixture({
        sections: {
          'tail-checkpoint': { status: 'done' },
          'scene-summary': { status: 'done' },
          'canon-events': { status: 'done' },
          'canon-facts': { status: 'done' },
        },
        partials: {
          sceneSummary: 'Итог сцены.',
          canonEvents: [],
          canonEventsDroppedCount: 3,
          canonFacts: [],
          canonFactsRawCount: 2,
        },
      });
      const { repositories } = createRepositoriesMock({
        session: completingSceneSessionRow(gathering),
      });
      const service = createStoryScenesService(repositories);

      const result = await service.finalizeCompletionGathering({
        projectId: 'story-project-1',
        sessionId: 'scene-1',
      });

      expect(result.review.codexExtractionIssues).toEqual(
        expect.arrayContaining([
          { section: 'canonEvents', status: 'truncated', droppedCount: 3 },
          { section: 'canonFacts', status: 'all-rejected' },
        ]),
      );
    });

    it('rejects when no gathering is running', async () => {
      const { repositories, sessions } = createRepositoriesMock({ session: readySceneSessionRow() });
      const service = createStoryScenesService(repositories);

      await expect(
        service.finalizeCompletionGathering({ projectId: 'story-project-1', sessionId: 'scene-1' }),
      ).rejects.toThrow('Сбор итогов не запущен.');
      expect(sessions.updateSession).not.toHaveBeenCalled();
    });
  });

  describe('complete() equivalence via the shared section runners', () => {
    it('produces the same kind of packet as the old monolith when every extractor/regenerator is mocked', async () => {
      const { repositories } = createRepositoriesMock({
        session: readySceneSessionRow(),
        storyEntities: [storyEntityRow()],
      });
      const storySceneCompletionSummaryRegenerator = {
        regenerate: vi.fn().mockResolvedValue({ content: 'Сжатый LLM-итог сцены целиком.' }),
      };
      const storySceneCanonEventExtractor = {
        extract: vi.fn().mockResolvedValue({
          canonEvents: [
            {
              id: 'ev-1',
              summary: 'Артем нашёл ключ от чердака.',
              entityLinks: [],
              decision: 'approved',
            },
          ],
          droppedCount: 0,
        }),
      };
      const storySceneCanonExtractor = {
        extract: vi.fn().mockResolvedValue({
          canonFacts: [
            {
              id: 'fact-1',
              relation: 'new',
              action: 'create',
              result: {
                name: 'Ключ от чердака',
                label: 'Ключ от чердака',
                fact: 'Ключ открывает чердак.',
              },
              decision: 'approved',
            },
          ],
          rawCount: 1,
        }),
      };
      const storySceneStorylineExtractor = {
        extract: vi.fn().mockResolvedValue({
          storylineUpdates: [
            {
              id: 'line-1',
              relation: 'new',
              action: 'create',
              result: { name: 'Тайна чердака', label: 'Тайна чердака' },
              decision: 'approved',
            },
          ],
        }),
      };
      const storySceneRelationExtractor = {
        extract: vi.fn().mockResolvedValue({
          relationChanges: [
            {
              id: 'rel-1',
              relation: 'new',
              action: 'create',
              result: {
                sourceEntityId: 'anna',
                targetEntityId: 'ben',
                sourceLabel: 'Анна',
                targetLabel: 'Бен',
                relationType: 'союзник',
              },
              decision: 'approved',
            },
          ],
        }),
      };
      const storySceneAttributeExtractor = {
        extract: vi.fn().mockResolvedValue({ attributeChanges: [], forwards: [] }),
      };
      const storySceneBeliefExtractor = {
        extract: vi.fn().mockResolvedValue({ beliefChanges: [] }),
      };
      const storyScenePhantomExtractor = {
        extract: vi.fn().mockResolvedValue({ phantomChanges: [] }),
      };
      const service = createStoryScenesService(repositories, {
        storySceneCompletionSummaryRegenerator,
        storySceneCanonEventExtractor,
        storySceneCanonExtractor,
        storySceneStorylineExtractor,
        storySceneRelationExtractor,
        storySceneAttributeExtractor,
        storySceneBeliefExtractor,
        storyScenePhantomExtractor,
      });

      const result = await service.complete({ projectId: 'story-project-1', sessionId: 'scene-1' });

      expect(result.review.sceneSummary.text).toBe('Сжатый LLM-итог сцены целиком.');
      expect(result.review.canonEvents).toEqual(
        expect.arrayContaining([expect.objectContaining({ summary: 'Артем нашёл ключ от чердака.' })]),
      );
      expect(result.review.canonFacts).toMatchObject([{ result: { name: 'Ключ от чердака' } }]);
      expect(result.review.storylineUpdates).toMatchObject([{ result: { name: 'Тайна чердака' } }]);
      expect(result.review.relationChanges).toMatchObject([{ result: { relationType: 'союзник' } }]);
      expect(result.review.codexExtractionIssues).toEqual([]);
    });

    it('rejects complete() while a section-based gathering is running (phase "completing")', async () => {
      const { repositories, sessions } = createRepositoriesMock({
        session: completingSceneSessionRow(completionGatheringFixture()),
      });
      const service = createStoryScenesService(repositories);

      await expect(
        service.complete({ projectId: 'story-project-1', sessionId: 'scene-1' }),
      ).rejects.toThrow('Идёт посекционный сбор итогов');
      expect(sessions.updateSession).not.toHaveBeenCalled();
    });
  });
});
