import type { MessageRow } from '@main/db/schema';

export type StorySceneCheckpointRangeMode = 'play' | 'completion';

export type StorySceneCheckpointRange = {
  readonly rangeStartMessageId: string;
  readonly rangeEndMessageId: string;
  readonly turnStart: number;
  readonly turnEnd: number;
};

type StoryTurn = {
  readonly index: number;
  readonly user: MessageRow;
  readonly assistant: MessageRow;
};

export function selectStorySceneCheckpointRange(input: {
  readonly messages: readonly MessageRow[];
  readonly latestCheckpointEndMessageId?: string | null;
  readonly minClosedTurns?: number;
  readonly mode: StorySceneCheckpointRangeMode;
}): StorySceneCheckpointRange | null {
  const minClosedTurns = input.minClosedTurns ?? 2;
  const turns = buildStoryTurns(input.messages);
  const sealedTurns = input.mode === 'completion' ? turns : turns.slice(0, -1);
  const latestCheckpointIndex =
    input.latestCheckpointEndMessageId === undefined || input.latestCheckpointEndMessageId === null
      ? -1
      : sealedTurns.findIndex((turn) => turn.assistant.id === input.latestCheckpointEndMessageId);
  const availableTurns = sealedTurns.slice(latestCheckpointIndex + 1);

  if (availableTurns.length < minClosedTurns) {
    return null;
  }

  const selectedTurns =
    input.mode === 'completion' ? availableTurns : availableTurns.slice(0, minClosedTurns);
  const firstTurn = selectedTurns[0];
  const lastTurn = selectedTurns.at(-1);

  if (firstTurn === undefined || lastTurn === undefined) {
    return null;
  }

  return {
    rangeStartMessageId: firstTurn.user.id,
    rangeEndMessageId: lastTurn.assistant.id,
    turnStart: firstTurn.index,
    turnEnd: lastTurn.index,
  };
}

function buildStoryTurns(messages: readonly MessageRow[]): StoryTurn[] {
  const completedStoryMessages = [...messages]
    .filter(
      (message) =>
        message.status === 'complete' && (message.role === 'user' || message.role === 'assistant'),
    )
    .sort((left, right) => left.order_index - right.order_index);
  const turns: StoryTurn[] = [];

  for (let index = 0; index < completedStoryMessages.length - 1; index += 1) {
    const user = completedStoryMessages[index];
    const assistant = completedStoryMessages[index + 1];

    if (user?.role !== 'user' || assistant?.role !== 'assistant') {
      continue;
    }

    turns.push({
      index: turns.length + 1,
      user,
      assistant,
    });
    index += 1;
  }

  return turns;
}
