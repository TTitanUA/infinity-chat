import {
  createChatContextBudget,
  estimateMessageTokens,
  estimateTextTokens,
  trimTextToTokenBudget,
} from '@main/chat/context-budget';
import type {
  ChatContextAssemblyDecision,
  ChatContextAssemblyReport,
  ChatContextSegmentId,
  ChatContextSegmentReport,
} from '@main/chat/context-assembly-report';
import type {
  TokenCountSource,
  TokenizerProfile,
  TokenizerRuntime,
} from '@main/chat/tokenizer-runtime';
import type { MessageRow, ProjectRow, SessionRow } from '@main/db/schema';
import type { ProviderChatMessage } from '@main/providers/types';
import type { StoryCharacterAgentIntent } from '@shared/story-character-intent';
import type { StoryMechanicsState } from '@shared/story-state';
import {
  buildStoryRuntimeContext,
  type StoryRuntimeContext,
  type StoryRuntimeEntityRef,
} from './story-runtime-context';

export type AssembleStoryRuntimeContextWithReportInput = {
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly recentMessages: readonly MessageRow[];
  readonly maxRecentMessages?: number;
  readonly selectedModelContextWindow?: number | null;
  readonly tokenizerRuntime: TokenizerRuntime;
  readonly tokenizerProfile?: TokenizerProfile;
  readonly state?: StoryMechanicsState;
  readonly characterAgentIntents?: readonly StoryCharacterAgentIntent[];
  readonly storyProfileContext?: string | null;
  readonly storyEntityRefs?: readonly StoryRuntimeEntityRef[];
  readonly storyCanonContextMessage?: ProviderChatMessage | null;
  readonly transientInstructionMessage?: ProviderChatMessage | null;
};

export type AssembleStoryRuntimeContextWithReportResult = StoryRuntimeContext & {
  readonly messages: ProviderChatMessage[];
  readonly report: ChatContextAssemblyReport;
};

type StorySegmentDefinition = {
  readonly id: ChatContextSegmentId;
  readonly label: string;
  readonly budget: number | null;
  readonly messagesBefore: readonly ProviderChatMessage[];
  readonly messagesAfter: readonly ProviderChatMessage[];
  readonly required: boolean;
};

const STORY_CANON_BUDGET_RATIO = 0.12;
const STORY_CANON_MINIMUM_TOKENS = 128;

