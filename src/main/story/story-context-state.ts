import type { ChatContextAssemblyReport } from '@main/chat';
import { createChatContextBudget } from '@main/chat/context-budget';
import type { RuntimeChatModelSelection } from '@main/chat/runtime-model-selection';
import type { TokenizerProfile, TokenizerRuntime } from '@main/chat/tokenizer-runtime';
import type { MessageRow, ProjectRow, SessionRow } from '@main/db/schema';
import type { ProviderChatMessage } from '@main/providers/types';
import type { IpcResponse } from '@shared/ipc';
import type { StoryMechanicsState } from '@shared/story-state';
import { assembleStoryRuntimeContextWithReport } from './story-runtime-assembly';
import type { StoryRuntimeEntityRef } from './story-runtime-context';

export type StoryContextStateInput = {
  readonly modelSelection: RuntimeChatModelSelection;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly recentMessages: readonly MessageRow[];
  readonly tokenizerRuntime: TokenizerRuntime;
  readonly tokenizerProfile: TokenizerProfile;
  readonly state?: StoryMechanicsState;
  readonly storyEntityRefs?: readonly StoryRuntimeEntityRef[];
  readonly storyProfileContext?: string | null;
  readonly storyCanonContextMessage?: ProviderChatMessage | null;
  readonly latestAssemblyReport?: ChatContextAssemblyReport | null;
};

export async function buildStoryContextState(
  input: StoryContextStateInput,
): Promise<IpcResponse<'storyRuntime:getContextState'>> {
  const contextBudget = createChatContextBudget({
    contextWindow: input.modelSelection.chatModel.context_window,
  });
  const assembly = await assembleStoryRuntimeContextWithReport({
    project: input.project,
    session: input.session,
    recentMessages: input.recentMessages,
    selectedModelContextWindow: input.modelSelection.chatModel.context_window,
    tokenizerRuntime: input.tokenizerRuntime,
    tokenizerProfile: input.tokenizerProfile,
    ...(input.state === undefined ? {} : { state: input.state }),
    ...(input.storyEntityRefs === undefined ? {} : { storyEntityRefs: input.storyEntityRefs }),
    ...(input.storyProfileContext === undefined
      ? {}
      : { storyProfileContext: input.storyProfileContext }),
    ...(input.storyCanonContextMessage === undefined
      ? {}
      : { storyCanonContextMessage: input.storyCanonContextMessage }),
  });
  const preview = toContextAssemblySummary(assembly.report);

  return {
    model: {
      id: input.modelSelection.chatModel.id,
      displayName: input.modelSelection.chatModel.display_name,
      providerModelId: input.modelSelection.chatModel.provider_model_id,
      source: input.modelSelection.source,
      contextWindow: contextBudget.contextWindow,
    },
    budget: {
      contextWindow: contextBudget.contextWindow,
      contextWindowSource: contextBudget.contextWindowSource,
      inputBudget: contextBudget.inputBudget,
      outputHeadroom: contextBudget.outputHeadroom,
    },
    usage: {
      estimatedInputTokens: preview.totalInputTokens,
      ratio: preview.totalInputTokens / contextBudget.inputBudget,
    },
    tokenizer: {
      source: assembly.report.source,
      profile: assembly.report.tokenizerProfile,
      tokenizer: assembly.report.tokenizer,
    },
    segments: preview.segments,
    preview,
    lastRun:
      input.latestAssemblyReport === undefined || input.latestAssemblyReport === null
        ? null
        : toContextAssemblySummary(input.latestAssemblyReport, { trustedText: false }),
  };
}

function toContextAssemblySummary(
  report: ChatContextAssemblyReport,
  options: { readonly trustedText: boolean } = { trustedText: true },
) {
  return {
    totalInputTokens: report.totalInputTokens,
    source: report.source,
    segments: report.segments.map((segment) => ({
      id: segment.id,
      label: options.trustedText ? segment.label : safeSegmentLabel(segment.id),
      tokenEstimate: segment.tokenCountAfter,
      tokenCountBefore: segment.tokenCountBefore,
      tokenCountAfter: segment.tokenCountAfter,
      budget: segment.budget,
      source: segment.source,
      included: segment.included,
    })),
    decisions: report.decisions.map((decision) => ({
      segmentId: decision.segmentId,
      action: decision.action,
      reason: options.trustedText ? decision.reason : safeDecisionReason(decision),
    })),
  };
}

function safeSegmentLabel(segmentId: ChatContextAssemblyReport['segments'][number]['id']): string {
  switch (segmentId) {
    case 'systemPrompt':
      return 'System prompt';
    case 'projectSettings':
      return 'Project settings';
    case 'pinnedMemory':
      return 'Pinned memory';
    case 'relevantMemory':
      return 'Relevant memory';
    case 'summary':
      return 'Session summary';
    case 'fileContext':
      return 'File context';
    case 'storyCanon':
      return 'Story canon';
    case 'recentMessages':
      return 'Recent messages';
    case 'transientInstruction':
      return 'Transient instruction';
  }
}

function safeDecisionReason(decision: ChatContextAssemblyReport['decisions'][number]): string {
  if (decision.segmentId === 'transientInstruction' && decision.action === 'include') {
    return 'included for this provider request';
  }

  switch (decision.action) {
    case 'include':
      return 'within budget';
    case 'trim':
      return 'trimmed to fit reservation';
    case 'drop':
      return 'dropped to fit input budget';
  }
}
