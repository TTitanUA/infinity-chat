export type VisionAttachmentReason = 'chat-model-missing' | 'model-unavailable';

export type VisionAttachmentMetadata =
  | { readonly available: true }
  | { readonly available: false; readonly reason: VisionAttachmentReason };

type ProjectLike = {
  readonly chat_model_id: string | null;
};

type ModelLike = {
  readonly id: string;
  readonly model_type: string;
  readonly supports_vision: boolean | number;
};

function isDbTrue(value: boolean | number): boolean {
  return value === true || value === 1;
}

export function resolveVisionAttachmentMetadata(input: {
  readonly project: ProjectLike;
  readonly models: readonly ModelLike[];
}): VisionAttachmentMetadata {
  if (input.project.chat_model_id === null) {
    return { available: false, reason: 'chat-model-missing' };
  }

  const model = input.models.find((candidate) => candidate.id === input.project.chat_model_id);

  if (model === undefined || (model.model_type !== 'vision' && !isDbTrue(model.supports_vision))) {
    return { available: false, reason: 'model-unavailable' };
  }

  return { available: true };
}
