// @vitest-environment node

import { describe, expect, it } from 'vitest';
import type { Repositories } from '@main/db/repositories';
import type { ProjectRow, SessionRow, StoryEntityRow } from '@main/db/schema';
import {
  buildCopilotProjectSnapshot,
  formatCopilotProjectSnapshot,
  resolveCopilotEntityRef,
  resolveCopilotSceneRef,
  type CopilotDirectoryEntry,
  type CopilotSceneDirectoryEntry,
} from '@main/story/copilot-project-snapshot';
import { completionReviewPacket } from '../services/story-scenes-service-test-utils';

function project(overrides: Partial<ProjectRow> = {}): ProjectRow {
  return {
    id: 'project-1',
    type: 'interactive-story',
    title: 'Маяк на Сером мысу',
    language: 'ru',
    nsfw: false,
    tags_json: [],
    status: 'active',
    provider_id: null,
    chat_model_id: null,
    embedding_model_id: null,
    reranker_model_id: null,
    settings_json: {
      story: {
        setupPhase: 'configured',
        templateId: 'slice-of-life',
        draftMarkdown: 'Черновик истории.',
        parameters: {
          genres: ['Мистика'],
          toneTags: ['Тревожный'],
          pace: 'Размеренный',
          rating: 'teen',
        },
      },
    },
    story_time_clock: 0,
    created_at: '2026-06-01T00:00:00.000Z',
    updated_at: '2026-06-01T00:00:00.000Z',
    last_opened_at: null,
    ...overrides,
  } as ProjectRow;
}

function entity(overrides: Partial<StoryEntityRow> = {}): StoryEntityRow {
  return {
    id: 'entity-1',
    project_id: 'project-1',
    kind_id: 'character',
    label: 'Анна',
    ref_slug: 'anna',
    summary: 'Соседка, которая замечает детали.',
    visibility: 'user-visible',
    status: 'active',
    attributes_json: { importance: '5', description: 'Внимательная и осторожная.' },
    attribute_visibility_json: {},
    created_at: '2026-06-01T00:00:00.000Z',
    updated_at: '2026-06-01T00:00:00.000Z',
    ...overrides,
  } as StoryEntityRow;
}

function session(overrides: Partial<SessionRow> = {}): SessionRow {
  return {
    id: 'session-1',
    project_id: 'project-1',
    title: 'Тред соавтора от 01.06.2026',
    status: 'archived',
    settings_json: { kind: 'copilot-thread', closedSummary: 'Применено 1 предложение: правка Анны.' },
    story_time_ordinal: null,
    story_time_label: null,
    created_at: '2026-06-01T00:00:00.000Z',
    updated_at: '2026-06-01T00:00:00.000Z',
    last_message_at: null,
    ...overrides,
  } as SessionRow;
}

function sceneSession(overrides: Partial<SessionRow> & { readonly phase?: string } = {}): SessionRow {
  const { phase, ...sessionOverrides } = overrides;

  return session({
    id: 'scene-1',
    title: 'Разговор в таверне',
    status: 'active',
    // Настройки сцены живут ПОД ключом `story` (как их пишет storyScenes.create/updatePreparation —
    // см. story-scenes-service.ts createSceneSettings), а не на верхнем уровне settings_json.
    settings_json: {
      story: {
        sessionKind: 'scene',
        phase: phase ?? 'draft',
        preparationRequired: true,
      },
    },
    ...sessionOverrides,
  });
}

function createRepositories(input: {
  readonly sessions?: readonly SessionRow[];
  readonly entities?: readonly StoryEntityRow[];
}): Repositories {
  return {
    sessions: { listSessions: async () => [...(input.sessions ?? [])] },
    storyCodex: { listEntities: async () => [...(input.entities ?? [])] },
  } as unknown as Repositories;
}

