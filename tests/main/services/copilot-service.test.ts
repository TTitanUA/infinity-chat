// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { Repositories } from '@main/db/repositories';
import type {
  CopilotProposalRow,
  ProjectRow,
  SessionRow,
  StoryEntityRow,
} from '@main/db/schema';
import { createCopilotService } from '@main/services/copilot-service';
import type { StoryCodexService } from '@main/services/story-codex-service';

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

function threadSessionRow(overrides: Partial<SessionRow> = {}): SessionRow {
  return {
    id: 'thread-1',
    project_id: 'story-project-1',
    title: 'Тред соавтора',
    status: 'active',
    settings_json: { kind: 'copilot-thread' },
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
    attributes_json: { role: 'соседка', voice: 'quiet' },
    attribute_visibility_json: {},
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  } as StoryEntityRow;
}

function proposalRow(overrides: Partial<CopilotProposalRow> = {}): CopilotProposalRow {
  return {
    id: 'proposal-1',
    project_id: 'story-project-1',
    thread_session_id: 'thread-1',
    message_id: null,
    kind: 'entity.patch',
    payload_json: { entityId: 'character-anna' },
    status: 'pending',
    provenance_json: {},
    applied_at: null,
    error: null,
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  } as CopilotProposalRow;
}

function createRepositoriesMock(
  input: {
    readonly project?: ProjectRow | null;
    readonly sessions?: Map<string, SessionRow>;
    readonly entities?: readonly StoryEntityRow[];
    readonly proposals?: Map<string, CopilotProposalRow>;
  } = {},
) {
  const sessions = input.sessions ?? new Map<string, SessionRow>([['thread-1', threadSessionRow()]]);
  const proposals = input.proposals ?? new Map<string, CopilotProposalRow>();
  const entities = [...(input.entities ?? [storyEntityRow()])];

  const projectsRepo = {
    getProject: vi.fn(async () => (input.project === undefined ? projectRow() : input.project)),
  };
  const sessionsRepo = {
    getSession: vi.fn(async (id: string) => sessions.get(id) ?? null),
    createSession: vi.fn(
      async (createInput: { projectId: string; title: string; settings?: unknown }) => {
        const created: SessionRow = {
          ...threadSessionRow(),
          id: `thread-${sessions.size + 1}`,
          project_id: createInput.projectId,
          title: createInput.title,
          settings_json: (createInput.settings ?? {}) as SessionRow['settings_json'],
        };
        sessions.set(created.id, created);

        return created;
      },
    ),
    updateSession: vi.fn(
      async (updateInput: {
        id: string;
        settings?: unknown;
        title?: string;
        status?: SessionRow['status'];
      }) => {
        const existing = sessions.get(updateInput.id);

        if (!existing) {
          throw new Error(`Unknown session in mock: ${updateInput.id}`);
        }

        const updated: SessionRow = {
          ...existing,
          ...(updateInput.title === undefined ? {} : { title: updateInput.title }),
          ...(updateInput.status === undefined ? {} : { status: updateInput.status }),
          ...(updateInput.settings === undefined
            ? {}
            : { settings_json: updateInput.settings as SessionRow['settings_json'] }),
        };
        sessions.set(updated.id, updated);

        return updated;
      },
    ),
    listSessions: vi.fn(async (projectId: string) =>
      [...sessions.values()].filter((session) => session.project_id === projectId),
    ),
  };
  const storyCodexRepo = {
    listEntities: vi.fn(async () => entities),
  };
  const copilotProposalsRepo = {
    create: vi.fn(
      async (createInput: {
        projectId: string;
        threadSessionId: string;
        messageId?: string | null;
        kind: string;
        payload: unknown;
        provenance?: unknown;
      }) => {
        const created = proposalRow({
          id: `proposal-${proposals.size + 1}`,
          project_id: createInput.projectId,
          thread_session_id: createInput.threadSessionId,
          message_id: createInput.messageId ?? null,
          kind: createInput.kind,
          payload_json: createInput.payload as CopilotProposalRow['payload_json'],
          provenance_json: (createInput.provenance ?? {}) as CopilotProposalRow['provenance_json'],
        });
        proposals.set(created.id, created);

        return created;
      },
    ),
    getById: vi.fn(async (id: string) => proposals.get(id) ?? null),
    listByProject: vi.fn(
      async (query: { projectId: string; threadSessionId?: string; status?: string }) =>
        [...proposals.values()].filter(
          (row) =>
            row.project_id === query.projectId &&
            (query.threadSessionId === undefined || row.thread_session_id === query.threadSessionId) &&
            (query.status === undefined || row.status === query.status),
        ),
    ),
    listByThread: vi.fn(async (threadSessionId: string) =>
      [...proposals.values()].filter((row) => row.thread_session_id === threadSessionId),
    ),
    countPendingByThread: vi.fn(async (threadSessionIds: readonly string[]) => {
      const counts = new Map<string, number>();

      for (const id of threadSessionIds) {
        counts.set(
          id,
          [...proposals.values()].filter((row) => row.thread_session_id === id && row.status === 'pending')
            .length,
        );
      }

      return counts;
    }),
    updateStatus: vi.fn(
      async (updateInput: {
        id: string;
        status: CopilotProposalRow['status'];
        appliedAt?: string | null;
        error?: string | null;
        provenance?: unknown;
      }) => {
        const existing = proposals.get(updateInput.id);

        if (!existing) {
          throw new Error(`Unknown proposal in mock: ${updateInput.id}`);
        }

        const updated: CopilotProposalRow = {
          ...existing,
          status: updateInput.status,
          ...(updateInput.appliedAt === undefined ? {} : { applied_at: updateInput.appliedAt }),
          ...(updateInput.error === undefined ? {} : { error: updateInput.error }),
          ...(updateInput.provenance === undefined
            ? {}
            : { provenance_json: updateInput.provenance as CopilotProposalRow['provenance_json'] }),
        };
        proposals.set(updated.id, updated);

        return updated;
      },
    ),
  };

  return {
    projectsRepo,
    sessionsRepo,
    storyCodexRepo,
    copilotProposalsRepo,
    sessions,
    proposals,
    entities,
    repositories: {
      projects: projectsRepo,
      sessions: sessionsRepo,
      storyCodex: storyCodexRepo,
      copilotProposals: copilotProposalsRepo,
    } as unknown as Repositories,
  };
}