export async function assembleStoryRuntimeContextWithReport(
  input: AssembleStoryRuntimeContextWithReportInput,
): Promise<AssembleStoryRuntimeContextWithReportResult> {
  const baseContext = buildStoryRuntimeContext(input);
  const [systemMessage, ...recentProviderMessages] = baseContext.messages;

  if (systemMessage === undefined) {
    throw new RangeError('Story runtime context is empty.');
  }

  const budget = createChatContextBudget(
    input.selectedModelContextWindow === undefined
      ? {}
      : { contextWindow: input.selectedModelContextWindow },
  );
  const storyCanonBudget = resolveStoryCanonBudget(budget.inputBudget);
  let storyCanonMessage = trimOptionalMessage(input.storyCanonContextMessage, storyCanonBudget);
  const transientInstructionMessage = trimOptionalMessage(
    input.transientInstructionMessage,
    budget.inputBudget,
  );
  const recentProviderMessagesBeforeBudgeting = recentProviderMessages;
  let fittedRecentProviderMessages = fitRecentMessagesToReservation(
    recentProviderMessagesBeforeBudgeting,
    budget.reservations.recentWindow,
  );
  let messages = buildProviderMessages({
    systemMessage,
    storyCanonMessage,
    recentProviderMessages: fittedRecentProviderMessages,
    transientInstructionMessage,
  });

  if (estimateMessagesTokens(messages) > budget.inputBudget) {
    storyCanonMessage = null;
    messages = buildProviderMessages({
      systemMessage,
      storyCanonMessage,
      recentProviderMessages: fittedRecentProviderMessages,
      transientInstructionMessage,
    });
  }

  if (estimateMessagesTokens(messages) > budget.inputBudget) {
    fittedRecentProviderMessages = dropRecentMessagesToFit({
      systemMessage,
      storyCanonMessage,
      recentProviderMessages: fittedRecentProviderMessages,
      transientInstructionMessage,
      inputBudget: budget.inputBudget,
    });
    messages = buildProviderMessages({
      systemMessage,
      storyCanonMessage,
      recentProviderMessages: fittedRecentProviderMessages,
      transientInstructionMessage,
    });
  }

  if (estimateMessagesTokens(messages) > budget.inputBudget) {
    messages = fitRequiredMessagesToBudget({
      messages,
      systemMessage,
      inputBudget: budget.inputBudget,
    });
  }

  const finalSystemMessages = messages.length === 0 ? [] : [messages[0]!];
  const finalStoryCanonMessages = storyCanonMessage === null ? [] : messages.slice(1, 2);
  const finalTransientInstructionMessages =
    transientInstructionMessage === null ? [] : messages.slice(-1);
  const finalRecentProviderMessages = messages.slice(
    1 + finalStoryCanonMessages.length,
    messages.length - finalTransientInstructionMessages.length,
  );
  const segmentDefinitions: StorySegmentDefinition[] = [
    {
      id: 'systemPrompt',
      label: 'Story narrator prompt',
      budget: budget.reservations.systemPrompt,
      messagesBefore: [systemMessage],
      messagesAfter: finalSystemMessages,
      required: true,
    },
  ];

  if (input.storyCanonContextMessage !== undefined && input.storyCanonContextMessage !== null) {
    segmentDefinitions.push({
      id: 'storyCanon',
      label: 'Story canon',
      budget: storyCanonBudget,
      messagesBefore: [input.storyCanonContextMessage],
      messagesAfter: finalStoryCanonMessages,
      required: false,
    });
  }

  segmentDefinitions.push({
    id: 'recentMessages',
    label: 'Recent story turns',
    budget: budget.reservations.recentWindow,
    messagesBefore: recentProviderMessagesBeforeBudgeting,
    messagesAfter: finalRecentProviderMessages,
    required: true,
  });

  if (
    input.transientInstructionMessage !== undefined &&
    input.transientInstructionMessage !== null
  ) {
    segmentDefinitions.push({
      id: 'transientInstruction',
      label: 'Transient instruction',
      budget: null,
      messagesBefore: [input.transientInstructionMessage],
      messagesAfter: finalTransientInstructionMessages,
      required: true,
    });
  }

  const report = await buildStoryAssemblyReport({
    contextWindow: budget.contextWindow,
    inputBudget: budget.inputBudget,
    outputHeadroom: budget.outputHeadroom,
    messages,
    segmentDefinitions,
    tokenizerProfile: input.tokenizerProfile,
    tokenizerRuntime: input.tokenizerRuntime,
  });

  return {
    ...baseContext,
    messages,
    report,
  };
}

export function resolveStoryCanonBudget(inputBudget: number): number {
  return Math.min(
    inputBudget,
    Math.max(STORY_CANON_MINIMUM_TOKENS, Math.floor(inputBudget * STORY_CANON_BUDGET_RATIO)),
  );
}

async function buildStoryAssemblyReport(input: {
  readonly contextWindow: number;
  readonly inputBudget: number;
  readonly outputHeadroom: number;
  readonly messages: readonly ProviderChatMessage[];
  readonly segmentDefinitions: readonly StorySegmentDefinition[];
  readonly tokenizerRuntime: TokenizerRuntime;
  readonly tokenizerProfile: TokenizerProfile | undefined;
}): Promise<ChatContextAssemblyReport> {
  const totalCount = await countSegmentMessages(
    input.tokenizerRuntime,
    input.messages,
    input.tokenizerProfile,
  );
  const segments: ChatContextSegmentReport[] = [];
  const decisions: ChatContextAssemblyDecision[] = [];

  for (const segment of input.segmentDefinitions) {
    const beforeCount = await countSegmentMessages(
      input.tokenizerRuntime,
      segment.messagesBefore,
      input.tokenizerProfile,
    );
    const included =
      segment.messagesAfter.length > 0 || (segment.required && segment.messagesBefore.length === 0);
    const afterCount = included
      ? await countSegmentMessages(
          input.tokenizerRuntime,
          segment.messagesAfter,
          input.tokenizerProfile,
        )
      : null;
    const tokenCountAfter = afterCount?.tokens ?? 0;

    segments.push({
      id: segment.id,
      label: segment.label,
      tokenCountBefore: beforeCount.tokens,
      tokenCountAfter,
      budget: segment.budget,
      source: isolatedSegmentSource(afterCount?.source ?? beforeCount.source),
      included,
    });
    decisions.push({
      segmentId: segment.id,
      action: segmentDecisionAction(included, beforeCount.tokens, tokenCountAfter),
      reason: segmentDecisionReason(included, beforeCount.tokens, tokenCountAfter),
    });
  }

  return {
    version: 1,
    totalInputTokens: totalCount.tokens,
    inputBudget: input.inputBudget,
    outputHeadroom: input.outputHeadroom,
    contextWindow: input.contextWindow,
    source: totalCount.source,
    tokenizerProfile: totalCount.profile,
    tokenizer: totalCount.tokenizer,
    segments,
    decisions,
  };
}