describe('buildCopilotProjectSnapshot', () => {
  it('builds a story settings block from project draft parameters', async () => {
    const snapshot = await buildCopilotProjectSnapshot({
      repositories: createRepositories({}),
      project: project(),
    });

    expect(snapshot.storySettingsBlock).toContain('Мистика');
    expect(snapshot.storySettingsBlock).toContain('Тревожный');
    expect(snapshot.storySettingsBlock).toContain('Размеренный');
    expect(snapshot.storySettingsBlock).toContain('teen');
  });

  it('summarizes a present draft with its char count and a head excerpt', async () => {
    const snapshot = await buildCopilotProjectSnapshot({
      repositories: createRepositories({}),
      project: project({
        settings_json: { story: { draftMarkdown: '  Жил-был герой Элидас.  ' } },
      }),
    });

    expect(snapshot.draft.present).toBe(true);
    // Длина считается по обрезанному тексту (trim), а не по сырой строке с полями-пробелами.
    expect(snapshot.draft.charCount).toBe('Жил-был герой Элидас.'.length);
    expect(snapshot.draft.excerpt).toContain('Элидас');
  });

  it('marks the draft absent when it is empty or whitespace-only', async () => {
    const snapshot = await buildCopilotProjectSnapshot({
      repositories: createRepositories({}),
      project: project({ settings_json: { story: { draftMarkdown: '   ' } } }),
    });

    expect(snapshot.draft.present).toBe(false);
    expect(snapshot.draft.charCount).toBe(0);
  });

  it('sorts the entity directory by importance desc, then updatedAt desc', async () => {
    const low = entity({
      id: 'entity-low',
      label: 'Прохожий',
      attributes_json: { importance: '1' },
      updated_at: '2026-06-03T00:00:00.000Z',
    });
    const highOld = entity({
      id: 'entity-high-old',
      label: 'Старый важный',
      attributes_json: { importance: '5' },
      updated_at: '2026-06-01T00:00:00.000Z',
    });
    const highNew = entity({
      id: 'entity-high-new',
      label: 'Новый важный',
      attributes_json: { importance: '5' },
      updated_at: '2026-06-02T00:00:00.000Z',
    });

    const snapshot = await buildCopilotProjectSnapshot({
      repositories: createRepositories({ entities: [low, highOld, highNew] }),
      project: project(),
    });

    expect(snapshot.entityDirectory.map((entry) => entry.id)).toEqual([
      'entity-high-new',
      'entity-high-old',
      'entity-low',
    ]);
  });

  it('parses importance as a number, defaulting to 0 on a non-numeric value', async () => {
    const withGarbageImportance = entity({ id: 'entity-garbage', attributes_json: { importance: 'много' } });

    const snapshot = await buildCopilotProjectSnapshot({
      repositories: createRepositories({ entities: [withGarbageImportance] }),
      project: project(),
    });

    expect(snapshot.entityDirectory[0]?.importance).toBe(0);
  });

  it('excludes non-active entities from the directory', async () => {
    const archived = entity({ id: 'entity-archived', status: 'archived' });

    const snapshot = await buildCopilotProjectSnapshot({
      repositories: createRepositories({ entities: [archived] }),
      project: project(),
    });

    expect(snapshot.entityDirectory).toHaveLength(0);
  });

  it('truncates a long summary and marks the directory as truncated past the cap', async () => {
    const longSummary = 'x'.repeat(300);
    const many = Array.from({ length: 45 }, (_, index) =>
      entity({ id: `entity-${index}`, summary: longSummary, attributes_json: { importance: String(45 - index) } }),
    );

    const snapshot = await buildCopilotProjectSnapshot({
      repositories: createRepositories({ entities: many }),
      project: project(),
    });

    expect(snapshot.entityDirectory).toHaveLength(40);
    expect(snapshot.entityDirectoryTruncated).toBe(true);
    // fullEntityDirectory сохраняет ВСЕ сущности (несжатый пул для операций по конкретному виду —
    // напр. relations.extract «связи локаций»: иначе низко-importance вид вытесняется из капа).
    expect(snapshot.fullEntityDirectory).toHaveLength(45);
    expect(snapshot.entityDirectory[0]?.summary.length).toBeLessThan(longSummary.length);
    expect(snapshot.entityDirectory[0]?.summary.endsWith('…')).toBe(true);
  });

  it('does not mark the directory truncated when at or under the cap', async () => {
    const exactlyAtCap = Array.from({ length: 40 }, (_, index) => entity({ id: `entity-${index}` }));

    const snapshot = await buildCopilotProjectSnapshot({
      repositories: createRepositories({ entities: exactlyAtCap }),
      project: project(),
    });

    expect(snapshot.entityDirectoryTruncated).toBe(false);
  });

  it('includes only archived copilot-thread sessions with a non-empty closedSummary in the thread digest', async () => {
    const archivedWithSummary = session({
      id: 'session-with-summary',
      title: 'Тред A',
      status: 'archived',
      settings_json: { kind: 'copilot-thread', closedSummary: 'Применено 2 предложения.' },
    });
    const archivedNoSummary = session({
      id: 'session-no-summary',
      title: 'Тред B',
      status: 'archived',
      settings_json: { kind: 'copilot-thread' },
    });
    const activeThread = session({
      id: 'session-active',
      title: 'Тред C',
      status: 'active',
      settings_json: { kind: 'copilot-thread', closedSummary: 'Не должен попасть, тред активен.' },
    });
    const nonThreadSession = session({
      id: 'session-scene',
      title: 'Сцена D',
      status: 'archived',
      settings_json: { kind: 'scene' },
    });

    const snapshot = await buildCopilotProjectSnapshot({
      repositories: createRepositories({
        sessions: [archivedWithSummary, archivedNoSummary, activeThread, nonThreadSession],
      }),
      project: project(),
    });

    expect(snapshot.threadDigest).toEqual(['Тред A: Применено 2 предложения.']);
  });

  it('orders the thread digest by updated_at desc and caps it at 5', async () => {
    const sessions = Array.from({ length: 7 }, (_, index) =>
      session({
        id: `session-${index}`,
        title: `Тред ${index}`,
        settings_json: { kind: 'copilot-thread', closedSummary: `Сводка ${index}.` },
        updated_at: `2026-06-0${index + 1}T00:00:00.000Z`,
      }),
    );

    const snapshot = await buildCopilotProjectSnapshot({
      repositories: createRepositories({ sessions }),
      project: project(),
    });

    expect(snapshot.threadDigest).toHaveLength(5);
    expect(snapshot.threadDigest[0]).toBe('Тред 6: Сводка 6.');
  });

  it('formats the checklist as "пропусков нет" when there are no gaps', async () => {
    const snapshot = await buildCopilotProjectSnapshot({
      repositories: createRepositories({}),
      project: project({ settings_json: { story: { draftMarkdown: '' } } }),
    });

    expect(snapshot.checklist.some((item) => item.kind === 'no-scenes')).toBe(true);
  });

  it('sorts the scene directory draft-first, then ready/playing/completed', async () => {
    const completed = sceneSession({ id: 'scene-completed', title: 'Финал', phase: 'completed' });
    const playing = sceneSession({ id: 'scene-playing', title: 'В процессе', phase: 'playing' });
    const ready = sceneSession({ id: 'scene-ready', title: 'Готова к игре', phase: 'ready' });
    const draft = sceneSession({ id: 'scene-draft', title: 'Черновик', phase: 'draft' });

    const snapshot = await buildCopilotProjectSnapshot({
      repositories: createRepositories({ sessions: [completed, playing, ready, draft] }),
      project: project(),
    });

    expect(snapshot.sceneDirectory.map((entry) => entry.id)).toEqual([
      'scene-draft',
      'scene-ready',
      'scene-playing',
      'scene-completed',
    ]);
  });

  it('Fix 7: attaches the completion summary of a completed scene for copilot continuity', async () => {
    const completed = sceneSession({
      id: 'scene-completed',
      title: 'Финал',
      settings_json: {
        story: {
          sessionKind: 'scene',
          phase: 'completed',
          preparationRequired: false,
          completedAt: '2026-06-02T00:00:00.000Z',
          // Полный валидный packet: строгая схема сцены иначе отбросит сессию (и она пропадёт из
          // директории целиком). Итог переопределяем нужным текстом.
          completionReview: completionReviewPacket({
            sceneSummary: {
              text: 'Лика ушла на маяк, Марта осталась в панике.',
              decision: 'approved',
            },
          }),
        },
      },
    });
    const draft = sceneSession({ id: 'scene-draft', title: 'Черновик', phase: 'draft' });

    const snapshot = await buildCopilotProjectSnapshot({
      repositories: createRepositories({ sessions: [completed, draft] }),
      project: project(),
    });

    expect(snapshot.sceneDirectory.find((entry) => entry.id === 'scene-completed')?.summary).toBe(
      'Лика ушла на маяк, Марта осталась в панике.',
    );
    // У черновика итога нет — поле не выставляется.
    expect(snapshot.sceneDirectory.find((entry) => entry.id === 'scene-draft')?.summary).toBeUndefined();
    expect(formatCopilotProjectSnapshot(snapshot)).toContain(
      'scene-completed | Финал | completed — итог: Лика ушла на маяк, Марта осталась в панике.',
    );
  });

  it('caps the scene directory at 20 entries', async () => {
    const scenes = Array.from({ length: 25 }, (_, index) =>
      sceneSession({ id: `scene-${index}`, title: `Сцена ${index}` }),
    );

    const snapshot = await buildCopilotProjectSnapshot({
      repositories: createRepositories({ sessions: scenes }),
      project: project(),
    });

    expect(snapshot.sceneDirectory).toHaveLength(20);
  });

  it('produces an empty scene directory when the project has no scenes', async () => {
    const snapshot = await buildCopilotProjectSnapshot({
      repositories: createRepositories({}),
      project: project(),
    });

    expect(snapshot.sceneDirectory).toEqual([]);
  });
});

