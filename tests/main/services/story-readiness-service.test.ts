// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { Repositories, StoryCharacterAgentListRow } from '@main/db/repositories';
import type { ProjectRow, SessionRow, StoryEntityRow } from '@main/db/schema';
import { createStoryReadinessService } from '@main/services/story-readiness-service';

const timestamp = '2026-07-01T10:00:00.000Z';

function projectRow(overrides: Partial<ProjectRow> = {}): ProjectRow {
  return {
    id: 'story-project-1',
    type: 'interactive-story',
    title: 'Тихий город',
    language: 'ru',
    nsfw: false,
    tags_json: [],
    status: 'active',
    provider_id: null,
    chat_model_id: null,
    embedding_model_id: null,
    reranker_model_id: null,
    settings_json: {},
    created_at: timestamp,
    updated_at: timestamp,
    last_opened_at: null,
    ...overrides,
  } as ProjectRow;
}

function sessionRow(overrides: Partial<SessionRow> = {}): SessionRow {
  return {
    id: 'scene-1',
    project_id: 'story-project-1',
    title: 'Утро забот',
    status: 'active',
    settings_json: {
      story: { sessionKind: 'scene', phase: 'draft', preparationRequired: true },
    },
    story_time_ordinal: null,
    story_time_label: null,
    created_at: timestamp,
    updated_at: timestamp,
    last_message_at: null,
    ...overrides,
  } as SessionRow;
}

function storyEntityRow(overrides: Partial<StoryEntityRow> = {}): StoryEntityRow {
  return {
    id: 'character-anna',
    project_id: 'story-project-1',
    kind_id: 'character',
    label: 'Анна',
    ref_slug: 'CH_ANNA_1',
    summary: 'Говорит спокойно.',
    visibility: 'assistant-visible',
    status: 'active',
    attributes_json: {},
    attribute_visibility_json: {},
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  } as StoryEntityRow;
}

function agentRow(overrides: Partial<StoryCharacterAgentListRow> = {}): StoryCharacterAgentListRow {
  return {
    id: 'agent-1',
    project_id: 'story-project-1',
    entity_id: 'character-anna',
    ref_slug: 'CH_ANNA_1',
    character_name: 'Анна',
    character_summary: 'Говорит спокойно.',
    enabled: true,
    display_name: 'Анна',
    goals_json: [],
    boundaries_json: [],
    initiative: 'med',
    voice: 'natural',
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  };
}

function createRepositoriesMock(
  input: {
    readonly project?: ProjectRow | null;
    readonly sessions?: readonly SessionRow[];
    readonly entities?: readonly StoryEntityRow[];
    readonly agents?: readonly StoryCharacterAgentListRow[];
  } = {},
) {
  const projects = { getProject: vi.fn(async () => (input.project === undefined ? projectRow() : input.project)) };
  const sessions = { listSessions: vi.fn(async () => input.sessions ?? []) };
  const storyCodex = { listEntities: vi.fn(async () => input.entities ?? []) };
  const storyCharacterAgents = { listByProject: vi.fn(async () => input.agents ?? []) };

  return {
    projects,
    sessions,
    storyCodex,
    storyCharacterAgents,
    repositories: {
      projects,
      sessions,
      storyCodex,
      storyCharacterAgents,
    } as unknown as Repositories,
  };
}

