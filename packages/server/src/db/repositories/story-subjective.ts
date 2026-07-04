import type { Kysely, Transaction } from 'kysely';
import type {
  StorySubjectiveKind,
  StorySubjectiveProposalStatus,
  StorySubjectiveSource,
} from '@shared/story-subjective';
import {
  resolveStorySubjectiveScope,
  storySubjectiveValueSchema,
} from '@shared/story-subjective';
import { normalizeStorySubjectiveIdentity } from '@shared/story-subjective-identity';
import { createId, nowIso } from '../ids';
import { decodeJson, jsonb } from '../json';
import type {
  InfinityDatabase,
  JsonValue,
  MessageRow,
  StorySubjectiveProposalRow,
  StorySubjectiveStateRow,
} from '../schema';

export type UpsertStorySubjectiveStateInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly holderEntityId: string;
  readonly targetEntityId?: string | null;
  readonly kind: StorySubjectiveKind;
  readonly stateKey: string;
  readonly value: unknown;
  readonly sourceMessageId?: string | null;
  readonly source?: StorySubjectiveSource;
};

export type ListStorySubjectiveStatesForHoldersInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly holderEntityIds: readonly string[];
};

export type ListStoryEntityPerspectiveStatesInput = {
  readonly projectId: string;
  readonly entityId: string;
};

export type CreateStorySubjectiveProposalInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly holderEntityId: string;
  readonly targetEntityId?: string | null;
  readonly kind: StorySubjectiveKind;
  readonly stateKey: string;
  readonly proposedValue: unknown;
  readonly sourceMessageId?: string | null;
  readonly turnRunId?: string | null;
  readonly userMessageId?: string | null;
  readonly assistantMessageId?: string | null;
  readonly source?: StorySubjectiveSource;
  readonly rationale?: string;
};

export type CreateStorySubjectiveProposalForAssistantMessageInput = Omit<
  CreateStorySubjectiveProposalInput,
  'projectId' | 'sessionId'
>;

export type CreateStorySubjectiveProposalsForAssistantMessageInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly assistantMessageId: string;
  readonly proposals: readonly CreateStorySubjectiveProposalForAssistantMessageInput[];
  readonly buildAssistantMetadata: (proposals: readonly StorySubjectiveProposalRow[]) => unknown;
};

export type CreateStorySubjectiveProposalsForAssistantMessageResult = {
  readonly assistantMessage: MessageRow;
  readonly proposals: StorySubjectiveProposalRow[];
};

export type ListPendingStorySubjectiveProposalsInput = {
  readonly projectId: string;
  readonly sessionId: string;
};

export type ResolveStorySubjectiveProposalInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly proposalId: string;
  readonly status: Exclude<StorySubjectiveProposalStatus, 'pending'>;
};

export type ResolveStorySubjectiveProposalAndUpdateAssistantMetadataInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly proposalId: string;
  readonly status: Extract<StorySubjectiveProposalStatus, 'approved' | 'rejected'>;
};

export type ApplyStorySubjectiveProposalAndUpdateAssistantMetadataInput = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly proposalId: string;
};

export type DeleteStorySubjectiveStateInput = {
  readonly projectId: string;
  readonly holderEntityId: string;
  readonly targetEntityId: string;
  readonly kind: StorySubjectiveKind;
  readonly stateKey: string;
};

export type GetStorySubjectiveStateByIdInput = {
  readonly projectId: string;
  readonly stateId: string;
};

export type UpdateStorySubjectiveStateValueByIdInput = {
  readonly projectId: string;
  readonly stateId: string;
  readonly value: unknown;
  readonly source: StorySubjectiveSource;
};

export type DeleteStorySubjectiveStateByIdInput = {
  readonly projectId: string;
  readonly stateId: string;
};

export type DeleteStorySubjectiveProposalsAfterMessageInput = {
  readonly sessionId: string;
  // Якорь — последнее сохраняемое сообщение (обычно ход игрока). Удаляем предложения, привязанные
  // к сообщениям СТРОГО ПОСЛЕ него (выкинутая ветка при регенерации/откате).
  readonly anchorMessageId: string;
};