describe('formatCopilotProjectSnapshot', () => {
  it('formats all sections in order, with directory rows and a truncation note', async () => {
    const many = Array.from({ length: 41 }, (_, index) =>
      entity({ id: `entity-${index}`, label: `Сущность ${index}`, attributes_json: { importance: String(41 - index) } }),
    );

    const snapshot = await buildCopilotProjectSnapshot({
      repositories: createRepositories({ entities: many, sessions: [sceneSession()] }),
      project: project(),
    });
    const formatted = formatCopilotProjectSnapshot(snapshot);

    expect(formatted).toContain('[Параметры истории]');
    expect(formatted).toContain('[Черновик истории]');
    expect(formatted).toContain('[Сущности проекта]');
    expect(formatted).toContain('[Сцены проекта]');
    expect(formatted).toContain('scene-1 | Разговор в таверне | draft');
    expect(formatted).toContain('[Чек-лист готовности]');
    expect(formatted).toContain('директория неполная');
    expect(formatted.indexOf('[Параметры истории]')).toBeLessThan(formatted.indexOf('[Черновик истории]'));
    expect(formatted.indexOf('[Черновик истории]')).toBeLessThan(formatted.indexOf('[Сущности проекта]'));
    expect(formatted.indexOf('[Сущности проекта]')).toBeLessThan(formatted.indexOf('[Сцены проекта]'));
    expect(formatted.indexOf('[Сцены проекта]')).toBeLessThan(formatted.indexOf('[Чек-лист готовности]'));
  });

  it('renders an explicit draft-present line telling the model it reads the draft itself', async () => {
    const snapshot = await buildCopilotProjectSnapshot({
      repositories: createRepositories({}),
      project: project({ settings_json: { story: { draftMarkdown: 'Жил-был герой Элидас.' } } }),
    });
    const formatted = formatCopilotProjectSnapshot(snapshot);

    expect(formatted).toContain('Черновик присутствует');
    expect(formatted).toContain('не проси автора прислать');
    expect(formatted).toContain('Элидас');
  });

  it('renders "Черновик пуст." when the draft is empty', async () => {
    const snapshot = await buildCopilotProjectSnapshot({
      repositories: createRepositories({}),
      project: project({ settings_json: { story: { draftMarkdown: '' } } }),
    });

    expect(formatCopilotProjectSnapshot(snapshot)).toContain('Черновик пуст.');
  });

  it('shows a placeholder line when the project has no scenes', async () => {
    const snapshot = await buildCopilotProjectSnapshot({
      repositories: createRepositories({}),
      project: project(),
    });

    expect(formatCopilotProjectSnapshot(snapshot)).toContain('Сцен пока нет.');
  });

  it('appends the thread digest section only when non-empty', async () => {
    const withDigest = await buildCopilotProjectSnapshot({
      repositories: createRepositories({
        sessions: [session({ settings_json: { kind: 'copilot-thread', closedSummary: 'Сводка.' } })],
      }),
      project: project(),
    });
    const withoutDigest = await buildCopilotProjectSnapshot({
      repositories: createRepositories({}),
      project: project(),
    });

    expect(formatCopilotProjectSnapshot(withDigest)).toContain('[Прошлые треды соавтора]');
    expect(formatCopilotProjectSnapshot(withoutDigest)).not.toContain('[Прошлые треды соавтора]');
  });
});

