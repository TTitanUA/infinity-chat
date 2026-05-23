import { createChatContextBudget, estimateTextTokens } from '@main/chat/context-budget';
import type { MessageRow, ProjectRow, SessionRow } from '@main/db/schema';
import type { RuntimeChatModelSelection } from './runtime-model-selection';
import {
  buildProjectSettingsPrompt,
  buildSystemPromptSegments,
} from './system-prompt';

export type RoughChatContextStateInput = {
  readonly modelSelection: RuntimeChatModelSelection;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly recentMessages: readonly MessageRow[];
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
  const estimatedInputTokens = segments.reduce(
    (sum, segment) => sum + segment.tokenEstimate,
    0,
  );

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