export type StorySubjectiveRepository = {
  upsertState(input: UpsertStorySubjectiveStateInput): Promise<StorySubjectiveStateRow>;
  deleteState(input: DeleteStorySubjectiveStateInput): Promise<void>;
  getStateById(input: GetStorySubjectiveStateByIdInput): Promise<StorySubjectiveStateRow | null>;
  updateStateValueById(
    input: UpdateStorySubjectiveStateValueByIdInput,
  ): Promise<StorySubjectiveStateRow>;
  deleteStateById(input: DeleteStorySubjectiveStateByIdInput): Promise<void>;
  deleteProposalsForMessagesAfter(
    input: DeleteStorySubjectiveProposalsAfterMessageInput,
  ): Promise<number>;
  listStatesForHolders(
    input: ListStorySubjectiveStatesForHoldersInput,
  ): Promise<StorySubjectiveStateRow[]>;
  listEntityPerspectiveStates(
    input: ListStoryEntityPerspectiveStatesInput,
  ): Promise<StorySubjectiveStateRow[]>;
  createProposal(input: CreateStorySubjectiveProposalInput): Promise<StorySubjectiveProposalRow>;
  createProposalsForAssistantMessage(
    input: CreateStorySubjectiveProposalsForAssistantMessageInput,
  ): Promise<CreateStorySubjectiveProposalsForAssistantMessageResult>;
  listPendingProposals(
    input: ListPendingStorySubjectiveProposalsInput,
  ): Promise<StorySubjectiveProposalRow[]>;
  resolveProposal(input: ResolveStorySubjectiveProposalInput): Promise<StorySubjectiveProposalRow>;
  resolveProposalAndUpdateAssistantMetadata(
    input: ResolveStorySubjectiveProposalAndUpdateAssistantMetadataInput,
  ): Promise<StorySubjectiveProposalRow>;
  applyProposalAndUpdateAssistantMetadata(
    input: ApplyStorySubjectiveProposalAndUpdateAssistantMetadataInput,
  ): Promise<StorySubjectiveProposalRow>;
};

const STATE_COLUMNS = [
  'id',
  'project_id',
  'session_id',
  'scope',
  'holder_entity_id',
  'target_entity_id',
  'target_entity_identity',
  'kind',
  'state_key',
  'value_json',
  'confidence',
  'evidence_json',
  'source_message_id',
  'source',
  'created_at',
  'updated_at',
] as const;

const PROPOSAL_COLUMNS = [
  'id',
  'project_id',
  'session_id',
  'holder_entity_id',
  'target_entity_id',
  'kind',
  'state_key',
  'proposed_value_json',
  'confidence',
  'evidence_json',
  'source_message_id',
  'turn_run_id',
  'user_message_id',
  'assistant_message_id',
  'source',
  'rationale',
  'status',
  'created_at',
  'resolved_at',
] as const;

const MESSAGE_COLUMNS = [
  'id',
  'project_id',
  'session_id',
  'order_index',
  'role',
  'status',
  'content',
  'metadata_json',
  'token_count',
  'created_at',
  'updated_at',
] as const;

type StorySubjectiveExecutor = Kysely<InfinityDatabase> | Transaction<InfinityDatabase>;