async function countSegmentMessages(
  tokenizerRuntime: TokenizerRuntime,
  messages: readonly ProviderChatMessage[],
  profile: TokenizerProfile | undefined,
) {
  return profile === undefined
    ? tokenizerRuntime.countMessages({ messages })
    : tokenizerRuntime.countMessages({ messages, profile });
}

function isolatedSegmentSource(source: TokenCountSource): TokenCountSource {
  return source === 'exact' ? 'estimatedFallback' : source;
}

function segmentDecisionAction(
  included: boolean,
  tokenCountBefore: number,
  tokenCountAfter: number,
): ChatContextAssemblyDecision['action'] {
  if (!included) {
    return 'drop';
  }

  return tokenCountAfter < tokenCountBefore ? 'trim' : 'include';
}

function segmentDecisionReason(
  included: boolean,
  tokenCountBefore: number,
  tokenCountAfter: number,
): string {
  if (!included) {
    return 'dropped to fit input budget';
  }

  if (tokenCountAfter < tokenCountBefore) {
    return 'trimmed to fit reservation';
  }

  return 'within budget';
}

function trimOptionalMessage(
  message: ProviderChatMessage | null | undefined,
  maxTokens: number,
): ProviderChatMessage | null {
  if (message === undefined || message === null) {
    return null;
  }

  const trimmed = trimTextToTokenBudget(message.content, maxTokens).content;

  if (trimmed.length === 0) {
    return null;
  }

  return {
    role: message.role,
    content: trimmed,
  };
}

function optionalProviderMessage(message: ProviderChatMessage | null): ProviderChatMessage[] {
  return message === null ? [] : [message];
}

function buildProviderMessages(input: {
  readonly systemMessage: ProviderChatMessage;
  readonly storyCanonMessage: ProviderChatMessage | null;
  readonly recentProviderMessages: readonly ProviderChatMessage[];
  readonly transientInstructionMessage: ProviderChatMessage | null;
}): ProviderChatMessage[] {
  return [
    input.systemMessage,
    ...optionalProviderMessage(input.storyCanonMessage),
    ...input.recentProviderMessages,
    ...optionalProviderMessage(input.transientInstructionMessage),
  ];
}

function estimateMessagesTokens(messages: readonly ProviderChatMessage[]): number {
  return messages.reduce((sum, message) => sum + estimateMessageTokens(message), 0);
}

function fitRecentMessagesToReservation(
  recentProviderMessages: readonly ProviderChatMessage[],
  maxTokens: number,
): ProviderChatMessage[] {
  const protectedNewestUserMessage =
    [...recentProviderMessages].reverse().find((message) => message.role === 'user') ?? null;

  if (protectedNewestUserMessage === null && maxTokens <= 0) {
    return [];
  }

  const keptRecentMessages: ProviderChatMessage[] = [];
  let usedTokens =
    protectedNewestUserMessage === null
      ? 0
      : estimateTextTokens(protectedNewestUserMessage.content);

  for (let index = recentProviderMessages.length - 1; index >= 0; index -= 1) {
    const message = recentProviderMessages[index];

    if (message === undefined) {
      continue;
    }

    if (message === protectedNewestUserMessage) {
      keptRecentMessages.push(message);
      continue;
    }

    const messageTokens = estimateTextTokens(message.content);

    if (usedTokens + messageTokens <= maxTokens) {
      keptRecentMessages.push(message);
      usedTokens += messageTokens;
    }
  }

  return keptRecentMessages.reverse();
}

