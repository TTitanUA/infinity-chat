import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { CopilotProposalRow, JsonValue, SessionRow } from '@main/db/schema';
import type { StoryCodexService } from './story-codex-service';
import { ipcContracts, type IpcRequest, type IpcResponse } from '@shared/ipc';
import {
  buildCopilotThreadSettings,
  copilotEntityCreatePayloadSchema,
  copilotEntityPatchPayloadSchema,
  copilotProposalPayloadSchema,
  copilotProposalProvenanceSchema,
  isCopilotThreadSession,
  type CopilotProposalDto,
  type CopilotThreadDto,
  type CopilotThreadSettings,
} from '@shared/story-copilot';

// Соавтор Ф4 (хранение, без LLM): тред = существующая session (settings_json.kind =
// 'copilot-thread'); предложения — типизированные payload'ы, применяемые СЕРВЕРНЫМИ кодекс-
// сервисами (storyCodex.createEntity/updateEntity/createRelation), не клиентскими патчами.
// Диспетчер, LLM-ход треда и LLM-сводки — Ф5, здесь их нет.

export type CopilotService = {
  createThread(input: IpcRequest<'copilot:createThread'>): Promise<IpcResponse<'copilot:createThread'>>;
  listThreads(input: IpcRequest<'copilot:listThreads'>): Promise<IpcResponse<'copilot:listThreads'>>;
  closeThread(input: IpcRequest<'copilot:closeThread'>): Promise<IpcResponse<'copilot:closeThread'>>;
  createProposal(
    input: IpcRequest<'copilot:createProposal'>,
  ): Promise<IpcResponse<'copilot:createProposal'>>;
  listProposals(
    input: IpcRequest<'copilot:listProposals'>,
  ): Promise<IpcResponse<'copilot:listProposals'>>;
  applyProposal(
    input: IpcRequest<'copilot:applyProposal'>,
  ): Promise<IpcResponse<'copilot:applyProposal'>>;
  rejectProposal(
    input: IpcRequest<'copilot:rejectProposal'>,
  ): Promise<IpcResponse<'copilot:rejectProposal'>>;
};