function createStoryCodexServiceMock(entities: StoryEntityRow[]) {
  const updateEntity = vi.fn(
    async (input: {
      projectId: string;
      id: string;
      summary?: string;
      visibility?: StoryEntityRow['visibility'];
      attributes?: unknown;
      attributeVisibility?: unknown;
    }) => {
      const index = entities.findIndex((entity) => entity.id === input.id);

      if (index === -1) {
        throw new RangeError(`Unknown entity in mock: ${input.id}`);
      }

      const existing = entities[index]!;
      const updated: StoryEntityRow = {
        ...existing,
        ...(input.summary === undefined ? {} : { summary: input.summary }),
        ...(input.visibility === undefined ? {} : { visibility: input.visibility }),
        ...(input.attributes === undefined
          ? {}
          : { attributes_json: input.attributes as StoryEntityRow['attributes_json'] }),
        ...(input.attributeVisibility === undefined
          ? {}
          : {
              attribute_visibility_json:
                input.attributeVisibility as StoryEntityRow['attribute_visibility_json'],
            }),
      };
      entities[index] = updated;

      return {
        id: updated.id,
        projectId: updated.project_id,
        kindId: updated.kind_id,
        refSlug: updated.ref_slug,
        label: updated.label,
        summary: updated.summary,
        visibility: updated.visibility,
        status: updated.status,
        attributes: updated.attributes_json,
        attributeVisibility: updated.attribute_visibility_json,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
    },
  );
  const createEntity = vi.fn(
    async (input: {
      projectId: string;
      kindId: StoryEntityRow['kind_id'];
      label: string;
      summary?: string;
      attributes?: unknown;
    }) => {
      const created: StoryEntityRow = storyEntityRow({
        id: `entity-${entities.length + 1}`,
        project_id: input.projectId,
        kind_id: input.kindId,
        label: input.label,
        ref_slug: `CH_NEW_${entities.length + 1}`,
        summary: input.summary ?? '',
        attributes_json: (input.attributes ?? {}) as StoryEntityRow['attributes_json'],
      });
      entities.push(created);

      return {
        id: created.id,
        projectId: created.project_id,
        kindId: created.kind_id,
        refSlug: created.ref_slug,
        label: created.label,
        summary: created.summary,
        visibility: created.visibility,
        status: created.status,
        attributes: created.attributes_json,
        attributeVisibility: created.attribute_visibility_json,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
    },
  );
  const createRelation = vi.fn(
    async (input: {
      projectId: string;
      sourceEntityId: string;
      targetEntityId: string;
      relationType: string;
    }) => ({
      id: `relation-${input.sourceEntityId}-${input.targetEntityId}`,
      projectId: input.projectId,
      sourceEntityId: input.sourceEntityId,
      targetEntityId: input.targetEntityId,
      relationType: input.relationType,
      status: 'active' as const,
      reachJson: { all: true, holders: [] },
      attributes: {},
      createdAt: timestamp,
      updatedAt: timestamp,
    }),
  );

  return {
    updateEntity,
    createEntity,
    createRelation,
  } as unknown as StoryCodexService;
}

describe('copilot service', () => {
  describe('createThread / listThreads', () => {
    it('creates a thread session with copilot-thread settings', async () => {
      const { repositories, sessionsRepo } = createRepositoriesMock({ sessions: new Map() });
      const storyCodex = createStoryCodexServiceMock([]);
      const service = createCopilotService(repositories, storyCodex);

      const thread = await service.createThread({
        projectId: 'story-project-1',
        title: 'Разобрать сюжетную дыру',
        scope: { type: 'entity', id: 'character-anna' },
      });

      expect(thread).toMatchObject({
        title: 'Разобрать сюжетную дыру',
        status: 'active',
        scope: { type: 'entity', id: 'character-anna' },
        closedSummary: null,
        pendingProposalCount: 0,
      });
      expect(sessionsRepo.createSession).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'story-project-1',
          title: 'Разобрать сюжетную дыру',
          settings: {
            kind: 'copilot-thread',
            scope: { type: 'entity', id: 'character-anna' },
          },
        }),
      );
    });

    it('defaults the title when none is given', async () => {
      const { repositories } = createRepositoriesMock({ sessions: new Map() });
      const storyCodex = createStoryCodexServiceMock([]);
      const service = createCopilotService(repositories, storyCodex);

      const thread = await service.createThread({ projectId: 'story-project-1' });

      expect(thread.title.length).toBeGreaterThan(0);
    });

    it('lists only copilot-thread sessions, with pending proposal counts, ignoring other kinds', async () => {
      const sessions = new Map<string, SessionRow>([
        ['thread-1', threadSessionRow({ id: 'thread-1' })],
        [
          'scene-1',
          threadSessionRow({
            id: 'scene-1',
            title: 'Сцена',
            settings_json: { sessionKind: 'scene' },
          }),
        ],
      ]);
      const proposals = new Map<string, CopilotProposalRow>([
        ['p1', proposalRow({ id: 'p1', thread_session_id: 'thread-1', status: 'pending' })],
        ['p2', proposalRow({ id: 'p2', thread_session_id: 'thread-1', status: 'accepted' })],
      ]);
      const { repositories } = createRepositoriesMock({ sessions, proposals });
      const storyCodex = createStoryCodexServiceMock([]);
      const service = createCopilotService(repositories, storyCodex);

      const threads = await service.listThreads({ projectId: 'story-project-1' });

      expect(threads).toHaveLength(1);
      expect(threads[0]).toMatchObject({ id: 'thread-1', pendingProposalCount: 1 });
    });

    it('rejects a request for a missing or non-story project', async () => {
      const { repositories } = createRepositoriesMock({ project: null });
      const storyCodex = createStoryCodexServiceMock([]);
      const service = createCopilotService(repositories, storyCodex);

      await expect(service.listThreads({ projectId: 'story-project-1' })).rejects.toThrow(
        'Проект недоступен.',
      );
    });
  });

  describe('closeThread', () => {
    it('builds a deterministic summary from applied proposals and archives the session', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'p1',
          proposalRow({
            id: 'p1',
            kind: 'entity.patch',
            payload_json: { entityId: 'character-anna' },
            status: 'accepted',
          }),
        ],
        [
          'p2',
          proposalRow({
            id: 'p2',
            kind: 'entity.create',
            payload_json: { kindId: 'character', name: 'Марк', attributes: {} },
            status: 'accepted',
          }),
        ],
        ['p3', proposalRow({ id: 'p3', status: 'pending' })],
      ]);
      const { repositories } = createRepositoriesMock({ proposals });
      const storyCodex = createStoryCodexServiceMock([]);
      const service = createCopilotService(repositories, storyCodex);

      const closed = await service.closeThread({
        projectId: 'story-project-1',
        threadSessionId: 'thread-1',
      });

      expect(closed.status).toBe('archived');
      expect(closed.closedSummary).toBe(
        'Применено 2 предложения: правка сущности character-anna; создание «Марк».',
      );
    });

    it('reports no changes when nothing was applied', async () => {
      const { repositories } = createRepositoriesMock();
      const storyCodex = createStoryCodexServiceMock([]);
      const service = createCopilotService(repositories, storyCodex);

      const closed = await service.closeThread({
        projectId: 'story-project-1',
        threadSessionId: 'thread-1',
      });

      expect(closed.closedSummary).toBe('Тред закрыт без применённых изменений.');
    });

    it('rejects closing a thread that belongs to another project', async () => {
      const sessions = new Map<string, SessionRow>([
        ['thread-1', threadSessionRow({ project_id: 'other-project' })],
      ]);
      const { repositories } = createRepositoriesMock({ sessions });
      const storyCodex = createStoryCodexServiceMock([]);
      const service = createCopilotService(repositories, storyCodex);

      await expect(
        service.closeThread({ projectId: 'story-project-1', threadSessionId: 'thread-1' }),
      ).rejects.toThrow('Тред соавтора недоступен');
    });
  });

  describe('createProposal', () => {
    it('validates payload against its declared kind and persists it', async () => {
      const { repositories } = createRepositoriesMock({ proposals: new Map() });
      const storyCodex = createStoryCodexServiceMock([]);
      const service = createCopilotService(repositories, storyCodex);

      const proposal = await service.createProposal({
        projectId: 'story-project-1',
        threadSessionId: 'thread-1',
        kind: 'entity.patch',
        payload: { entityId: 'character-anna', summary: 'Новый текст.' },
        provenance: { source: 'thread' },
      });

      expect(proposal).toMatchObject({
        kind: 'entity.patch',
        status: 'pending',
        payload: { entityId: 'character-anna', summary: 'Новый текст.' },
        provenance: { source: 'thread' },
      });
    });

    it('rejects a payload that does not match its declared kind', async () => {
      const { repositories } = createRepositoriesMock({ proposals: new Map() });
      const storyCodex = createStoryCodexServiceMock([]);
      const service = createCopilotService(repositories, storyCodex);

      await expect(
        service.createProposal({
          projectId: 'story-project-1',
          threadSessionId: 'thread-1',
          kind: 'entity.patch',
          // entity.create shape under entity.patch kind.
          payload: { kindId: 'character', name: 'Марк', attributes: {} },
        }),
      ).rejects.toThrow();
    });

    it('rejects a thread belonging to another project', async () => {
      const sessions = new Map<string, SessionRow>([
        ['thread-1', threadSessionRow({ project_id: 'other-project' })],
      ]);
      const { repositories } = createRepositoriesMock({ sessions, proposals: new Map() });
      const storyCodex = createStoryCodexServiceMock([]);
      const service = createCopilotService(repositories, storyCodex);

      await expect(
        service.createProposal({
          projectId: 'story-project-1',
          threadSessionId: 'thread-1',
          kind: 'entity.patch',
          payload: { entityId: 'character-anna' },
        }),
      ).rejects.toThrow('Тред соавтора недоступен');
    });

    it('rejects a non-copilot-thread session', async () => {
      const sessions = new Map<string, SessionRow>([
        [
          'thread-1',
          threadSessionRow({ settings_json: { sessionKind: 'scene' } }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ sessions, proposals: new Map() });
      const storyCodex = createStoryCodexServiceMock([]);
      const service = createCopilotService(repositories, storyCodex);

      await expect(
        service.createProposal({
          projectId: 'story-project-1',
          threadSessionId: 'thread-1',
          kind: 'entity.patch',
          payload: { entityId: 'character-anna' },
        }),
      ).rejects.toThrow('не является тредом соавтора');
    });
  });

  describe('applyProposal — entity.patch', () => {
    it('merges patched attributes into the existing set without dropping other keys', async () => {
      const entities = [
        storyEntityRow({ attributes_json: { role: 'соседка', voice: 'quiet' } }),
      ];
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'entity.patch',
            payload_json: { entityId: 'character-anna', attributes: { voice: 'warm' } },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ entities, proposals });
      const storyCodex = createStoryCodexServiceMock(entities);
      const service = createCopilotService(repositories, storyCodex);

      const result = await service.applyProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(result.result).toEqual({ entityId: 'character-anna' });
      expect(result.proposal.status).toBe('accepted');
      expect(result.proposal.appliedAt).not.toBeNull();
      expect(storyCodex.updateEntity).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'story-project-1',
          id: 'character-anna',
          attributes: { role: 'соседка', voice: 'warm' },
        }),
      );
    });

    it('merges attribute visibility overrides the same way', async () => {
      const entities = [
        storyEntityRow({
          attributes_json: { role: 'соседка' },
          attribute_visibility_json: { role: 'public' },
        }),
      ];
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'entity.patch',
            payload_json: {
              entityId: 'character-anna',
              attributeVisibility: { voice: 'private' },
            },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ entities, proposals });
      const storyCodex = createStoryCodexServiceMock(entities);
      const service = createCopilotService(repositories, storyCodex);

      await service.applyProposal({ projectId: 'story-project-1', proposalId: 'proposal-1' });

      expect(storyCodex.updateEntity).toHaveBeenCalledWith(
        expect.objectContaining({
          attributeVisibility: { role: 'public', voice: 'private' },
        }),
      );
    });

    it('fails loud when the target entity does not exist, leaving the proposal pending with an error', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'entity.patch',
            payload_json: { entityId: 'missing-entity' },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ entities: [], proposals });
      const storyCodex = createStoryCodexServiceMock([]);
      const service = createCopilotService(repositories, storyCodex);

      await expect(
        service.applyProposal({ projectId: 'story-project-1', proposalId: 'proposal-1' }),
      ).rejects.toThrow('Сущность недоступна');

      const stored = await repositories.copilotProposals.getById('proposal-1');

      expect(stored).toMatchObject({ status: 'pending', error: expect.stringContaining('Сущность недоступна') });
    });
  });

  describe('applyProposal — entity.create', () => {
    it('creates the entity and its relations', async () => {
      const target = storyEntityRow({ id: 'character-victor', label: 'Виктор' });
      const entities = [target];
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'entity.create',
            payload_json: {
              kindId: 'character',
              name: 'Марк',
              attributes: { role: 'сосед' },
              relations: [{ targetEntityId: 'character-victor', relationType: 'neighbor' }],
            },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ entities, proposals });
      const storyCodex = createStoryCodexServiceMock(entities);
      const service = createCopilotService(repositories, storyCodex);

      const result = await service.applyProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(storyCodex.createEntity).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'story-project-1',
          kindId: 'character',
          label: 'Марк',
          attributes: { role: 'сосед', name: 'Марк' },
        }),
      );
      expect(storyCodex.createRelation).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'story-project-1',
          targetEntityId: 'character-victor',
          relationType: 'neighbor',
        }),
      );
      // Мок createEntity нумерует новые сущности `entity-N`; здесь ровно одна затравочная (target)
      // сущность в наборе, поэтому первая созданная — entity-2.
      expect(result.result.entityId).toBe('entity-2');
      expect(result.proposal.status).toBe('accepted');
    });

    it('fails loud before any writes when a relation target does not exist', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'entity.create',
            payload_json: {
              kindId: 'character',
              name: 'Марк',
              attributes: {},
              relations: [{ targetEntityId: 'ghost-entity', relationType: 'neighbor' }],
            },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ entities: [], proposals });
      const storyCodex = createStoryCodexServiceMock([]);
      const service = createCopilotService(repositories, storyCodex);

      await expect(
        service.applyProposal({ projectId: 'story-project-1', proposalId: 'proposal-1' }),
      ).rejects.toThrow('Целевая сущность связи недоступна');

      expect(storyCodex.createEntity).not.toHaveBeenCalled();
      expect(storyCodex.createRelation).not.toHaveBeenCalled();

      const stored = await repositories.copilotProposals.getById('proposal-1');

      expect(stored?.status).toBe('pending');
    });
  });

  describe('applyProposal — idempotency and status guards', () => {
    it('is a no-op returning the current state when re-applying an accepted proposal', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        [
          'proposal-1',
          proposalRow({
            kind: 'entity.patch',
            status: 'accepted',
            applied_at: timestamp,
            payload_json: { entityId: 'character-anna' },
            provenance_json: { appliedEntityId: 'character-anna' },
          }),
        ],
      ]);
      const { repositories } = createRepositoriesMock({ proposals });
      const storyCodex = createStoryCodexServiceMock([storyEntityRow()]);
      const service = createCopilotService(repositories, storyCodex);

      const result = await service.applyProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(result.result).toEqual({ entityId: 'character-anna' });
      expect(storyCodex.updateEntity).not.toHaveBeenCalled();
      expect(storyCodex.createEntity).not.toHaveBeenCalled();
    });

    it('rejects applying a rejected proposal', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        ['proposal-1', proposalRow({ status: 'rejected' })],
      ]);
      const { repositories } = createRepositoriesMock({ proposals });
      const storyCodex = createStoryCodexServiceMock([storyEntityRow()]);
      const service = createCopilotService(repositories, storyCodex);

      await expect(
        service.applyProposal({ projectId: 'story-project-1', proposalId: 'proposal-1' }),
      ).rejects.toThrow('Предложение отклонено.');
    });
  });

  describe('rejectProposal', () => {
    it('transitions a pending proposal to rejected', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        ['proposal-1', proposalRow({ status: 'pending' })],
      ]);
      const { repositories } = createRepositoriesMock({ proposals });
      const storyCodex = createStoryCodexServiceMock([]);
      const service = createCopilotService(repositories, storyCodex);

      const rejected = await service.rejectProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(rejected.status).toBe('rejected');
    });

    it('is idempotent when the proposal is already rejected', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        ['proposal-1', proposalRow({ status: 'rejected' })],
      ]);
      const { repositories, copilotProposalsRepo } = createRepositoriesMock({ proposals });
      const storyCodex = createStoryCodexServiceMock([]);
      const service = createCopilotService(repositories, storyCodex);

      const rejected = await service.rejectProposal({
        projectId: 'story-project-1',
        proposalId: 'proposal-1',
      });

      expect(rejected.status).toBe('rejected');
      expect(copilotProposalsRepo.updateStatus).not.toHaveBeenCalled();
    });

    it('rejects trying to reject an already-accepted proposal', async () => {
      const proposals = new Map<string, CopilotProposalRow>([
        ['proposal-1', proposalRow({ status: 'accepted' })],
      ]);
      const { repositories } = createRepositoriesMock({ proposals });
      const storyCodex = createStoryCodexServiceMock([]);
      const service = createCopilotService(repositories, storyCodex);

      await expect(
        service.rejectProposal({ projectId: 'story-project-1', proposalId: 'proposal-1' }),
      ).rejects.toThrow('уже применено');
    });
  });
});