export function createStorySubjectiveRepository(
  db: Kysely<InfinityDatabase>,
): StorySubjectiveRepository {
  return {
    async upsertState(input) {
      return upsertStorySubjectiveState(db, input);
    },

    async deleteState(input) {
      // Used by manual GM "hide": removes a specific durable belief (holder→target about an
      // attribute). Scope derives from kind, matching the upsert identity.
      await db
        .deleteFrom('story_subjective_states')
        .where('project_id', '=', input.projectId)
        .where('scope', '=', resolveStorySubjectiveScope(input.kind))
        .where('holder_entity_id', '=', input.holderEntityId)
        .where('target_entity_id', '=', input.targetEntityId)
        .where('kind', '=', input.kind)
        .where('state_key', '=', input.stateKey)
        .execute();
    },

    async getStateById(input) {
      // By-id lookup (unlike deleteState's identity tuple above): the wiki perspective editor
      // edits/deletes ANY durable row surfaced by listEntityPerspectiveStates — including phantoms
      // and extractor-written rows whose state_key is arbitrary — so it must address rows by their
      // primary key, not reconstruct an authoring identity.
      const row = await db
        .selectFrom('story_subjective_states')
        .select(STATE_COLUMNS)
        .where('project_id', '=', input.projectId)
        .where('id', '=', input.stateId)
        .executeTakeFirst();

      return row === undefined ? null : toStateRow(row);
    },

    async updateStateValueById(input) {
      // Whole-value overwrite (mirrors upsertStorySubjectiveState's write shape): the service reads
      // the current row, merges the patch into value, then hands the FULL StorySubjectiveValue back
      // here — so value_json plus the denormalized confidence/evidence_json columns stay consistent
      // with each other, the same invariant the upsert path keeps.
      const value = storySubjectiveValueSchema.parse(input.value);
      const row = await db
        .updateTable('story_subjective_states')
        .set({
          value_json: jsonb(value),
          confidence: value.confidence,
          evidence_json: jsonb(value.evidence),
          source: input.source,
          updated_at: nowIso(),
        })
        .where('project_id', '=', input.projectId)
        .where('id', '=', input.stateId)
        .returning(STATE_COLUMNS)
        .executeTakeFirstOrThrow();

      return toStateRow(row);
    },

    async deleteStateById(input) {
      await db
        .deleteFrom('story_subjective_states')
        .where('project_id', '=', input.projectId)
        .where('id', '=', input.stateId)
        .execute();
    },

    async deleteProposalsForMessagesAfter(input) {
      // При регенерации/откате выкинутая ветка хода удаляется из `messages`, но FK предложений
      // психики — SET NULL, поэтому pending-предложения осиротевали и копились в очереди «Ревью
      // психики» (а при применении впрыскивали психику из несуществующего хода — «странный»
      // результат). Чистим их по сообщениям СТРОГО ПОСЛЕ якоря, пока ссылки ещё целы (до
      // deleteMessagesAfter). Транзакция — атомарность резолва order_index и удаления.
      return db.transaction().execute(async (trx) => {
        const target = await trx
          .selectFrom('messages')
          .select(['order_index'])
          .where('id', '=', input.anchorMessageId)
          .where('session_id', '=', input.sessionId)
          .executeTakeFirst();

        if (target === undefined) {
          return 0;
        }

        const laterMessageIds = trx
          .selectFrom('messages')
          .select('id')
          .where('session_id', '=', input.sessionId)
          .where('order_index', '>', target.order_index);

        const result = await trx
          .deleteFrom('story_subjective_proposals')
          .where('session_id', '=', input.sessionId)
          .where((eb) =>
            eb.or([
              eb('assistant_message_id', 'in', laterMessageIds),
              eb('user_message_id', 'in', laterMessageIds),
              eb('source_message_id', 'in', laterMessageIds),
            ]),
          )
          .executeTakeFirst();

        return Number(result.numDeletedRows);
      });
    },

    async listStatesForHolders(input) {
      const holderEntityIds = [...new Set(input.holderEntityIds)];

      if (holderEntityIds.length === 0) {
        return [];
      }

      const rows = await db
        .selectFrom('story_subjective_states')
        .select(STATE_COLUMNS)
        .where('project_id', '=', input.projectId)
        .where('holder_entity_id', 'in', holderEntityIds)
        // Durable perspective (project scope) is visible across sessions; volatile psyche
        // (session/scene scope) only within the current session.
        .where((eb) =>
          eb.or([
            eb('scope', '=', 'project'),
            eb.and([eb('scope', '<>', 'project'), eb('session_id', '=', input.sessionId)]),
          ]),
        )
        .orderBy('holder_entity_id', 'asc')
        .orderBy('kind', 'asc')
        .orderBy('state_key', 'asc')
        .orderBy('target_entity_identity', 'asc')
        .execute();

      return rows.map(toStateRow);
    },

    async listEntityPerspectiveStates(input) {
      // Durable (project-scope) perspectives only: how others see this entity (target) and how
      // this entity sees others (holder). Session-scoped volatile psyche is not a perspective.
      const rows = await db
        .selectFrom('story_subjective_states')
        .select(STATE_COLUMNS)
        .where('project_id', '=', input.projectId)
        .where('scope', '=', 'project')
        .where((eb) =>
          eb.or([
            eb('holder_entity_id', '=', input.entityId),
            eb('target_entity_id', '=', input.entityId),
          ]),
        )
        .orderBy('holder_entity_id', 'asc')
        .orderBy('target_entity_identity', 'asc')
        .orderBy('kind', 'asc')
        .orderBy('state_key', 'asc')
        .execute();

      return rows.map(toStateRow);
    },

    async createProposal(input) {
      return insertStorySubjectiveProposal(db, input);
    },

    async createProposalsForAssistantMessage(input) {
      return db.transaction().execute(async (trx) => {
        const proposals: StorySubjectiveProposalRow[] = [];

        for (const proposal of input.proposals) {
          proposals.push(
            await insertStorySubjectiveProposal(trx, {
              ...proposal,
              projectId: input.projectId,
              sessionId: input.sessionId,
              assistantMessageId: input.assistantMessageId,
            }),
          );
        }

        const assistantMessage = await updateAssistantMessageMetadata(trx, {
          projectId: input.projectId,
          sessionId: input.sessionId,
          assistantMessageId: input.assistantMessageId,
          metadata: input.buildAssistantMetadata(proposals),
        });

        return { assistantMessage, proposals };
      });
    },

    async listPendingProposals(input) {
      const rows = await db
        .selectFrom('story_subjective_proposals')
        .select(PROPOSAL_COLUMNS)
        .where('project_id', '=', input.projectId)
        .where('session_id', '=', input.sessionId)
        .where('status', '=', 'pending')
        .orderBy('created_at', 'asc')
        .orderBy('id', 'asc')
        .execute();

      return rows.map(toProposalRow);
    },

    async resolveProposal(input) {
      if ((input.status as StorySubjectiveProposalStatus) === 'pending') {
        throw new RangeError('Story subjective proposal resolution requires a terminal status.');
      }

      const row = await db
        .updateTable('story_subjective_proposals')
        .set({
          status: input.status,
          resolved_at: nowIso(),
        })
        .where('project_id', '=', input.projectId)
        .where('session_id', '=', input.sessionId)
        .where('id', '=', input.proposalId)
        .where('status', '=', 'pending')
        .returning(PROPOSAL_COLUMNS)
        .executeTakeFirstOrThrow();

      return toProposalRow(row);
    },

    async resolveProposalAndUpdateAssistantMetadata(input) {
      if ((input.status as StorySubjectiveProposalStatus) === 'pending') {
        throw new RangeError('Story subjective proposal resolution requires a terminal status.');
      }

      if (input.status !== 'approved' && input.status !== 'rejected') {
        throw new RangeError(
          'Story subjective proposal metadata resolution requires approval or rejection.',
        );
      }

      return db.transaction().execute(async (trx) => {
        const resolved = await markPendingProposalResolved(trx, {
          projectId: input.projectId,
          sessionId: input.sessionId,
          proposalId: input.proposalId,
          status: input.status,
        });

        if (resolved.assistant_message_id !== null) {
          await patchAssistantSubjectiveProposalStatus(trx, {
            projectId: input.projectId,
            sessionId: input.sessionId,
            assistantMessageId: resolved.assistant_message_id,
            proposalId: resolved.id,
            status: resolved.status,
          });
        }

        return resolved;
      });
    },

    async applyProposalAndUpdateAssistantMetadata(input) {
      return db.transaction().execute(async (trx) => {
        const proposal = await selectPendingProposalForUpdate(trx, input);

        await upsertStorySubjectiveState(trx, {
          projectId: input.projectId,
          sessionId: input.sessionId,
          holderEntityId: proposal.holder_entity_id,
          targetEntityId: proposal.target_entity_id,
          kind: proposal.kind,
          stateKey: proposal.state_key,
          value: proposal.proposed_value_json,
          sourceMessageId: proposal.source_message_id ?? proposal.assistant_message_id,
          source: proposal.source,
        });

        const resolved = await markPendingProposalResolved(trx, {
          projectId: input.projectId,
          sessionId: input.sessionId,
          proposalId: input.proposalId,
          status: 'applied',
        });

        if (resolved.assistant_message_id !== null) {
          await patchAssistantSubjectiveProposalStatus(trx, {
            projectId: input.projectId,
            sessionId: input.sessionId,
            assistantMessageId: resolved.assistant_message_id,
            proposalId: resolved.id,
            status: resolved.status,
          });
        }

        return resolved;
      });
    },
  };
}

