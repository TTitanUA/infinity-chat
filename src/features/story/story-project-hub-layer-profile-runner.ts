import type { IpcRequest, IpcResponse, JsonValue } from '@shared/ipc';
import { buildStoryAssistantRuntimeSettings } from './story-assistant-model-settings';
import {
  buildCreativeRuntimeSettings,
  createDefaultStoryExtractionRunConfig,
  withStoryExtractionDirectives,
  type StoryExtractionRunConfig,
} from './story-extraction-run-config';
import type { StoryHubLayerExtractionConfig } from './story-project-hub-layer-extraction-config';
import type {
  StoryLayerExtractionCandidate,
  StoryProfileFieldForPrompt,
} from './story-project-hub-layer-prompts';
import type { StoryProject } from './story-project-hub-layer-prompt-utils';
import type { StoryProfileFieldForParsing } from './story-project-hub-layer-parsers';

type StoryAssistantSettings = Parameters<typeof buildStoryAssistantRuntimeSettings>[0];
type StoryAssistantRuntimeSettings = ReturnType<typeof buildStoryAssistantRuntimeSettings>;

export type StoryHubLayerProfileSession = {
  readonly id: string;
};

export type StoryHubLayerProfile = {
  readonly attributes: Record<string, JsonValue>;
  readonly candidateId: string;
  readonly label: string;
  readonly profileProse: string;
  readonly summary: string;
};

export type StoryHubLayerProfileExpansionResult =
  | {
      readonly profiles: readonly StoryHubLayerProfile[];
      readonly status: 'profiles';
    }
  | {
      readonly message: string;
      readonly status: 'empty';
    };

type EnsureStoryLayerProfileSessionInput<TSession extends StoryHubLayerProfileSession> = {
  readonly layerId: StoryHubLayerExtractionConfig['layerId'];
  readonly projectId: string;
  readonly sessions: readonly TSession[];
  readonly sessionKind: string;
  readonly sessionTitle: string;
  readonly systemPrompt: string;
};

export type StoryHubLayerProfileProgress = {
  readonly candidate: StoryLayerExtractionCandidate;
  readonly done: number;
  readonly total: number;
};

export type StoryHubLayerProfileExpansionInput<TSession extends StoryHubLayerProfileSession> = {
  readonly assistantSettings: StoryAssistantSettings;
  readonly config: StoryHubLayerExtractionConfig;
  readonly createLowPrecisionRuntimeSettings: (
    settings: StoryAssistantRuntimeSettings,
  ) => StoryAssistantRuntimeSettings;
  readonly draftMarkdown: string;
  readonly ensureAssistantSession: (
    input: EnsureStoryLayerProfileSessionInput<TSession>,
  ) => Promise<TSession>;
  readonly onProgress?: (progress: StoryHubLayerProfileProgress) => void;
  readonly profileFields: readonly (StoryProfileFieldForPrompt & StoryProfileFieldForParsing)[];
  readonly project: StoryProject;
  readonly projectId: string;
  readonly runConfig?: StoryExtractionRunConfig;
  readonly selectedCandidates: readonly StoryLayerExtractionCandidate[];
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

export async function runStoryHubLayerProfileExpansion<
  TSession extends StoryHubLayerProfileSession,
>({
  assistantSettings,
  config,
  createLowPrecisionRuntimeSettings,
  draftMarkdown,
  ensureAssistantSession,
  onProgress,
  profileFields,
  project,
  projectId,
  runConfig = createDefaultStoryExtractionRunConfig(),
  selectedCandidates,
  sendToolMessage,
  sessions,
  updateSessionPrompt,
}: StoryHubLayerProfileExpansionInput<TSession>): Promise<StoryHubLayerProfileExpansionResult> {
  const baseRuntimeSettings = buildStoryAssistantRuntimeSettings(assistantSettings);
  const assistantSession = await ensureAssistantSession({
    layerId: config.layerId,
    projectId,
    sessions,
    sessionKind: config.sessionKind,
    sessionTitle: config.sessionTitle,
    systemPrompt: withStoryExtractionDirectives(
      config.createProfileProseSystemPrompt({
        candidate: selectedCandidates[0] ?? null,
        draftMarkdown,
        profileFields,
        project,
      }),
      runConfig,
      { creative: true },
    ),
  });
  const profiles: StoryHubLayerProfile[] = [];

  for (let index = 0; index < selectedCandidates.length; index += 1) {
    const candidate = selectedCandidates[index]!;

    onProgress?.({
      candidate,
      done: index,
      total: selectedCandidates.length,
    });

    const prosePrompt = withStoryExtractionDirectives(
      config.createProfileProseSystemPrompt({
        candidate,
        draftMarkdown,
        profileFields,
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
      content: config.profileProseMessage(candidate.name),
      projectId,
      runtimeSettings: buildCreativeRuntimeSettings(baseRuntimeSettings, runConfig),
      sessionId: assistantSession.id,
    });
    const profileProse = proseResult.assistantMessage.content.trim();
    const normalizePrompt = withStoryExtractionDirectives(
      config.createProfileNormalizationSystemPrompt({
        candidate,
        profileFields,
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
      content: config.profileNormalizeMessage(candidate.name),
      projectId,
      runtimeSettings: createLowPrecisionRuntimeSettings(baseRuntimeSettings),
      sessionId: assistantSession.id,
    });
    const normalized = config.parseProfileNormalizationToolCall(
      normalizedResult.assistantMessage.content,
      profileFields,
      candidate.id,
      candidate.name,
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
      message: config.emptyProfilesMessage,
      status: 'empty',
    };
  }

  return {
    profiles,
    status: 'profiles',
  };
}