describe('resolveCopilotEntityRef', () => {
  const directory: CopilotDirectoryEntry[] = [
    { id: 'entity-anna', refSlug: 'anna', label: 'Анна', name: 'Анна', kindId: 'character', importance: 5, summary: '' },
    { id: 'entity-max', refSlug: 'max', label: 'Макс', name: 'Макс', kindId: 'character', importance: 3, summary: '' },
    // label (роль) ≠ name (собственное имя): черновик/локалка называют сущность по имени «Элидас»,
    // а её label — «Протагонист» (B1).
    { id: 'entity-elidas', refSlug: 'CH_ELIDAS_1', label: 'Протагонист', name: 'Элидас', kindId: 'character', importance: 4, summary: '' },
  ];

  it('resolves by exact id', () => {
    expect(resolveCopilotEntityRef(directory, 'entity-anna')?.id).toBe('entity-anna');
  });

  it('resolves by exact refSlug', () => {
    expect(resolveCopilotEntityRef(directory, 'max')?.id).toBe('entity-max');
  });

  it('resolves by label, case-insensitively and trimmed', () => {
    expect(resolveCopilotEntityRef(directory, '  АННА  ')?.id).toBe('entity-anna');
  });

  // B1: сущность с label≠name резолвится по собственному ИМЕНИ (иначе дубль в draft.extract и
  // непроставленная цель связи).
  it('resolves by name attribute when label differs (case-insensitive)', () => {
    expect(resolveCopilotEntityRef(directory, 'Элидас')?.id).toBe('entity-elidas');
    expect(resolveCopilotEntityRef(directory, '  элидас ')?.id).toBe('entity-elidas');
  });

  it('returns null when nothing matches', () => {
    expect(resolveCopilotEntityRef(directory, 'кто-то ещё')).toBeNull();
  });

  it('returns null for an empty ref', () => {
    expect(resolveCopilotEntityRef(directory, '   ')).toBeNull();
  });
});

describe('resolveCopilotSceneRef', () => {
  const sceneDirectory: CopilotSceneDirectoryEntry[] = [
    { id: 'scene-tavern', title: 'Разговор в таверне', phase: 'draft' },
    { id: 'scene-square', title: 'Встреча на площади', phase: 'ready' },
  ];

  it('resolves by exact id', () => {
    expect(resolveCopilotSceneRef(sceneDirectory, 'scene-tavern')?.id).toBe('scene-tavern');
  });

  it('resolves by title, case-insensitively and trimmed', () => {
    expect(resolveCopilotSceneRef(sceneDirectory, '  РАЗГОВОР В ТАВЕРНЕ  ')?.id).toBe('scene-tavern');
  });

  it('returns null when nothing matches', () => {
    expect(resolveCopilotSceneRef(sceneDirectory, 'несуществующая сцена')).toBeNull();
  });

  it('returns null for an empty ref', () => {
    expect(resolveCopilotSceneRef(sceneDirectory, '   ')).toBeNull();
  });
});