function dropRecentMessagesToFit(input: {
  readonly systemMessage: ProviderChatMessage;
  readonly storyCanonMessage: ProviderChatMessage | null;
  readonly recentProviderMessages: readonly ProviderChatMessage[];
  readonly transientInstructionMessage: ProviderChatMessage | null;
  readonly inputBudget: number;
}): ProviderChatMessage[] {
  const keptRecentMessages = [...input.recentProviderMessages];
  const protectedNewestUserMessage =
    [...keptRecentMessages].reverse().find((message) => message.role === 'user') ?? null;

  while (
    estimateMessagesTokens(
      buildProviderMessages({ ...input, recentProviderMessages: keptRecentMessages }),
    ) > input.inputBudget
  ) {
    const dropIndex = keptRecentMessages.findIndex(
      (message) => message !== protectedNewestUserMessage,
    );

    if (dropIndex === -1) {
      break;
    }

    keptRecentMessages.splice(dropIndex, 1);
  }

  return keptRecentMessages;
}

function fitRequiredMessagesToBudget(input: {
  readonly messages: readonly ProviderChatMessage[];
  readonly systemMessage: ProviderChatMessage;
  readonly inputBudget: number;
}): ProviderChatMessage[] {
  let fittedMessages = [...input.messages];

  if (estimateMessagesTokens(fittedMessages) <= input.inputBudget) {
    return fittedMessages;
  }

  const protectedNewestUserIndex = findNewestProviderUserMessageIndex(fittedMessages);

  if (protectedNewestUserIndex !== -1) {
    const protectedNewestUserMessage = fittedMessages[protectedNewestUserIndex];

    if (protectedNewestUserMessage !== undefined) {
      fittedMessages = trimProviderMessageAtIndexToFit({
        messages: fittedMessages,
        messageIndex: protectedNewestUserIndex,
        inputBudget: input.inputBudget,
        minimumContentTokens: estimateRequiredPrefixTokens(protectedNewestUserMessage.content),
      });
    }
  }

  if (estimateMessagesTokens(fittedMessages) <= input.inputBudget) {
    return fittedMessages;
  }

  const systemMessageIndex = fittedMessages.indexOf(input.systemMessage);

  if (systemMessageIndex !== -1) {
    fittedMessages = trimProviderMessageAtIndexToFit({
      messages: fittedMessages,
      messageIndex: systemMessageIndex,
      inputBudget: input.inputBudget,
    });
  }

  return fittedMessages;
}

function findNewestProviderUserMessageIndex(messages: readonly ProviderChatMessage[]): number {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === 'user') {
      return index;
    }
  }

  return -1;
}

function trimProviderMessageAtIndexToFit(input: {
  readonly messages: readonly ProviderChatMessage[];
  readonly messageIndex: number;
  readonly inputBudget: number;
  readonly minimumContentTokens?: number;
}): ProviderChatMessage[] {
  const message = input.messages[input.messageIndex];

  if (message === undefined) {
    return [...input.messages];
  }

  const messagesWithEmptyTarget = input.messages.map((item, index) =>
    index === input.messageIndex ? { ...item, content: '' } : item,
  );
  const availableContentTokens =
    input.inputBudget - estimateMessagesTokens(messagesWithEmptyTarget);
  const contentBudget = Math.max(input.minimumContentTokens ?? 1, availableContentTokens);
  const trimmedContent = trimRequiredMessageContent(message.content, contentBudget);

  return input.messages.map((item, index) =>
    index === input.messageIndex ? { ...item, content: trimmedContent } : item,
  );
}

const REQUIRED_PREFIX_TOKEN_CAP = 8;

function estimateRequiredPrefixTokens(content: string): number {
  const prefix = content.trimStart().match(/^\S+/)?.[0] ?? '';

  if (prefix.length === 0) {
    return 1;
  }

  return Math.min(REQUIRED_PREFIX_TOKEN_CAP, estimateTextTokens(prefix));
}

function trimRequiredMessageContent(content: string, maxTokens: number): string {
  const trimmed = trimTextToTokenBudget(content, Math.max(1, maxTokens)).content;

  if (trimmed.trim().length > 0) {
    return trimmed;
  }

  return content.trim().slice(0, 1);
}
