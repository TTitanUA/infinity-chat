import type { IpcRequest, IpcResponse } from '@shared/ipc';
import { buildStoryAssistantRuntimeSettings } from './story-assistant-model-settings';
import {
  createDefaultStoryExtractionRunConfig,
  withStoryExtractionDirectives,
  type StoryExtractionRunConfig,
} from './story-extraction-run-config';
import type { StoryCodexEntity } from './story-project-hub-map-model';
import type {
  StoryHubExtractableLayerId,
  StoryHubLayerExtractionConfig,
} from './story-project-hub-layer-extraction-config';
import type { StoryLayerExtractionCandidate } from './story-project-hub-layer-prompts';
import type { StoryProject } from './story-project-hub-layer-prompt-utils';

type StoryAssistantSettings = Parameters<typeof buildStoryAssistantRuntimeSettings>[0];
type StoryAssistantRuntimeSettings = ReturnType<typeof buildStoryAssistantRuntimeSettings>;

export type StoryHubLayerCandidateSession = {
  readonly id: string;
};

export type StoryHubLayerCandidateExtractionResult =
  | {
      readonly candidates: readonly StoryLayerExtractionCandidate[];
      readonly status: 'candidates';
    }
  | {
      readonly message: string;
      readonly status: 'empty';
    };

type EnsureStoryLayerCandidateSessionInput<TSession extends StoryHubLayerCandidateSession> = {
  readonly layerId: StoryHubExtractableLayerId;
  readonly projectId: string;
  readonly sessions: readonly TSession[];
  readonly sessionKind: string;
  readonly sessionTitle: string;
  readonly systemPrompt: string;
};

export type StoryHubLayerCandidateExtractionInput<TSession extends StoryHubLayerCandidateSession> =
  {
    readonly assistantSettings: StoryAssistantSettings;
    readonly config: StoryHubLayerExtractionConfig;
    readonly createLowPrecisionRuntimeSettings: (
      settings: StoryAssistantRuntimeSettings,
    ) => StoryAssistantRuntimeSettings;
    readonly draftMarkdown: string;
    readonly ensureAssistantSession: (
      input: EnsureStoryLayerCandidateSessionInput<TSession>,
    ) => Promise<TSession>;
    readonly entities: readonly StoryCodexEntity[];
    readonly onValidationFindingMessage?: (message: string) => void;
    readonly project: StoryProject;
    readonly projectId: string;
    readonly runConfig?: StoryExtractionRunConfig;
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

export async function runStoryHubLayerCandidateExtraction<
  TSession extends StoryHubLayerCandidateSession,
>({
  assistantSettings,
  config,
  createLowPrecisionRuntimeSettings,
  draftMarkdown,
  ensureAssistantSession,
  entities,
  onValidationFindingMessage,
  project,
  projectId,
  runConfig = createDefaultStoryExtractionRunConfig(),
  sendToolMessage,
  sessions,
  updateSessionPrompt,
}: StoryHubLayerCandidateExtractionInput<TSession>): Promise<StoryHubLayerCandidateExtractionResult> {
  const systemPrompt = withStoryExtractionDirectives(
    config.createCandidateSearchSystemPrompt({
      draftMarkdown,
      entities,
      project,
    }),
    runConfig,
    { creative: true },
  );
  const assistantSession = await ensureAssistantSession({
    layerId: config.layerId,
    projectId,
    sessions,
    sessionKind: config.sessionKind,
    sessionTitle: config.sessionTitle,
    systemPrompt,
  });

  await updateSessionPrompt({
    sessionId: assistantSession.id,
    systemPrompt,
  });

  const runtimeSettings = buildStoryAssistantRuntimeSettings(assistantSettings);
  const lowPrecisionRuntimeSettings = createLowPrecisionRuntimeSettings(runtimeSettings);
  const scoutResult = await sendToolMessage({
    content: config.scoutMessage,
    projectId,
    runtimeSettings: lowPrecisionRuntimeSettings,
    sessionId: assistantSession.id,
  });
  const scoutText = scoutResult.assistantMessage.content.trim();

  onValidationFindingMessage?.(config.validationFindingMessage);

  const validationPrompt = withStoryExtractionDirectives(
    config.createCandidateValidationSystemPrompt({
      draftMarkdown,
      entities,
      project,
      scoutText,
    }),
    runConfig,
    { creative: false },
  );

  await updateSessionPrompt({
    sessionId: assistantSession.id,
    systemPrompt: validationPrompt,
  });

  const validationResult = await sendToolMessage({
    content: config.validationMessage,
    projectId,
    runtimeSettings: lowPrecisionRuntimeSettings,
    sessionId: assistantSession.id,
  });
  const validationToolCall = config.parseCandidateToolCall(
    validationResult.assistantMessage.content,
    config.validateCandidatesToolName,
  );
  const candidates =
    validationToolCall === null
      ? []
      : config.createCandidatesFromToolCall(validationToolCall, entities);

  if (candidates.length === 0) {
    return {
      message:
        validationToolCall === null ? config.emptyToolCallMessage : config.emptyCandidatesMessage,
      status: 'empty',
    };
  }

  return {
    candidates,
    status: 'candidates',
  };
}
