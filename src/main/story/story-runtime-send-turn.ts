import {
  createEstimatedTokenizerRuntime,
  type TokenizerProfile,
  type TokenizerRuntime,
} from '@main/chat/tokenizer-runtime';
import { resolveRuntimeChatModel } from '@main/chat/runtime-model-selection';
import { createId } from '@main/db/ids';
import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type {
  MessageRow,
  ProjectRow,
  ProviderModelRow,
  SessionRow,
  StoryEntityRow,
} from '@main/db/schema';
import { splitStoryAgenticInput } from '@shared/story-agentic-input';
import { tokenizerProfileSchema } from '@shared/ipc';
import {
  validatePreparedStoryScene,
  validatePreparedStorySceneEntityRefs,
  type StoryRuntimeEntityRef,
} from './story-runtime-context';

export type StorySendTurnResponsePlan = {
  readonly modelSelection: NonNullable<Awaited<ReturnType<typeof resolveRuntimeChatModel>>>;
};

export type PreparedStorySendTurn = {
  readonly project: ProjectRow;
  readonly responsePlan: StorySendTurnResponsePlan;
  readonly runId: string;
  readonly session: SessionRow;
  readonly storyEntities: readonly StoryEntityRow[];
  readonly storyEntityRefs: readonly StoryRuntimeEntityRef[];
  readonly userMessage: MessageRow;
};

export type PrepareStorySendTurnInput = {
  readonly content: string;
  readonly projectId: string;
  readonly repositories: Repositories;
  readonly selectedChoiceId?: string;
  readonly sessionId: string;
  readonly tokenizerRuntime?: TokenizerRuntime;
};

export async function prepareStorySendTurn(
  input: PrepareStorySendTurnInput,
): Promise<PreparedStorySendTurn> {
  const { project, session } = await loadPreparedStoryScene(input.repositories, {
    projectId: input.projectId,
    sessionId: input.sessionId,
  });
  const preparedSceneContext = validatePreparedStoryScene({ project, session });
  const storyEntities = await loadProjectStoryEntities(input.repositories, project);
  const storyEntityRefs = mapStoryEntityRefs(storyEntities);

  validatePreparedStorySceneEntityRefs({
    sceneSetup: preparedSceneContext.sceneSetup,
    storyEntityRefs,
  });

  const responsePlan = await resolveStoryResponsePlan(input.repositories, project, session);
  const tokenizerRuntime = input.tokenizerRuntime ?? createEstimatedTokenizerRuntime();
  const tokenizerProfile = resolveTokenizerProfile(responsePlan.modelSelection.chatModel);
  const tokenCount = await safeCountTextWithProfile(tokenizerRuntime, {
    text: input.content,
    profile: tokenizerProfile,
  });
  const inputSplit = splitStoryAgenticInput(input.content);
  const runId = createId();
  const userMessage = await input.repositories.messages.appendMessage({
    projectId: project.id,
    sessionId: session.id,
    role: 'user',
    content: input.content,
    status: 'complete',
    metadata: {
      runId,
      story: {
        mode: 'interactive-story',
        inputSplit,
        turnKind: 'player-action',
        ...(input.selectedChoiceId === undefined
          ? {}
          : { selectedChoiceId: input.selectedChoiceId }),
      },
    },
    tokenCount: tokenCount?.tokens ?? null,
    requireStoryScenePlayable: true,
  });

  return {
    project,
    responsePlan,
    runId,
    session,
    storyEntities,
    storyEntityRefs,
    userMessage,
  };
}

async function loadPreparedStoryScene(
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

async function resolveStoryResponsePlan(
  repositories: Repositories,
  project: ProjectRow,
  session: SessionRow,
): Promise<StorySendTurnResponsePlan> {
  const modelSelection = await resolveRuntimeChatModel({ repositories, project, session });

  if (!modelSelection) {
    throw new RangeError('Для проекта не выбрана модель чата.');
  }

  return { modelSelection };
}

async function loadProjectStoryEntities(
  repositories: Repositories,
  project: ProjectRow,
): Promise<StoryEntityRow[]> {
  return repositories.storyCodex.listEntities({ projectId: project.id });
}

function mapStoryEntityRefs(rows: readonly StoryEntityRow[]): StoryRuntimeEntityRef[] {
  return rows.map(mapStoryEntityRef);
}

function mapStoryEntityRef(row: StoryEntityRow): StoryRuntimeEntityRef {
  const refSlug = row.ref_slug.trim();

  if (refSlug.length === 0) {
    throw new RangeError(`Story entity is missing ref_slug: ${row.id}.`);
  }

  return {
    id: row.id,
    kindId: row.kind_id,
    label: row.label,
    refSlug,
  };
}

function resolveTokenizerProfile(chatModel: ProviderModelRow): TokenizerProfile {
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

async function safeCountTextWithProfile(
  tokenizerRuntime: TokenizerRuntime,
  input: {
    readonly text: string;
    readonly profile: TokenizerProfile;
  },
) {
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
