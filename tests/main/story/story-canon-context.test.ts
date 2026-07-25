// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProjectRow, SessionRow, StoryEntityRow, StoryRelationRow } from '@main/db/schema';
import type { StoryCodexEventWithLinks } from '@main/db/repositories/story-codex';
import { buildStoryCanonContext } from '@main/story/story-canon-context';

const timestamp = '2026-06-21T10:00:00.000Z';

function storyEntity(overrides: Partial<StoryEntityRow> = {}): StoryEntityRow {
  return {
    attributes_json: {},
    attribute_visibility_json: {},
    created_at: timestamp,
    id: 'entity',
    kind_id: 'character',
    label: 'Entity',
    project_id: 'project-1',
    ref_slug: 'CH_X_1',
    status: 'active',
    summary: '',
    updated_at: timestamp,
    // Легаси-поле БД (снос entity-visibility): фикстура его несёт, т.к. StoryEntityRow ещё требует
    // колонку (миграций нет), но рантайм больше не читает это значение.
    visibility: 'assistant-visible',
    ...overrides,
  };
}

function relation(overrides: Partial<StoryRelationRow> = {}): StoryRelationRow {
  return {
    attributes_json: {},
    created_at: timestamp,
    id: 'rel',
    project_id: 'project-1',
    reach_json: { all: true, holders: [] },
    relation_type: 'союзник',
    source_entity_id: 'anna',
    status: 'active',
    target_entity_id: 'max',
    updated_at: timestamp,
    ...overrides,
  };
}

function storyEvent(overrides: Partial<StoryCodexEventWithLinks> = {}): StoryCodexEventWithLinks {
  return {
    attributes_json: {},
    created_at: timestamp,
    entity_links: [],
    id: 'event',
    project_id: 'project-1',
    reach_json: { all: true, holders: [] },
    scene_key: null,
    session_id: null,
    source_message_id: null,
    status: 'canon',
    story_time: null,
    story_time_ordinal: null,
    summary: 'Что-то произошло.',
    ...overrides,
  };
}

function repositoriesWith(input: {
  readonly entities: readonly StoryEntityRow[];
  readonly relations: readonly StoryRelationRow[];
  readonly events?: readonly StoryCodexEventWithLinks[];
}) {
  return {
    storyCodex: {
      listEntities: vi.fn(async () => input.entities),
      // Билдер зовёт listEvents дважды (project-scope + session-scope); события фикстуры отдаём
      // только project-запросу, чтобы не задваивались.
      listEvents: vi.fn(async (query: { readonly sessionId?: string | null }) =>
        query.sessionId === null ? (input.events ?? []) : [],
      ),
      listRelations: vi.fn(async () => input.relations),
    },
  } as never;
}

