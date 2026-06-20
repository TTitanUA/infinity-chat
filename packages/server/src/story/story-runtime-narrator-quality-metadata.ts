import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { MessageRow } from '@main/db/schema';
import {
  evaluateStoryNarrativeQuality,
  type StoryNarrativeQualityDiagnostics,
} from './story-runtime-narrative-quality';

export async function updateStoryNarrativeQualityMetadata(input: {
  readonly repositories: Repositories;
  readonly assistantMessage: MessageRow;
}): Promise<MessageRow> {
  const diagnostics = evaluateStoryNarrativeQuality(input.assistantMessage.content);

  if (diagnostics.status === 'ok') {
    return input.assistantMessage;
  }

  return input.repositories.messages.updateMessage({
    id: input.assistantMessage.id,
    metadata: mergeStoryNarrativeQualityMetadata(
      readMessageMetadata(input.assistantMessage),
      diagnostics,
    ),
  });
}

function mergeStoryNarrativeQualityMetadata(
  metadata: Record<string, unknown>,
  diagnostics: StoryNarrativeQualityDiagnostics,
): Record<string, unknown> {
  const story = isRecord(metadata.story) ? metadata.story : {};

  return {
    ...metadata,
    story: {
      ...story,
      narrativeQuality: diagnostics,
    },
  };
}

function readMessageMetadata(message: MessageRow): Record<string, unknown> {
  const metadata = decodeJson<unknown>(message.metadata_json);

  return isRecord(metadata) ? metadata : {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