describe('story readiness service', () => {
  it('rejects a request for a missing or non-story project', async () => {
    const { repositories } = createRepositoriesMock({ project: null });
    const service = createStoryReadinessService(repositories);

    await expect(service.getChecklist({ projectId: 'story-project-1' })).rejects.toThrow(
      'Проект недоступен.',
    );

    const { repositories: chatRepositories } = createRepositoriesMock({
      project: projectRow({ type: 'chat' }),
    });
    const chatService = createStoryReadinessService(chatRepositories);

    await expect(chatService.getChecklist({ projectId: 'story-project-1' })).rejects.toThrow(
      'Проект не является интерактивной историей.',
    );
  });

  it('returns an empty checklist for a fully healthy project', async () => {
    const { repositories } = createRepositoriesMock({
      project: projectRow({
        settings_json: { story: { draftMarkdown: 'Черновик уже разнесён.' } },
      }),
      sessions: [
        sessionRow({
          settings_json: {
            story: {
              sessionKind: 'scene',
              phase: 'ready',
              preparationRequired: true,
              sceneSetup: {
                confirmed: true,
                confirmedAt: timestamp,
                location: 'Кухня',
                participants: ['character-anna'],
                actors: [{ entityId: 'character-anna', controller: 'ai-personal', goals: ['помочь герою'] }],
                openingSituation: 'Утренний чай уже остыл.',
              },
            },
          },
        }),
      ],
      entities: [
        storyEntityRow({
          attributes_json: { importance: 4, role: 'соседка', personality: 'спокойная' },
        }),
      ],
      agents: [agentRow({ goals_json: ['помочь герою'] })],
    });
    const service = createStoryReadinessService(repositories);

    await expect(service.getChecklist({ projectId: 'story-project-1' })).resolves.toEqual({
      items: [],
    });
  });

  it('surfaces gaps from sessions, entities, and agents together, in priority order', async () => {
    const { repositories } = createRepositoriesMock({
      project: projectRow({ settings_json: { story: { draftMarkdown: '' } } }),
      sessions: [sessionRow()],
      entities: [
        storyEntityRow({
          id: 'character-important',
          attributes_json: { importance: 5, role: '' },
        }),
      ],
      agents: [
        agentRow({ entity_id: 'character-important', enabled: true, goals_json: [] }),
      ],
    });
    const service = createStoryReadinessService(repositories);

    const result = await service.getChecklist({ projectId: 'story-project-1' });

    expect(result.items.map((item) => item.kind)).toEqual([
      'scene-unprepared',
      'agent-without-goals',
      'entity-missing-fields',
    ]);
    expect(result.items[0]).toMatchObject({ target: { type: 'scene', id: 'scene-1' } });
    expect(result.items[1]).toMatchObject({ target: { type: 'entity', id: 'character-important' } });
    expect(result.items[2]).toMatchObject({ target: { type: 'entity', id: 'character-important' } });
  });

  it('ignores a character agent that was never saved (draft id === null)', async () => {
    const { repositories } = createRepositoriesMock({
      sessions: [
        sessionRow({
          settings_json: {
            story: {
              sessionKind: 'scene',
              phase: 'ready',
              preparationRequired: true,
              sceneSetup: {
                confirmed: true,
                confirmedAt: timestamp,
                location: 'Кухня',
                participants: ['character-anna'],
                actors: [{ entityId: 'character-anna', controller: 'ai-personal', goals: ['цель'] }],
                openingSituation: 'Опенинг задан.',
              },
            },
          },
        }),
      ],
      agents: [agentRow({ id: null, enabled: false, goals_json: [] })],
    });
    const service = createStoryReadinessService(repositories);

    const result = await service.getChecklist({ projectId: 'story-project-1' });

    expect(result.items.some((item) => item.kind === 'agent-without-goals')).toBe(false);
  });

  it('flags a project with no scenes at all', async () => {
    const { repositories } = createRepositoriesMock({ sessions: [] });
    const service = createStoryReadinessService(repositories);

    const result = await service.getChecklist({ projectId: 'story-project-1' });

    expect(result.items).toContainEqual(
      expect.objectContaining({ kind: 'no-scenes', target: { type: 'draft' } }),
    );
  });

  it('ignores non-scene sessions', async () => {
    const { repositories } = createRepositoriesMock({
      sessions: [sessionRow({ id: 'chat-1', settings_json: {} })],
    });
    const service = createStoryReadinessService(repositories);

    const result = await service.getChecklist({ projectId: 'story-project-1' });

    expect(result.items).toContainEqual(
      expect.objectContaining({ kind: 'no-scenes' }),
    );
  });
});