async function upsertStorySubjectiveState(
  db: StorySubjectiveExecutor,
  input: UpsertStorySubjectiveStateInput,
): Promise<StorySubjectiveStateRow> {
  const identity = normalizeStorySubjectiveIdentity(input);
  const scope = resolveStorySubjectiveScope(identity.kind);
  const timestamp = nowIso();
  const value = storySubjectiveValueSchema.parse(input.value);
  const insert = db.insertInto('story_subjective_states').values({
    id: createId(),
    project_id: input.projectId,
    session_id: input.sessionId,
    scope,
    holder_entity_id: input.holderEntityId,
    target_entity_id: identity.targetEntityId,
    kind: identity.kind,
    state_key: identity.stateKey,
    value_json: jsonb(value),
    confidence: value.confidence,
    evidence_json: jsonb(value.evidence),
    source_message_id: input.sourceMessageId ?? null,
    source: input.source ?? 'manual',
    created_at: timestamp,
    updated_at: timestamp,
  });
  // Two partial unique indexes back the scopes: project identity ignores session_id (one
  // opinion per project, provenance session refreshed on update), session identity keeps it.
  const row = await (scope === 'project'
    ? insert.onConflict((oc) =>
        oc
          .columns([
            'project_id',
            'holder_entity_id',
            'kind',
            'state_key',
            'target_entity_identity',
          ])
          .where('scope', '=', 'project')
          .doUpdateSet((eb) => ({
            session_id: eb.ref('excluded.session_id'),
            source_message_id: eb.ref('excluded.source_message_id'),
            source: eb.ref('excluded.source'),
            updated_at: eb.ref('excluded.updated_at'),
            value_json: eb.ref('excluded.value_json'),
            confidence: eb.ref('excluded.confidence'),
            evidence_json: eb.ref('excluded.evidence_json'),
          })),
      )
    : insert.onConflict((oc) =>
        oc
          .columns([
            'project_id',
            'session_id',
            'holder_entity_id',
            'kind',
            'state_key',
            'target_entity_identity',
          ])
          .where('scope', '<>', 'project')
          .doUpdateSet((eb) => ({
            source_message_id: eb.ref('excluded.source_message_id'),
            source: eb.ref('excluded.source'),
            updated_at: eb.ref('excluded.updated_at'),
            value_json: eb.ref('excluded.value_json'),
            confidence: eb.ref('excluded.confidence'),
            evidence_json: eb.ref('excluded.evidence_json'),
          })),
      )
  )
    .returning(STATE_COLUMNS)
    .executeTakeFirstOrThrow();

  return toStateRow(row);
}

