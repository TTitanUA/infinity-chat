import type { IpcRequest, IpcResponse } from '@shared/ipc';
import {
  createRelationCandidatesFromToolCall,
  parseRelationCandidateToolCall,
  type RelationExtractionCandidate,
} from './story-relation-ai-tools';
import { buildStoryAssistantRuntimeSettings } from './story-assistant-model-settings';
import {
  createDefaultStoryExtractionRunConfig,
  withStoryExtractionDirectives,
  type StoryExtractionRunConfig,
} from './story-extraction-run-config';
import type { StoryCodexEntity, StoryCodexRelation } from './story-project-hub-map-model';
import {
  createRelationCandidateSearchSystemPrompt,
  createRelationCandidateValidationSystemPrompt,
} from './story-project-hub-relation-prompts';
import {
  STORY_RELATIONS_SESSION_KIND,
  STORY_RELATIONS_SESSION_TITLE,
  createRelationToolRunnerSystemPrompt,
  createStoryHubToolRunContent,
  getRelationScoutPassSendMessage,
  getRelationToolScoutPasses,
  type RelationScoutResult,
  type RelationToolConfig,
} from './story-project-hub-relation-tools';

type StoryAssistantSettings = Parameters<typeof buildStoryAssistantRuntimeSettings>[0];
type StoryAssistantRuntimeSettings = ReturnType<typeof buildStoryAssistantRuntimeSettings>;
type StoryProject = Pick<NonNullable<IpcResponse<'projects:get'>>, 'title'>;

export type StoryHubRelationCandidateSession = {
  readonly id: string;
};

export type StoryHubRelationCandidateExtractionResult =
  | {
      readonly candidates: readonly RelationExtractionCandidate[];
      readonly status: 'candidates';
    }
  | {
      readonly message: string;
      readonly status: 'empty';
    };

type EnsureStoryRelationCandidateSessionInput<TSession extends StoryHubRelationCandidateSession> = {
  readonly layerId: 'relations';
  readonly projectId: string;
  readonly sessions: readonly TSession[];
  readonly sessionKind: string;
  readonly sessionTitle: string;
  readonly systemPrompt: string;
};

export type StoryHubRelationCandidateExtractionInput<
  TSession extends StoryHubRelationCandidateSession,
> = {
  readonly assistantSettings: StoryAssistantSettings;
  readonly createLowPrecisionRuntimeSettings: (
    settings: StoryAssistantRuntimeSettings,
  ) => StoryAssistantRuntimeSettings;
  readonly draftMarkdown: string;
  readonly ensureAssistantSession: (
    input: EnsureStoryRelationCandidateSessionInput<TSession>,
  ) => Promise<TSession>;
  readonly entities: readonly StoryCodexEntity[];
  readonly onFindingMessage?: (message: string) => void;
  readonly project: StoryProject;
  readonly projectId: string;
  readonly relationTool: RelationToolConfig;
  readonly relations: readonly StoryCodexRelation[];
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

export async function runStoryHubRelationCandidateExtraction<
  TSession extends StoryHubRelationCandidateSession,
>({
  assistantSettings,
  createLowPrecisionRuntimeSettings,
  draftMarkdown,
  ensureAssistantSession,
  entities,
  onFindingMessage,
  project,
  projectId,
  relationTool,
  relations,
  runConfig = createDefaultStoryExtractionRunConfig(),
  sendToolMessage,
  sessions,
  updateSessionPrompt,
}: StoryHubRelationCandidateExtractionInput<TSession>): Promise<StoryHubRelationCandidateExtractionResult> {
  const scoutPasses = getRelationToolScoutPasses(relationTool);
  const systemPrompt = createRelationToolRunnerSystemPrompt(relationTool);
  const assistantSession = await ensureAssistantSession({
    layerId: 'relations',
    projectId,
    sessions,
    sessionKind: STORY_RELATIONS_SESSION_KIND,
    sessionTitle: STORY_RELATIONS_SESSION_TITLE,
    systemPrompt,
  });

  await updateSessionPrompt({
    sessionId: assistantSession.id,
    systemPrompt,
  });

  const runtimeSettings = buildStoryAssistantRuntimeSettings(assistantSettings);
  const lowPrecisionRuntimeSettings = createLowPrecisionRuntimeSettings(runtimeSettings);
  const scoutResults: RelationScoutResult[] = [];

  for (const scoutPass of scoutPasses) {
    onFindingMessage?.(scoutPass.message);

    const scoutPrompt = withStoryExtractionDirectives(
      createRelationCandidateSearchSystemPrompt({
        categoryId: scoutPass.id,
        draftMarkdown,
        entities,
        project,
        relationTool,
        relations,
      }),
      runConfig,
      { creative: true },
    );

    await updateSessionPrompt({
      sessionId: assistantSession.id,
      systemPrompt,
    });

    const scoutResult = await sendToolMessage({
      content: createStoryHubToolRunContent({
        instruction: getRelationScoutPassSendMessage(scoutPass, relationTool),
        prompt: scoutPrompt,
      }),
      projectId,
      runtimeSettings: lowPrecisionRuntimeSettings,
      sessionId: assistantSession.id,
    });

    scoutResults.push({
      ...scoutPass,
      content: scoutResult.assistantMessage.content.trim(),
    });
  }

  onFindingMessage?.('Проверяю связи и привязываю их к refSlug отдельным AI-проходом.');

  const validationPrompt = withStoryExtractionDirectives(
    createRelationCandidateValidationSystemPrompt({
      draftMarkdown,
      entities,
      project,
      relationTool,
      relations,
      scoutResults,
    }),
    runConfig,
    { creative: false },
  );

  await updateSessionPrompt({
    sessionId: assistantSession.id,
    systemPrompt,
  });

  const validationResult = await sendToolMessage({
    content: createStoryHubToolRunContent({
      instruction: 'Провалидируй возможные связи и верни финальный JSON candidates.',
      prompt: validationPrompt,
    }),
    projectId,
    runtimeSettings: lowPrecisionRuntimeSettings,
    sessionId: assistantSession.id,
  });
  const validationToolCall = parseRelationCandidateToolCall(
    validationResult.assistantMessage.content,
  );
  const candidates =
    validationToolCall === null
      ? []
      : createRelationCandidatesFromToolCall({
          entities,
          relationTool,
          relations,
          toolCall: validationToolCall,
        });

  if (candidates.length === 0) {
    return {
      message:
        validationToolCall === null
          ? 'AI не вернул JSON relations.validate_candidates.'
          : 'AI не подтвердил новых связей.',
      status: 'empty',
    };
  }

  return {
    candidates,
    status: 'candidates',
  };
}
