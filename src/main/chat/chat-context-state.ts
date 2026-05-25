import { assembleChatContextWithReport, type ChatContextAssemblyReport } from '@main/chat';
import { createChatContextBudget, estimateTextTokens } from '@main/chat/context-budget';
import type { TokenizerProfile, TokenizerRuntime } from '@main/chat/tokenizer-runtime';
import type { MessageRow, ProjectRow, SessionRow } from '@main/db/schema';
import type { RuntimeChatModelSelection } from './runtime-model-selection';
import { buildProjectSettingsPrompt, buildSystemPromptSegments } from './system-prompt';

export type RoughChatContextStateInput = {
  readonly modelSelection: RuntimeChatModelSelection;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly recentMessages: readonly MessageRow[];
};

export type ChatContextStateInput = RoughChatContextStateInput & {
  readonly tokenizerRuntime: TokenizerRuntime;
  readonly tokenizerProfile: TokenizerProfile;
  readonly latestAssemblyReport?: ChatContextAssemblyReport | null;
};

export function buildRoughChatContextState(input: RoughChatContextStateInput) {
  const { modelSelection, project, session, recentMessages } = input;
  const contextBudget = createChatContextBudget({
    contextWindow: modelSelection.chatModel.context_window,
  });
  const systemPromptSegments = buildSystemPromptSegments(project, session);
  const projectSettings = buildProjectSettingsPrompt(project);
  const reservedMemoryBudget =
    contextBudget.reservations.pinnedMemory + contextBudget.reservations.relevantMemory;
  const recentMessagesText = recentMessages
    .map((message) => `${message.role}: ${message.content}`)
    .join('\n');
  const segments = [
    {
      id: 'baseSystemPrompt',
      label: 'Базовый системный промпт',
      tokenEstimate: estimateTextTokens(systemPromptSegments.base),
      budget: contextBudget.reservations.systemPrompt,
      source: 'estimated' as const,
    },
    {
      id: 'projectPrompt',
      label: 'Промпт проекта',
      tokenEstimate: estimateTextTokens(systemPromptSegments.projectPrompt ?? ''),
      budget: contextBudget.reservations.systemPrompt,
      source: 'estimated' as const,
    },
    {
      id: 'sessionPrompt',
      label: 'Промпт сессии',
      tokenEstimate: estimateTextTokens(systemPromptSegments.sessionPrompt ?? ''),
      budget: contextBudget.reservations.systemPrompt,
      source: 'estimated' as const,
    },
    {
      id: 'projectSettings',
      label: 'Настройки проекта',
      tokenEstimate: estimateTextTokens(projectSettings),
      budget: contextBudget.reservations.projectSettings,
      source: 'estimated' as const,
    },
    {
      id: 'recentMessages',
      label: 'Сообщения',
      tokenEstimate: estimateTextTokens(recentMessagesText),
      budget: contextBudget.reservations.recentWindow,
      source: 'estimated' as const,
    },
    {
      id: 'reservedMemory',
      label: 'Память',
      tokenEstimate: reservedMemoryBudget,
      budget: reservedMemoryBudget,
      source: 'reserved' as const,
    },
    {
      id: 'reservedFiles',
      label: 'Файлы',
      tokenEstimate: contextBudget.reservations.fileContext,
      budget: contextBudget.reservations.fileContext,
      source: 'reserved' as const,
    },
    {
      id: 'reservedSummary',
      label: 'Summary',
      tokenEstimate: contextBudget.reservations.activeSummary,
      budget: contextBudget.reservations.activeSummary,
      source: 'reserved' as const,
    },
  ];
  const estimatedInputTokens = segments.reduce((sum, segment) => sum + segment.tokenEstimate, 0);

  return {
    model: {
      id: modelSelection.chatModel.id,
      displayName: modelSelection.chatModel.display_name,
      providerModelId: modelSelection.chatModel.provider_model_id,
      source: modelSelection.source,
      contextWindow: contextBudget.contextWindow,
    },
    budget: {
      contextWindow: contextBudget.contextWindow,
      contextWindowSource: contextBudget.contextWindowSource,
      inputBudget: contextBudget.inputBudget,
      outputHeadroom: contextBudget.outputHeadroom,
    },
    usage: {
      estimatedInputTokens,
      ratio: estimatedInputTokens / contextBudget.inputBudget,
    },
    segments,
  };
}

export async function buildChatContextState(input: ChatContextStateInput) {
  const roughState = buildRoughChatContextState(input);
  const assembly = await assembleChatContextWithReport({
    project: input.project,
    session: input.session,
    recentMessages: input.recentMessages,
    selectedModelContextWindow: input.modelSelection.chatModel.context_window,
    tokenizerRuntime: input.tokenizerRuntime,
    tokenizerProfile: input.tokenizerProfile,
  });
  const preview = toContextAssemblySummary(assembly.report);

  return {
    ...roughState,
    usage: {
      estimatedInputTokens: preview.totalInputTokens,
      ratio: preview.totalInputTokens / roughState.budget.inputBudget,
    },
    tokenizer: {
      source: assembly.report.source,
      profile: assembly.report.tokenizerProfile,
      tokenizer: assembly.report.tokenizer,
    },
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