async function insertStorySubjectiveProposal(
  db: StorySubjectiveExecutor,
  input: CreateStorySubjectiveProposalInput,
): Promise<StorySubjectiveProposalRow> {
  const identity = normalizeStorySubjectiveIdentity(input);
  const proposedValue = storySubjectiveValueSchema.parse(input.proposedValue);
  const row = await db
    .insertInto('story_subjective_proposals')
    .values({
      id: createId(),
      project_id: input.projectId,
      session_id: input.sessionId,
      holder_entity_id: input.holderEntityId,
      target_entity_id: identity.targetEntityId,
      kind: identity.kind,
      state_key: identity.stateKey,
      proposed_value_json: jsonb(proposedValue),
      confidence: proposedValue.confidence,
      evidence_json: jsonb(proposedValue.evidence),
      source_message_id: input.sourceMessageId ?? null,
      turn_run_id: input.turnRunId ?? null,
      user_message_id: input.userMessageId ?? null,
      assistant_message_id: input.assistantMessageId ?? null,
      source: input.source ?? 'extractor',
      rationale: input.rationale ?? '',
      created_at: nowIso(),
      resolved_at: null,
    })
    .returning(PROPOSAL_COLUMNS)
    .executeTakeFirstOrThrow();

  return toProposalRow(row);
}

async function updateAssistantMessageMetadata(
  db: StorySubjectiveExecutor,
  input: {
    readonly projectId: string;
    readonly sessionId: string;
    readonly assistantMessageId: string;
    readonly metadata: unknown;
  },
): Promise<MessageRow> {
  const timestamp = nowIso();
  const row = await db
    .updateTable('messages')
    .set({
      metadata_json: jsonb(input.metadata),
      updated_at: timestamp,
    })
    .where('id', '=', input.assistantMessageId)
    .where('project_id', '=', input.projectId)
    .where('session_id', '=', input.sessionId)
    .where('role', '=', 'assistant')
    .returning(MESSAGE_COLUMNS)
    .executeTakeFirstOrThrow();

  return row;
}

