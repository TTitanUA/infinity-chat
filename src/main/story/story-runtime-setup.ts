import { resolveRuntimeChatModel } from '@main/chat/runtime-model-selection';
import {
  createEstimatedTokenizerRuntime,
  type TokenCountResult,
  type TokenizerProfile,
  type TokenizerRuntime,
} from '@main/chat/tokenizer-runtime';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { ProjectRow, ProviderModelRow, SessionRow, StoryEntityRow } from '@main/db/schema';
import { tokenizerProfileSchema } from '@shared/ipc';
import { readStoryEntityNameAttribute } from '@shared/story-entity-refs';
import {
  validatePreparedStoryScene,
  validateStorySceneContext,
  type StoryRuntimeEntityRef,
} from './story-runtime-context';

export type StoryRuntimeResponsePlan = {
  readonly modelSelection: NonNullable<Awaited<ReturnType<typeof resolveRuntimeChatModel>>>;
};

export async function loadStorySceneContext(
  repositories: Repositories,
  input: {
    readonly projectId: string;
    readonly sessionId: string;
  },
): Promise<{ readonly project: ProjectRow; readonly session: SessionRow }> {
  const project = await repositories.projects.getProject(input.projectId);
  const session = await repositories.sessions.getSession(input.sessionId);

  if (!project || !session || session.project_id !== project.id) {
    throw new RangeError('Проект или сессия недоступны.');
  }

  validateStorySceneContext({ project, session });

  return { project, session };
}

export async function loadPreparedStoryScene(
  repositories: Repositories,
  input: {
    readonly projectId: string;
    readonly sessionId: string;
  },
): Promise<{ readonly project: ProjectRow; readonly session: SessionRow }> {
  const project = await repositories.projects.getProject(input.projectId);
  const session = await repositories.sessions.getSession(input.sessionId);

  if (!project || !session || session.project_id !== project.id) {
    throw new RangeError('Проект или сессия недоступны.');
  }

  validatePreparedStoryScene({ project, session });

  return { project, session };
}

export async function resolveStoryResponsePlan(
  repositories: Repositories,
  project: ProjectRow,
  session: SessionRow,
): Promise<StoryRuntimeResponsePlan> {
  const modelSelection = await resolveRuntimeChatModel({ repositories, project, session });

  if (!modelSelection) {
    throw new RangeError('Для проекта не выбрана модель чата.');
  }

  return { modelSelection };
}

export async function loadProjectStoryEntities(
  repositories: Repositories,
  project: ProjectRow,
): Promise<StoryEntityRow[]> {
  return repositories.storyCodex.listEntities({ projectId: project.id });
}

export function mapStoryEntityRefs(rows: readonly StoryEntityRow[]): StoryRuntimeEntityRef[] {
  return rows.map(mapStoryEntityRef);
}

function mapStoryEntityRef(row: StoryEntityRow): StoryRuntimeEntityRef {
  const refSlug = row.ref_slug.trim();
  const name = readStoryEntityName(row);

  if (refSlug.length === 0) {
    throw new RangeError(`Story entity is missing ref_slug: ${row.id}.`);
  }

  return {
    id: row.id,
    kindId: row.kind_id,
    label: row.label,
    ...(name === null ? {} : { name }),
    refSlug,
  };
}

function readStoryEntityName(row: StoryEntityRow): string | null {
  const attributes = decodeJson<unknown>(row.attributes_json);
  return readStoryEntityNameAttribute(attributes) ?? null;
}

export function resolveTokenizerProfile(chatModel: ProviderModelRow): TokenizerProfile {
  const profile = tokenizerProfileSchema
    .catch({ kind: 'estimated' })
    .parse(decodeJson<unknown>(chatModel.tokenizer_profile_json));

  if (profile.kind === 'estimated') {
    return profile;
  }

  return {
    kind: 'hf',
    tokenizerId: profile.tokenizerId,
    ...(profile.revision === undefined ? {} : { revision: profile.revision }),
    localOnly: profile.localOnly,
    trustRemoteCode: profile.trustRemoteCode,
    chatTemplate: profile.chatTemplate,
  };
}

export async function safeCountTextWithProfile(
  tokenizerRuntime: TokenizerRuntime,
  input: {
    readonly text: string;
    readonly profile: TokenizerProfile;
  },
): Promise<TokenCountResult | null> {
  try {
    return await tokenizerRuntime.countText({
      text: input.text,
      profile: input.profile,
    });
  } catch {
    try {
      return await createEstimatedTokenizerRuntime().countText({
        text: input.text,
        profile: input.profile,
      });
    } catch {
      return null;
    }
  }
}
