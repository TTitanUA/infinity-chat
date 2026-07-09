import type { IpcRequest, IpcResponse } from '@infinity/shared/ipc';
import type { RpcClient } from './client';

export type DoctorCheck = {
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
};

export type DoctorReport = {
  readonly ok: boolean;
  readonly checks: readonly DoctorCheck[];
  readonly hint?: string;
};

/**
 * Config-health check for a project (or the global default selection when no
 * `projectId` is given): reachability, reranker/embedding/chat model presence,
 * and at least one enabled provider. Mirrors what the Setup wizard verifies,
 * but read-only and scriptable.
 */
export async function doctor(
  client: RpcClient,
  args: { projectId?: string } = {},
): Promise<DoctorReport> {
  const checks: DoctorCheck[] = [];
  let hint: string | undefined;

  const health = await client.rpc('health:get');
  checks.push({
    name: 'server',
    ok: health.overall !== 'error',
    detail: `overall=${health.overall}, db=${health.database.status}, qdrant=${health.qdrant.status}`,
  });

  const selection =
    args.projectId === undefined
      ? await client.rpc('models:getDefaultSelection')
      : await client.rpc('projects:getConfiguration', { projectId: args.projectId });

  const providerId = selection.providerId;
  const chatModelId = selection.chatModelId;
  const embeddingModelId = selection.embeddingModelId;
  const rerankerModelId = selection.rerankerModelId;

  checks.push({
    name: 'provider',
    ok: providerId !== null,
    detail: providerId === null ? 'провайдер не выбран' : `providerId=${providerId}`,
  });

  checks.push({
    name: 'chatModel',
    ok: chatModelId !== null,
    detail: chatModelId === null ? 'чат-модель не выбрана' : `chatModelId=${chatModelId}`,
  });

  checks.push({
    name: 'embeddingModel',
    ok: embeddingModelId !== null,
    detail: embeddingModelId === null ? 'embedding-модель не выбрана' : `embeddingModelId=${embeddingModelId}`,
  });

  checks.push({
    name: 'rerankerModel',
    ok: rerankerModelId !== null,
    detail: rerankerModelId === null ? 'reranker-модель не выбрана' : `rerankerModelId=${rerankerModelId}`,
  });

  const providers = await client.rpc('providers:list');
  const hasEnabledProvider = providers.some((provider) => provider.enabled);
  checks.push({
    name: 'enabledProvider',
    ok: hasEnabledProvider,
    detail: hasEnabledProvider
      ? `${providers.filter((provider) => provider.enabled).length} провайдер(ов) включено`
      : 'нет включённых провайдеров',
  });

  const failing = checks.filter((check) => !check.ok);
  if (failing.length > 0) {
    hint =
      args.projectId === undefined
        ? 'Настрой модели по умолчанию через models:setDefaultSelection (см. "story rpc models:setDefaultSelection").'
        : `Обнови конфигурацию проекта: story rpc projects:updateConfiguration @patch.json (projectId=${args.projectId}).`;
  }

  return { ok: failing.length === 0, checks, ...(hint === undefined ? {} : { hint }) };
}

export type ProjectNewArgs = {
  readonly title: string;
  readonly template?: string;
};

export type ProjectNewResult = {
  readonly project: IpcResponse<'projects:createStory'>['project'];
};

/** Creates a story project and applies the (currently sole) `slice-of-life` template. */
export async function projectNew(client: RpcClient, args: ProjectNewArgs): Promise<ProjectNewResult> {
  const created = await client.rpc('projects:createStory', { title: args.title });

  const templateId = (args.template ?? 'slice-of-life') as IpcRequest<'projects:selectStoryTemplate'>['templateId'];
  const project = await client.rpc('projects:selectStoryTemplate', {
    projectId: created.project.id,
    templateId,
  });

  return { project };
}

export type CharAddArgs = {
  readonly projectId: string;
  readonly name: string;
  readonly role?: string;
  readonly personality?: string;
  readonly secret?: string;
};

/**
 * Creates a `character` codex entity. Attribute keys follow the seeded profile
 * fields (`packages/server/src/story/story-profile-field-seeds-character.ts`):
 * `attributes.name`/`role`/`personality` are the canonical keys. There is no
 * dedicated "secret" field in the seed set — `secret` is stored under a plain
 * `secret` attribute key and marked `private` via `attributeVisibility`, the same
 * mechanism the seeded private fields (`personality`, `goals`, `fears`) use.
 */