export function createCopilotService(
  repositories: Repositories,
  storyCodex: StoryCodexService,
): CopilotService {
  return {
    async createThread(input) {
      const parsed = ipcContracts['copilot:createThread'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      const title = parsed.title ?? defaultThreadTitle();
      const settings = buildCopilotThreadSettings(
        parsed.scope === undefined ? {} : { scope: parsed.scope },
      );
      const session = await repositories.sessions.createSession({
        projectId: parsed.projectId,
        title,
        settings,
      });

      return mapCopilotThread(session, 0);
    },

    async listThreads(input) {
      const parsed = ipcContracts['copilot:listThreads'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      const sessions = await repositories.sessions.listSessions(parsed.projectId);
      const threadSessions = sessions.filter((session) =>
        isCopilotThreadSession(decodeJson<unknown>(session.settings_json)),
      );
      const pendingCounts = await repositories.copilotProposals.countPendingByThread(
        threadSessions.map((session) => session.id),
      );

      return threadSessions.map((session) =>
        mapCopilotThread(session, pendingCounts.get(session.id) ?? 0),
      );
    },

    async closeThread(input) {
      const parsed = ipcContracts['copilot:closeThread'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      const session = await requireCopilotThread(
        repositories,
        parsed.projectId,
        parsed.threadSessionId,
      );
      const threadSettings = parseCopilotThreadSettings(session);
      const proposals = await repositories.copilotProposals.listByThread(session.id);
      const closedSummary = buildClosedThreadSummary(proposals);
      const updated = await repositories.sessions.updateSession({
        id: session.id,
        status: 'archived',
        settings: { ...threadSettings, closedSummary },
      });

      return mapCopilotThread(updated, 0);
    },

    async createProposal(input) {
      const parsed = ipcContracts['copilot:createProposal'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);
      await requireCopilotThread(repositories, parsed.projectId, parsed.threadSessionId);

      // Доменная строгость payload↔kind — IPC-контракт валидирует только транспортную форму
      // (jsonValueSchema); здесь — точная схема по конкретному kind (discriminated union).
      const validated = copilotProposalPayloadSchema.parse({
        kind: parsed.kind,
        payload: parsed.payload,
      });

      const row = await repositories.copilotProposals.create({
        projectId: parsed.projectId,
        threadSessionId: parsed.threadSessionId,
        kind: validated.kind,
        payload: validated.payload,
        provenance: copilotProposalProvenanceSchema.parse(parsed.provenance ?? {}),
      });

      return mapCopilotProposal(row);
    },

    async listProposals(input) {
      const parsed = ipcContracts['copilot:listProposals'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      const rows = await repositories.copilotProposals.listByProject({
        projectId: parsed.projectId,
        ...(parsed.threadSessionId === undefined ? {} : { threadSessionId: parsed.threadSessionId }),
        ...(parsed.status === undefined ? {} : { status: parsed.status }),
      });

      return rows.map(mapCopilotProposal);
    },

    async applyProposal(input) {
      const parsed = ipcContracts['copilot:applyProposal'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      const row = await requireCopilotProposal(repositories, parsed.projectId, parsed.proposalId);

      if (row.status === 'rejected') {
        throw new RangeError('Предложение отклонено.');
      }

      if (row.status === 'accepted') {
        // Идемпотентность: повторный apply уже принятого предложения — no-op, возвращаем текущее
        // состояние без повторного обращения к кодекс-сервисам.
        const entityId = readAppliedEntityId(row);

        return { proposal: mapCopilotProposal(row), result: { entityId } };
      }

      try {
        const entityId = await applyPendingProposal(repositories, storyCodex, row);
        const applied = await repositories.copilotProposals.updateStatus({
          id: row.id,
          status: 'accepted',
          appliedAt: new Date().toISOString(),
          error: null,
          // appliedEntityId живёт в provenance (не отдельной колонкой) — читает его повторный
          // idempotent apply ниже (readAppliedEntityId), не трогая уже применённые записи заново.
          provenance: { ...decodeJson<Record<string, JsonValue>>(row.provenance_json), appliedEntityId: entityId },
        });

        return { proposal: mapCopilotProposal(applied), result: { entityId } };
      } catch (error) {
        // Ошибка применения: статус ОСТАЁТСЯ pending (не accepted, не отдельный error-статус —
        // модель статусов Ф4 всего три значения), причина пишется в error для диагностики.
        await repositories.copilotProposals.updateStatus({
          id: row.id,
          status: 'pending',
          error: error instanceof Error ? error.message : String(error),
        });

        throw error;
      }
    },

    async rejectProposal(input) {
      const parsed = ipcContracts['copilot:rejectProposal'].input.parse(input);
      await requireStoryProject(repositories, parsed.projectId);

      const row = await requireCopilotProposal(repositories, parsed.projectId, parsed.proposalId);

      if (row.status === 'accepted') {
        throw new RangeError('Предложение уже применено, отклонить нельзя.');
      }

      if (row.status === 'rejected') {
        return mapCopilotProposal(row);
      }

      const rejected = await repositories.copilotProposals.updateStatus({
        id: row.id,
        status: 'rejected',
      });

      return mapCopilotProposal(rejected);
    },
  };
}

async function applyPendingProposal(
  repositories: Repositories,
  storyCodex: StoryCodexService,
  row: CopilotProposalRow,
): Promise<string> {
  const payload = decodeJson<unknown>(row.payload_json);

  if (row.kind === 'entity.patch') {
    return applyEntityPatchProposal(repositories, storyCodex, row.project_id, payload);
  }

  if (row.kind === 'entity.create') {
    return applyEntityCreateProposal(repositories, storyCodex, row.project_id, payload);
  }

  throw new RangeError(`Неизвестный тип предложения: ${row.kind}.`);
}

async function applyEntityPatchProposal(
  repositories: Repositories,
  storyCodex: StoryCodexService,
  projectId: string,
  rawPayload: unknown,
): Promise<string> {
  const patch = copilotEntityPatchPayloadSchema.parse(rawPayload);
  const entities = await repositories.storyCodex.listEntities({
    projectId,
    includeArchived: true,
  });
  const current = entities.find((entity) => entity.id === patch.entityId);

  if (current === undefined) {
    throw new RangeError(`Сущность недоступна: ${patch.entityId}.`);
  }

  // storyCodex:updateEntity ЗАМЕНЯЕТ attributes/attributeVisibility целиком (репозиторий не
  // мержит — jsonb(input.attributes) переписывает колонку), поэтому мерж с текущим состоянием
  // делаем здесь: ключи, отсутствующие в патче, должны остаться как есть.
  const currentAttributes = asStringRecord(decodeJson<JsonValue>(current.attributes_json));
  const currentVisibility = asVisibilityRecord(
    decodeJson<JsonValue>(current.attribute_visibility_json),
  );
  const mergedAttributes =
    patch.attributes === undefined
      ? undefined
      : { ...currentAttributes, ...patch.attributes };
  const mergedVisibility =
    patch.attributeVisibility === undefined
      ? undefined
      : { ...currentVisibility, ...patch.attributeVisibility };

  const updated = await storyCodex.updateEntity({
    projectId,
    id: patch.entityId,
    ...(patch.summary === undefined ? {} : { summary: patch.summary }),
    ...(patch.visibility === undefined ? {} : { visibility: patch.visibility }),
    ...(mergedAttributes === undefined ? {} : { attributes: mergedAttributes }),
    ...(mergedVisibility === undefined ? {} : { attributeVisibility: mergedVisibility }),
  });

  return updated.id;
}

async function applyEntityCreateProposal(
  repositories: Repositories,
  storyCodex: StoryCodexService,
  projectId: string,
  rawPayload: unknown,
): Promise<string> {
  const create = copilotEntityCreatePayloadSchema.parse(rawPayload);
  const relations = create.relations ?? [];

  if (relations.length > 0) {
    // Fail-loud ДО каких-либо записей: если хоть одна цель связи не существует/не активна,
    // предложение не применяется вообще (ни сущность, ни связи не создаются).
    const entities = await repositories.storyCodex.listEntities({ projectId, includeArchived: true });
    const activeIds = new Set(
      entities.filter((entity) => entity.status === 'active').map((entity) => entity.id),
    );
    const missing = relations.find((relation) => !activeIds.has(relation.targetEntityId));

    if (missing !== undefined) {
      throw new RangeError(`Целевая сущность связи недоступна: ${missing.targetEntityId}.`);
    }
  }

  const entity = await storyCodex.createEntity({
    projectId,
    kindId: create.kindId,
    label: create.label ?? create.name,
    summary: create.summary ?? '',
    // name всегда из верхнеуровневого поля — не даём attributes.name (если авторский слой его
    // всё же прислал) молча разойтись с обязательным create.name.
    attributes: { ...create.attributes, name: create.name },
  });

  for (const relation of relations) {
    await storyCodex.createRelation({
      projectId,
      sourceEntityId: entity.id,
      targetEntityId: relation.targetEntityId,
      relationType: relation.relationType,
    });
  }

  return entity.id;
}

function asStringRecord(value: JsonValue): Record<string, string> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  const result: Record<string, string> = {};

  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'string') {
      result[key] = entry;
    }
  }

  return result;
}

function asVisibilityRecord(value: JsonValue): Record<string, 'public' | 'private'> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  const result: Record<string, 'public' | 'private'> = {};

  for (const [key, entry] of Object.entries(value)) {
    if (entry === 'public' || entry === 'private') {
      result[key] = entry;
    }
  }

  return result;
}

function readAppliedEntityId(row: CopilotProposalRow): string {
  const provenance = decodeJson<unknown>(row.provenance_json);
  const appliedEntityId =
    provenance !== null && typeof provenance === 'object' && !Array.isArray(provenance)
      ? (provenance as Record<string, unknown>).appliedEntityId
      : undefined;

  if (typeof appliedEntityId === 'string') {
    return appliedEntityId;
  }

  // entity.patch не создаёт новую сущность — entityId уже известен из самого payload'а, даже если
  // appliedEntityId почему-то не был записан (напр. запись из-до этого изменения).
  if (row.kind === 'entity.patch') {
    return copilotEntityPatchPayloadSchema.parse(decodeJson<unknown>(row.payload_json)).entityId;
  }

  throw new RangeError(
    `У принятого предложения ${row.id} не найден appliedEntityId в provenance.`,
  );
}

function defaultThreadTitle(): string {
  const date = new Date().toLocaleDateString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  return `Тред соавтора от ${date}`;
}

function parseCopilotThreadSettings(session: SessionRow): CopilotThreadSettings {
  const settings = decodeJson<unknown>(session.settings_json);

  if (!isCopilotThreadSession(settings)) {
    throw new RangeError(`Сессия не является тредом соавтора: ${session.id}.`);
  }

  return settings;
}

function buildClosedThreadSummary(proposals: readonly CopilotProposalRow[]): string {
  const applied = proposals.filter((proposal) => proposal.status === 'accepted');

  if (applied.length === 0) {
    return 'Тред закрыт без применённых изменений.';
  }

  const labels = applied.map((proposal) => describeProposalForSummary(proposal));

  return `Применено ${applied.length} ${pluralizeProposals(applied.length)}: ${labels.join('; ')}.`;
}

function pluralizeProposals(count: number): string {
  const mod100 = count % 100;
  const mod10 = count % 10;

  if (mod100 >= 11 && mod100 <= 14) {
    return 'предложений';
  }

  if (mod10 === 1) {
    return 'предложение';
  }

  return mod10 >= 2 && mod10 <= 4 ? 'предложения' : 'предложений';
}

function describeProposalForSummary(proposal: CopilotProposalRow): string {
  const payload = decodeJson<unknown>(proposal.payload_json);

  if (proposal.kind === 'entity.patch') {
    const parsed = copilotEntityPatchPayloadSchema.safeParse(payload);

    return parsed.success
      ? `правка сущности ${parsed.data.entityId}`
      : 'правка сущности';
  }

  if (proposal.kind === 'entity.create') {
    const parsed = copilotEntityCreatePayloadSchema.safeParse(payload);

    return parsed.success ? `создание «${parsed.data.name}»` : 'создание сущности';
  }

  return proposal.kind;
}

function mapCopilotThread(session: SessionRow, pendingProposalCount: number): CopilotThreadDto {
  const settings = decodeJson<unknown>(session.settings_json);
  const parsed = isCopilotThreadSession(settings) ? settings : null;

  return {
    id: session.id,
    title: session.title,
    status: session.status,
    scope: parsed?.scope ?? null,
    closedSummary: parsed?.closedSummary ?? null,
    createdAt: timestampToIso(session.created_at),
    pendingProposalCount,
  };
}

function mapCopilotProposal(row: CopilotProposalRow): CopilotProposalDto {
  return {
    id: row.id,
    projectId: row.project_id,
    threadSessionId: row.thread_session_id,
    messageId: row.message_id,
    kind: row.kind as CopilotProposalDto['kind'],
    payload: decodeJson<JsonValue>(row.payload_json),
    status: row.status,
    provenance: decodeJson<JsonValue>(row.provenance_json),
    appliedAt: row.applied_at === null ? null : timestampToIso(row.applied_at),
    error: row.error,
    createdAt: timestampToIso(row.created_at),
    updatedAt: timestampToIso(row.updated_at),
  };
}

function timestampToIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

async function requireStoryProject(repositories: Repositories, projectId: string): Promise<void> {
  const project = await repositories.projects.getProject(projectId);

  if (!project) {
    throw new RangeError('Проект недоступен.');
  }

  if (project.type !== 'interactive-story') {
    throw new RangeError('Проект не является интерактивной историей.');
  }
}

async function requireCopilotThread(
  repositories: Repositories,
  projectId: string,
  threadSessionId: string,
): Promise<SessionRow> {
  const session = await repositories.sessions.getSession(threadSessionId);

  if (session === null || session.project_id !== projectId) {
    throw new RangeError(`Тред соавтора недоступен: ${threadSessionId}.`);
  }

  if (!isCopilotThreadSession(decodeJson<unknown>(session.settings_json))) {
    throw new RangeError(`Сессия не является тредом соавтора: ${threadSessionId}.`);
  }

  return session;
}

async function requireCopilotProposal(
  repositories: Repositories,
  projectId: string,
  proposalId: string,
): Promise<CopilotProposalRow> {
  const row = await repositories.copilotProposals.getById(proposalId);

  if (row === null || row.project_id !== projectId) {
    throw new RangeError(`Предложение недоступно: ${proposalId}.`);
  }

  return row;
}
