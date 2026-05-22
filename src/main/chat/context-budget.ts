import type { ProviderChatMessage } from '@main/providers/types';

export type ContextWindowSource = 'model' | 'fallback';

export type ContextBudgetReservations = {
  readonly systemPrompt: number;
  readonly projectSettings: number;
  readonly pinnedMemory: number;
  readonly activeSummary: number;
  readonly recentWindow: number;
  readonly fileContext: number;
  readonly relevantMemory: number;
};

export type ChatContextBudget = {
  readonly contextWindow: number;
  readonly contextWindowSource: ContextWindowSource;
  readonly inputBudget: number;
  readonly outputHeadroom: number;
  readonly reservations: ContextBudgetReservations;
};

const DEFAULT_CONTEXT_WINDOW = 8192;
const INPUT_BUDGET_RATIO = 0.85;
const OUTPUT_HEADROOM_RATIO = 0.15;

const RESERVATION_RATIOS = {
  systemPrompt: 0.12,
  projectSettings: 0.06,
  pinnedMemory: 0.18,
  activeSummary: 0.12,
  recentWindow: 0.28,
  fileContext: 0.14,
  relevantMemory: 0.1,
} satisfies Record<keyof ContextBudgetReservations, number>;

const RESERVATION_MINIMUMS = {
  systemPrompt: 128,
  projectSettings: 96,
  pinnedMemory: 128,
  activeSummary: 128,
  recentWindow: 256,
  fileContext: 128,
  relevantMemory: 96,
} satisfies ContextBudgetReservations;

export function estimateTextTokens(text: string): number {
  return text.length === 0 ? 0 : Math.max(1, Math.ceil(text.length / 4));
}

export function estimateMessageTokens(message: ProviderChatMessage): number {
  return estimateTextTokens(message.content) + 4;
}

export function createChatContextBudget(input: {
  readonly contextWindow?: number | null;
}): ChatContextBudget {
  const hasModelWindow = typeof input.contextWindow === 'number' && input.contextWindow > 0;
  const contextWindow = hasModelWindow ? input.contextWindow : DEFAULT_CONTEXT_WINDOW;
  const outputHeadroom =
    contextWindow > 1
      ? Math.min(
          contextWindow - 1,
          Math.max(1, Math.floor(contextWindow * OUTPUT_HEADROOM_RATIO)),
        )
      : 0;
  const inputBudget = Math.max(
    1,
    Math.min(Math.floor(contextWindow * INPUT_BUDGET_RATIO), contextWindow - outputHeadroom),
  );

  return {
    contextWindow,
    contextWindowSource: hasModelWindow ? 'model' : 'fallback',
    inputBudget,
    outputHeadroom,
    reservations: createReservations(inputBudget),
  };
}

export function trimTextToTokenBudget(
  content: string,
  maxTokens: number,
): { readonly content: string; readonly tokenEstimate: number; readonly truncated: boolean } {
  if (maxTokens <= 0 || content.length === 0) {
    return { content: '', tokenEstimate: 0, truncated: content.length > 0 };
  }

  const tokenEstimate = estimateTextTokens(content);

  if (tokenEstimate <= maxTokens) {
    return { content, tokenEstimate, truncated: false };
  }

  const trimmed = content.slice(0, maxTokens * 4).trimEnd();

  return {
    content: trimmed,
    tokenEstimate: estimateTextTokens(trimmed),
    truncated: true,
  };
}

function createReservations(inputBudget: number): ContextBudgetReservations {
  const reservations = {
    systemPrompt: Math.max(
      RESERVATION_MINIMUMS.systemPrompt,
      Math.floor(inputBudget * RESERVATION_RATIOS.systemPrompt),
    ),
    projectSettings: Math.max(
      RESERVATION_MINIMUMS.projectSettings,
      Math.floor(inputBudget * RESERVATION_RATIOS.projectSettings),
    ),
    pinnedMemory: Math.max(
      RESERVATION_MINIMUMS.pinnedMemory,
      Math.floor(inputBudget * RESERVATION_RATIOS.pinnedMemory),
    ),
    activeSummary: Math.max(
      RESERVATION_MINIMUMS.activeSummary,
      Math.floor(inputBudget * RESERVATION_RATIOS.activeSummary),
    ),
    recentWindow: Math.max(
      RESERVATION_MINIMUMS.recentWindow,
      Math.floor(inputBudget * RESERVATION_RATIOS.recentWindow),
    ),
    fileContext: Math.max(
      RESERVATION_MINIMUMS.fileContext,
      Math.floor(inputBudget * RESERVATION_RATIOS.fileContext),
    ),
    relevantMemory: Math.max(
      RESERVATION_MINIMUMS.relevantMemory,
      Math.floor(inputBudget * RESERVATION_RATIOS.relevantMemory),
    ),
  };

  const total = sumReservations(reservations);
  if (total <= inputBudget) {
    return reservations;
  }

  return {
    systemPrompt: Math.floor(inputBudget * RESERVATION_RATIOS.systemPrompt),
    projectSettings: Math.floor(inputBudget * RESERVATION_RATIOS.projectSettings),
    pinnedMemory: Math.floor(inputBudget * RESERVATION_RATIOS.pinnedMemory),
    activeSummary: Math.floor(inputBudget * RESERVATION_RATIOS.activeSummary),
    recentWindow: Math.floor(inputBudget * RESERVATION_RATIOS.recentWindow),
    fileContext: Math.floor(inputBudget * RESERVATION_RATIOS.fileContext),
    relevantMemory: Math.floor(inputBudget * RESERVATION_RATIOS.relevantMemory),
  };
}

function sumReservations(reservations: ContextBudgetReservations): number {
  return Object.values(reservations).reduce((sum, value) => sum + value, 0);
}