export async function charAdd(client: RpcClient, args: CharAddArgs) {
  const attributes: Record<string, unknown> = { name: args.name };
  if (args.role !== undefined) {
    attributes.role = args.role;
  }
  if (args.personality !== undefined) {
    attributes.personality = args.personality;
  }
  if (args.secret !== undefined) {
    attributes.secret = args.secret;
  }

  const attributeVisibility: Record<string, 'public' | 'private'> = {};
  if (args.secret !== undefined) {
    attributeVisibility.secret = 'private';
  }

  return client.rpc('storyCodex:createEntity', {
    projectId: args.projectId,
    kindId: 'character',
    label: args.name,
    attributes,
    ...(Object.keys(attributeVisibility).length > 0 ? { attributeVisibility } : {}),
  });
}

export type RelAddArgs = {
  readonly projectId: string;
  readonly from: string;
  readonly to: string;
  readonly type: string;
  readonly secret?: boolean;
};

/**
 * Creates a one-sided (holder = `from`) relation. `reachJson` follows the
 * knowledge-reach model (`packages/shared/src/story-codex.ts`): `{ all: true }`
 * (world-known/canon) by default, or `{ all: false, holders: [from] }` when
 * `--secret` is passed (only the holder knows).
 */
export async function relAdd(client: RpcClient, args: RelAddArgs) {
  return client.rpc('storyCodex:createRelation', {
    projectId: args.projectId,
    sourceEntityId: args.from,
    targetEntityId: args.to,
    relationType: args.type,
    reachJson: args.secret === true ? { all: false, holders: [args.from] } : { all: true, holders: [] },
  });
}

export type SceneNewArgs = {
  readonly projectId: string;
  readonly title: string;
  readonly present: readonly string[];
  readonly location?: string;
  readonly opening?: string;
  readonly maxReactors?: number;
};

/**
 * Fix 1 (00plans/story-fixes-plan.md): резолв ссылки на сущность (имя/refSlug/id) в entity-id по
 * директории кодекса. Локальная модель и человек в CLI называют участников/локацию ПО ИМЕНИ, а сервер
 * валидирует preparation.participants / actors[].entityId / locationEntityId как id сущностей — без
 * резолва первый же ход падает «Unknown story entity id». Порядок матчинга от точного к мягкому,
 * как в resolveCopilotEntityRef на серверном (соавторском) слое.
 */
function resolveSceneEntityId(
  entities: IpcResponse<'storyCodex:listEntities'>,
  ref: string,
): string | null {
  const normalized = ref.trim();

  if (normalized.length === 0) {
    return null;
  }

  const lower = normalized.toLocaleLowerCase('ru');

  return (
    entities.find((entity) => entity.id === normalized)?.id ??
    entities.find((entity) => entity.refSlug === normalized)?.id ??
    entities.find((entity) => entity.label.trim().toLocaleLowerCase('ru') === lower)?.id ??
    entities.find((entity) => (entity.name ?? '').trim().toLocaleLowerCase('ru') === lower)?.id ??
    null
  );
}

/**
 * Creates a scene (draft preparation with participants/actors) and immediately
 * confirms it (`storyScenes:confirmPreparation` requires location + at least one
 * participant + opening situation to already be set — see
 * `addConfirmedPreparationIssues` in `packages/shared/src/story-scene-settings.ts`).
 * Returns the confirmed session; `session.id` is the `sessionId` for `play`.
 *
 * Fix 1: `--present`/`--location` приходят ИМЕНАМИ — резолвим их в entity-id перед `create`, иначе
 * сцена «выглядит» готовой, но первый ход падает валидацией id.
 */
export async function sceneNew(client: RpcClient, args: SceneNewArgs) {
  const entities = await client.rpc('storyCodex:listEntities', { projectId: args.projectId });
  const resolveOrThrow = (ref: string, field: string): string => {
    const id = resolveSceneEntityId(entities, ref);

    if (id === null) {
      throw new Error(
        `Не удалось сопоставить ${field} «${ref}» с сущностью проекта. Проверь имя/refSlug (учитывается регистр значений, но не языка).`,
      );
    }

    return id;
  };

  const participantIds = args.present.map((ref) => resolveOrThrow(ref, 'участника'));
  const trimmedLocation = args.location?.trim() ?? '';
  const locationEntityId =
    trimmedLocation.length === 0 ? undefined : resolveOrThrow(trimmedLocation, 'локацию');

  const created = await client.rpc('storyScenes:create', {
    projectId: args.projectId,
    title: args.title,
    preparation: {
      location: args.location ?? '',
      ...(locationEntityId === undefined ? {} : { locationEntityId }),
      participants: participantIds,
      actors: participantIds.map((entityId) => ({
        entityId,
        controller: 'ai-personal' as const,
      })),
      openingSituation: args.opening ?? '',
      ...(args.maxReactors === undefined
        ? {}
        : { sceneDirection: { maxReactors: args.maxReactors } }),
    },
  });

  return client.rpc('storyScenes:confirmPreparation', { sessionId: created.id });
}

