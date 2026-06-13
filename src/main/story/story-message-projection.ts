import type { MessageRow } from '@main/db/schema';
import {
  splitStoryAgenticInput,
  type StoryAgenticInputSplit,
} from '@shared/story-agentic-input';

export type StoryUserInputProjection = StoryAgenticInputSplit & {
  readonly publicTranscript: string;
  readonly playerPrivateSelf: string;
  readonly directorOoc: string;
  readonly memoryVisible: string;
  readonly memoryPrivatePlayer: string;
};

export function projectStoryUserInput(content: string): StoryUserInputProjection {
  const split = splitStoryAgenticInput(content);
  const publicTranscript = publicTranscriptOrPlaceholder(split);

  return {
    ...split,
    publicTranscript,
    playerPrivateSelf: split.playerSelfReport,
    directorOoc: split.oocDirective,
    memoryVisible: publicTranscript,
    memoryPrivatePlayer: split.playerSelfReport,
  };
}

export function projectStoryUserContentForPublicTranscript(content: string): string {
  return projectStoryUserInput(content).publicTranscript;
}

export function projectStoryUserContentForMemoryVisible(content: string): string {
  return projectStoryUserInput(content).memoryVisible;
}

export function projectStoryMessageForPublicTranscript<T extends MessageRow>(message: T): T {
  if (message.role !== 'user') {
    return message;
  }

  return withProjectedContent(message, projectStoryUserContentForPublicTranscript(message.content));
}

export function projectStoryMessageForMemoryVisible<T extends MessageRow>(message: T): T {
  if (message.role !== 'user') {
    return message;
  }

  return withProjectedContent(message, projectStoryUserContentForMemoryVisible(message.content));
}

export function projectStoryMessagesForPublicTranscript<T extends MessageRow>(
  messages: readonly T[],
): T[] {
  return messages.map((message) => projectStoryMessageForPublicTranscript(message));
}

export function projectStoryMessagesForMemoryVisible<T extends MessageRow>(
  messages: readonly T[],
): T[] {
  return messages.map((message) => projectStoryMessageForMemoryVisible(message));
}

function publicTranscriptOrPlaceholder(split: StoryAgenticInputSplit): string {
  const publicAction = split.playerAction.trim();

  if (publicAction.length > 0) {
    return publicAction;
  }

  const hasPrivateSelf = split.playerSelfReport.trim().length > 0;
  const hasDirectorOoc = split.oocDirective.trim().length > 0;

  if (hasPrivateSelf && hasDirectorOoc) {
    return '[только приватное состояние игрока и режиссерская инструкция]';
  }

  if (hasPrivateSelf) {
    return '[только приватное состояние игрока]';
  }

  if (hasDirectorOoc) {
    return '[только режиссерская инструкция]';
  }

  return '';
}

function withProjectedContent<T extends MessageRow>(message: T, content: string): T {
  if (message.content === content) {
    return message;
  }

  return {
    ...message,
    content,
  };
}