async function selectPendingProposalForUpdate(
  db: Transaction<InfinityDatabase>,
  input: {
    readonly projectId: string;
    readonly sessionId: string;
    readonly proposalId: string;
  },
): Promise<StorySubjectiveProposalRow> {
  const row = await db
    .selectFrom('story_subjective_proposals')
    .select(PROPOSAL_COLUMNS)
    .where('project_id', '=', input.projectId)
    .where('session_id', '=', input.sessionId)
    .where('id', '=', input.proposalId)
    .where('status', '=', 'pending')
    .forUpdate()
    .executeTakeFirstOrThrow();

  return toProposalRow(row);
}

async function markPendingProposalResolved(
  db: StorySubjectiveExecutor,
  input: {
    readonly projectId: string;
    readonly sessionId: string;
    readonly proposalId: string;
    readonly status: Exclude<StorySubjectiveProposalStatus, 'pending'>;
  },
): Promise<StorySubjectiveProposalRow> {
  const row = await db
    .updateTable('story_subjective_proposals')
    .set({
      status: input.status,
      resolved_at: nowIso(),
    })
    .where('project_id', '=', input.projectId)
    .where('session_id', '=', input.sessionId)
    .where('id', '=', input.proposalId)
    .where('status', '=', 'pending')
    .returning(PROPOSAL_COLUMNS)
    .executeTakeFirstOrThrow();

  return toProposalRow(row);
}

async function patchAssistantSubjectiveProposalStatus(
  db: Transaction<InfinityDatabase>,
  input: {
    readonly projectId: string;
    readonly sessionId: string;
    readonly assistantMessageId: string;
    readonly proposalId: string;
    readonly status: StorySubjectiveProposalStatus;
  },
): Promise<MessageRow> {
  const message = await db
    .selectFrom('messages')
    .select(MESSAGE_COLUMNS)
    .where('id', '=', input.assistantMessageId)
    .where('project_id', '=', input.projectId)
    .where('session_id', '=', input.sessionId)
    .where('role', '=', 'assistant')
    .forUpdate()
    .executeTakeFirstOrThrow();

  return updateAssistantMessageMetadata(db, {
    projectId: input.projectId,
    sessionId: input.sessionId,
    assistantMessageId: input.assistantMessageId,
    metadata: patchSubjectiveProposalStatusInMetadata(
      decodeJson<JsonValue>(message.metadata_json),
      input.proposalId,
      input.status,
    ),
  });
}

function patchSubjectiveProposalStatusInMetadata(
  metadata: JsonValue,
  proposalId: string,
  status: StorySubjectiveProposalStatus,
): JsonValue {
  if (!isJsonRecord(metadata)) {
    return metadata;
  }

  const story = metadata.story;

  if (!isJsonRecord(story)) {
    return metadata;
  }

  const subjectiveProposals = story.subjectiveProposals;

  if (!isJsonRecord(subjectiveProposals) || !Array.isArray(subjectiveProposals.items)) {
    return metadata;
  }

  return {
    ...metadata,
    story: {
      ...story,
      subjectiveProposals: {
        ...subjectiveProposals,
        items: subjectiveProposals.items.map((item) => {
          if (!isJsonRecord(item) || item.id !== proposalId) {
            return item;
          }

          return {
            ...item,
            status,
          };
        }),
      },
    },
  };
}

function toStateRow(row: StorySubjectiveStateRow): StorySubjectiveStateRow {
  return {
    ...row,
    value_json: decodeJson<JsonValue>(row.value_json),
    evidence_json: decodeJson<JsonValue>(row.evidence_json),
  };
}

function toProposalRow(row: StorySubjectiveProposalRow): StorySubjectiveProposalRow {
  return {
    ...row,
    proposed_value_json: decodeJson<JsonValue>(row.proposed_value_json),
    evidence_json: decodeJson<JsonValue>(row.evidence_json),
  };
}

function isJsonRecord(
  value: JsonValue | undefined,
): value is { readonly [key: string]: JsonValue } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