export type PlayArgs = {
  readonly projectId: string;
  readonly sessionId: string;
  readonly text: string;
};

export type PlayResult = {
  readonly proseText: string;
  readonly reactors: readonly string[];
  readonly promptSizes: Readonly<Record<string, number>>;
  readonly assistantMessageId: string;
  readonly trace: IpcResponse<'messageTraces:get'>;
};

/**
 * Sends one story turn and gets the message trace back in the same JSON
 * response (`storyRuntime:playTurnSync` — non-streaming; the server persists
 * the trace synchronously before the turn resolves, so there is no race).
 * Reactors/prompt sizes are read out of the trace graph nodes (`format.ts`
 * renders the same data), but the raw trace is also returned in case a caller
 * needs fields this flow doesn't surface yet.
 */
export async function play(client: RpcClient, args: PlayArgs): Promise<PlayResult> {
  const { result, trace } = await client.rpc('storyRuntime:playTurnSync', {
    projectId: args.projectId,
    sessionId: args.sessionId,
    content: args.text,
  });

  const { reactors, promptSizes } = extractReactorsAndPromptSizes(trace);

  return {
    proseText: result.assistantMessage.content,
    reactors,
    promptSizes,
    assistantMessageId: result.assistantMessage.id,
    trace,
  };
}

export type TraceArgs = {
  readonly sessionId: string;
  readonly assistantMessageId: string;
};

/** Fetches the message trace for a given assistant message (for `format.ts`). */
export async function trace(client: RpcClient, args: TraceArgs) {
  return client.rpc('messageTraces:get', {
    sessionId: args.sessionId,
    assistantMessageId: args.assistantMessageId,
  });
}

type TraceNode = NonNullable<IpcResponse<'messageTraces:get'>>['graph']['nodes'][number];

const NPC_AGENT_TITLE_PREFIX = 'НПС-агент: ';

/**
 * Clean NPC name for a `storyNpcAgent` node. The canonical source is
 * `details.label` (see `story-runtime-narrator-trace.ts`, which builds the node);
 * we fall back to stripping the `"НПС-агент: "` prefix off `title`, then to the
 * raw `title`.
 */
export function npcNodeLabel(node: TraceNode): string {
  const details = node.details;
  if (typeof details === 'object' && details !== null && !Array.isArray(details)) {
    const label = (details as Record<string, unknown>).label;
    if (typeof label === 'string' && label.length > 0) {
      return label;
    }
  }

  if (node.title.startsWith(NPC_AGENT_TITLE_PREFIX)) {
    return node.title.slice(NPC_AGENT_TITLE_PREFIX.length);
  }

  return node.title;
}

/**
 * Prompt size (chars) an NPC agent actually saw this turn:
 * `payload.input.systemPrompt.length + payload.input.userPrompt.length`. Both
 * fields are nullable and `payload` itself is optional (`jsonValueSchema`), so
 * this returns `null` (skip) whenever the payload/input isn't present rather than
 * throwing. Matches the real node shape produced by the server-side trace builder.
 */
export function npcPromptChars(node: TraceNode): number | null {
  const payload = node.payload;
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return null;
  }

  const input = (payload as Record<string, unknown>).input;
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return null;
  }

  const record = input as Record<string, unknown>;
  const systemPrompt = typeof record.systemPrompt === 'string' ? record.systemPrompt.length : 0;
  const userPrompt = typeof record.userPrompt === 'string' ? record.userPrompt.length : 0;

  if (systemPrompt === 0 && userPrompt === 0) {
    return null;
  }

  return systemPrompt + userPrompt;
}

/**
 * Pulls reactor NPC labels and per-NPC prompt sizes (chars) out of a trace graph.
 * Reactors are the `storyNpcAgent` nodes (one per reacting NPC); both `reactors`
 * and `promptSizes` are keyed by the clean NPC name (`details.label`). Prompt size
 * comes from `payload.input.systemPrompt/userPrompt` lengths. Best-effort: NPCs
 * whose payload is absent are still listed as reactors but omitted from
 * `promptSizes` rather than throwing.
 */
function extractReactorsAndPromptSizes(trace: IpcResponse<'messageTraces:get'>): {
  reactors: string[];
  promptSizes: Record<string, number>;
} {
  const reactors: string[] = [];
  const promptSizes: Record<string, number> = {};

  if (trace === null) {
    return { reactors, promptSizes };
  }

  for (const node of trace.graph.nodes) {
    if (node.kind !== 'storyNpcAgent') {
      continue;
    }

    const label = npcNodeLabel(node);
    reactors.push(label);

    const promptChars = npcPromptChars(node);
    if (promptChars !== null) {
      promptSizes[label] = promptChars;
    }
  }

  return { reactors, promptSizes };
}
