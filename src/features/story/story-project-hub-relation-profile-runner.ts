import type { IpcRequest, IpcResponse, JsonValue } from '@shared/ipc';
import type { RelationExtractionCandidate } from './story-relation-ai-tools';
import { buildStoryAssistantRuntimeSettings } from './story-assistant-model-settings';
import {
  buildCreativeRuntimeSettings,
  createDefaultStoryExtractionRunConfig,
  withStoryExtractionDirectives,
  type StoryExtractionRunConfig,
} from './story-extraction-run-config';
import type { StoryCodexEntity } from './story-project-hub-map-model';
import {
  parseRelationProfileNormalizationToolCall,
  type ExtractedRelationPerspective,
} from './story-project-hub-relation-profile-parser';
import {
  createRelationProfileNormalizationSystemPrompt,
  createRelationProfileProseSystemPrompt,
} from './story-project-hub-relation-prompts';
import {
  STORY_RELATIONS_SESSION_KIND,
  STORY_RELATIONS_SESSION_TITLE,
} from './story-project-hub-relation-tools';

type StoryAssistantSettings = Parameters<typeof buildStoryAssistantRuntimeSettings>[0];
type StoryAssistantRuntimeSettings = ReturnType<typeof buildStoryAssistantRuntimeSettings>;
type StoryProject = Pick<NonNullable<IpcResponse<'projects:get'>>, 'title'>;

export type StoryHubRelationProfileSession = {
  readonly id: string;
};

export type StoryHubRelationProfile = {
  readonly attributes: Record<string, JsonValue>;
  readonly candidateId: string;
  readonly label: string;
  readonly profileProse: string;
  readonly relationType: string;
  readonly sourceEntityId: string;
  readonly sourcePerspective: ExtractedRelationPerspective | null;
  readonly strength: number;
  readonly summary: string;
  readonly targetEntityId: string;
  readonly targetPerspective: ExtractedRelationPerspective | null;
  readonly visibility: 'assistant-visible' | 'user-visible' | 'private';
};

export type StoryHubRelationProfileExpansionResult =
  | {
      readonly profiles: readonly StoryHubRelationProfile[];
      readonly status: 'profiles';
    }
  | {
      readonly message: string;
      readonly status: 'empty';
    };

type EnsureStoryRelationProfileSessionInput<TSession extends StoryHubRelationProfileSession> = {
  readonly layerId: 'relations';
  readonly projectId: string;
  readonly sessions: readonly TSession[];
  readonly sessionKind: string;
  readonly sessionTitle: string;
  readonly systemPrompt: string;
};

export type StoryHubRelationProfileProgress = {
  readonly candidate: RelationExtractionCandidate;
  readonly done: number;
  readonly total: number;
};

export type StoryHubRelationProfileExpansionInput<TSession extends StoryHubRelationProfileSession> =
  {
    readonly assistantSettings: StoryAssistantSettings;
    readonly createLowPrecisionRuntimeSettings: (
      settings: StoryAssistantRuntimeSettings,
    ) => StoryAssistantRuntimeSettings;
    readonly draftMarkdown: string;
    readonly ensureAssistantSession: (
      input: EnsureStoryRelationProfileSessionInput<TSession>,
    ) => Promise<TSession>;
    readonly entities: readonly StoryCodexEntity[];
    readonly onProgress?: (progress: StoryHubRelationProfileProgress) => void;
    readonly project: StoryProject;
    readonly projectId: string;
    readonly runConfig?: StoryExtractionRunConfig;
    readonly selectedCandidates: readonly RelationExtractionCandidate[];
    readonly sendToolMessage: (input: {
      readonly content: string;
      readonly projectId: string;
      readonly runtimeSettings: IpcRequest<'chatRuntime:sendMessage'>['runtimeSettings'];
      readonly sessionId: string;
    }) => Promise<Pick<IpcResponse<'chatRuntime:sendMessage'>, 'assistantMessage'>>;
    readonly sessions: readonly TSession[];
    readonly updateSessionPrompt: (input: {
      readonly sessionId: string;
      readonly systemPrompt: string;
    }) => Promise<void>;
  };

export async function runStoryHubRelationProfileExpansion<
  TSession extends StoryHubRelationProfileSession,
>({
  assistantSettings,
  createLowPrecisionRuntimeSettings,
  draftMarkdown,
  ensureAssistantSession,
  entities,
  onProgress,
  project,
  projectId,
  runConfig = createDefaultStoryExtractionRunConfig(),
  selectedCandidates,
  sendToolMessage,
  sessions,
  updateSessionPrompt,
}: StoryHubRelationProfileExpansionInput<TSession>): Promise<StoryHubRelationProfileExpansionResult> {
  const baseRuntimeSettings = buildStoryAssistantRuntimeSettings(assistantSettings);
  const assistantSession = await ensureAssistantSession({
    layerId: 'relations',
    projectId,
    sessions,
    sessionKind: STORY_RELATIONS_SESSION_KIND,
    sessionTitle: STORY_RELATIONS_SESSION_TITLE,
    systemPrompt: withStoryExtractionDirectives(
      createRelationProfileProseSystemPrompt({
        candidate: selectedCandidates[0] ?? null,
        draftMarkdown,
        entities,
        project,
      }),
      runConfig,
      { creative: true },
    ),
  });
  const profiles: StoryHubRelationProfile[] = [];

  for (let index = 0; index < selectedCandidates.length; index += 1) {
    const candidate = selectedCandidates[index]!;

    onProgress?.({
      candidate,
      done: index,
      total: selectedCandidates.length,
    });

    const prosePrompt = withStoryExtractionDirectives(
      createRelationProfileProseSystemPrompt({
        candidate,
        draftMarkdown,
        entities,
        project,
      }),
      runConfig,
      { creative: true },
    );

    await updateSessionPrompt({
      sessionId: assistantSession.id,
      systemPrompt: prosePrompt,
    });

    const proseResult = await sendToolMessage({
      content: `Составь профиль связи: ${candidate.label}`,
      projectId,
      runtimeSettings: buildCreativeRuntimeSettings(baseRuntimeSettings, runConfig),
      sessionId: assistantSession.id,
    });
    const profileProse = proseResult.assistantMessage.content.trim();
    const normalizePrompt = withStoryExtractionDirectives(
      createRelationProfileNormalizationSystemPrompt({
        candidate,
        profileProse,
      }),
      runConfig,
      { creative: false },
    );

    await updateSessionPrompt({
      sessionId: assistantSession.id,
      systemPrompt: normalizePrompt,
    });

    const normalizedResult = await sendToolMessage({
      content: `Нормализуй профиль связи: ${candidate.label}`,
      projectId,
      runtimeSettings: createLowPrecisionRuntimeSettings(baseRuntimeSettings),
      sessionId: assistantSession.id,
    });
    const normalized = parseRelationProfileNormalizationToolCall(
      normalizedResult.assistantMessage.content,
      candidate,
    );

    if (normalized !== null) {
      profiles.push({
        ...normalized,
        candidateId: candidate.id,
        profileProse,
      });
    }
  }

  if (profiles.length === 0) {
    return {
      message: 'AI не вернул структурированные карточки связей.',
      status: 'empty',
    };
  }

  return {
    profiles,
    status: 'profiles',
  };
}