describe('buildStoryCanonContext', () => {
  it('keeps relations out of the canon block (Ф2: relations are per-holder, off-canon)', async () => {
    const entities = [
      storyEntity({ id: 'anna', label: 'Анна', ref_slug: 'CH_ANNA_1' }),
      storyEntity({ id: 'max', label: 'Макс', ref_slug: 'CH_MAX_1' }),
    ];
    const relations = [
      relation({ id: 'r-ok', source_entity_id: 'anna', target_entity_id: 'max' }),
    ];

    const context = await buildStoryCanonContext({
      repositories: repositoriesWith({ entities, relations }),
      project: { id: 'project-1' } as ProjectRow,
      session: { id: 'session-1' } as SessionRow,
      entities,
    });

    const content = context.message?.content ?? '';
    // Сущности в каноне есть...
    expect(content).toContain('Анна');
    // ...а связи — нет: канон = плоские мирознаемые факты, связи живут per-holder (Ф2/П5).
    expect(content).not.toContain('Связи:');
    expect(content).not.toContain('союзник');
    expect(content).not.toContain('->');
  });

  it('excludes archived entities — canon status is the only lifecycle axis (Ф3, entity-visibility снесена)', async () => {
    const entities = [
      storyEntity({ id: 'anna', label: 'Анна', ref_slug: 'CH_ANNA_1' }),
      // Сущности больше не несут отдельного уровня приватности — членство в каноне решает
      // только status. Архивная сущность не мирознаема каноном, хотя формально ещё существует.
      storyEntity({ id: 'ghost', label: 'Призрак', ref_slug: 'CH_GHOST_1', status: 'archived' }),
    ];

    const context = await buildStoryCanonContext({
      repositories: repositoriesWith({ entities, relations: [] }),
      project: { id: 'project-1' } as ProjectRow,
      session: { id: 'session-1' } as SessionRow,
      entities,
    });

    const content = context.message?.content ?? '';
    expect(content).toContain('Анна');
    expect(content).not.toContain('Призрак');
    expect(context.entityCount).toBe(1);
  });

  // 0049: событие сцены знают только её свидетели. Агент, отыгрывающий персонажа (подготовка сцены),
  // передаёт себя как viewerEntityId — и чужая веха до его промпта не доезжает вовсе.
  it('hides narrow-reach events from a viewer outside their reach', async () => {
    const entities = [
      storyEntity({ id: 'lika', label: 'Лика', ref_slug: 'CH_LIKA_1' }),
      storyEntity({ id: 'miron', label: 'Мирон', ref_slug: 'CH_MIRON_1' }),
      storyEntity({ id: 'stranger', label: 'Прохожий', ref_slug: 'CH_STRANGER_1' }),
    ];
    const events = [
      storyEvent({
        id: 'e-secret',
        reach_json: { all: false, holders: ['lika', 'miron'] },
        summary: 'Лика предложила скрыть правду о поддельных записях.',
      }),
      storyEvent({
        id: 'e-public',
        reach_json: { all: true, holders: [] },
        summary: 'Маяк потух на рассвете.',
      }),
    ];

    const forHolder = await buildStoryCanonContext({
      repositories: repositoriesWith({ entities, events, relations: [] }),
      project: { id: 'project-1' } as ProjectRow,
      session: { id: 'session-1' } as SessionRow,
      entities,
      viewerEntityId: 'lika',
    });
    const forOutsider = await buildStoryCanonContext({
      repositories: repositoriesWith({ entities, events, relations: [] }),
      project: { id: 'project-1' } as ProjectRow,
      session: { id: 'session-1' } as SessionRow,
      entities,
      viewerEntityId: 'stranger',
    });

    expect(forHolder.message?.content ?? '').toContain('скрыть правду');
    expect(forHolder.eventCount).toBe(2);

    const outsiderContent = forOutsider.message?.content ?? '';
    expect(outsiderContent).not.toContain('скрыть правду');
    expect(outsiderContent).toContain('Маяк потух');
    expect(forOutsider.eventCount).toBe(1);
  });

  // Участник самого события — свидетель по построению: страховка на случай, если reach записан
  // раньше, а состав сцены с тех пор разъехался.
  it('keeps a narrow-reach event visible to its own participant', async () => {
    const entities = [storyEntity({ id: 'lika', label: 'Лика', ref_slug: 'CH_LIKA_1' })];
    const events = [
      storyEvent({
        entity_links: [{ entity_id: 'lika', event_id: 'e-secret', role: 'инициатор' }],
        id: 'e-secret',
        reach_json: { all: false, holders: ['someone-else'] },
        summary: 'Лика предложила скрыть правду.',
      }),
    ];

    const context = await buildStoryCanonContext({
      repositories: repositoriesWith({ entities, events, relations: [] }),
      project: { id: 'project-1' } as ProjectRow,
      session: { id: 'session-1' } as SessionRow,
      entities,
      viewerEntityId: 'lika',
    });

    expect(context.message?.content ?? '').toContain('скрыть правду');
  });

  // Всеведущий потребитель (писатель/соавтор) видит всё, но узкое событие помечено «знают: …» плюс
  // инструкция не вкладывать это знание в чужие уста — иначе firewall обходится через прозу.
  it('annotates narrow-reach events for the omniscient consumer instead of hiding them', async () => {
    const entities = [
      storyEntity({ id: 'lika', label: 'Лика', ref_slug: 'CH_LIKA_1' }),
      storyEntity({ id: 'miron', label: 'Мирон', ref_slug: 'CH_MIRON_1' }),
    ];
    const events = [
      storyEvent({
        id: 'e-secret',
        reach_json: { all: false, holders: ['lika', 'miron'] },
        summary: 'Лика предложила скрыть правду.',
      }),
      storyEvent({ id: 'e-public', summary: 'Маяк потух на рассвете.' }),
    ];

    const context = await buildStoryCanonContext({
      repositories: repositoriesWith({ entities, events, relations: [] }),
      project: { id: 'project-1' } as ProjectRow,
      session: { id: 'session-1' } as SessionRow,
      entities,
    });

    const content = context.message?.content ?? '';
    expect(content).toContain('скрыть правду');
    expect(content).toContain('знают: Лика, Мирон');
    expect(content).toContain('Не вкладывай такое знание');
    // Мирознаемое событие метки не несёт — это дефолт, лишний шум в промпте не нужен.
    expect(content).toMatch(/Маяк потух на рассвете\.$/mu);
  });
});
