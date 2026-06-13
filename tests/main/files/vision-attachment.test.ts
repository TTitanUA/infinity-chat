import { describe, expect, it } from 'vitest';
import { resolveVisionAttachmentMetadata } from '@main/files/vision-attachment';

describe('vision attachment metadata', () => {
  it('marks images available when the selected chat model supports vision', () => {
    expect(
      resolveVisionAttachmentMetadata({
        project: { chat_model_id: 'model-1' },
        models: [
          {
            id: 'model-1',
            model_type: 'chat',
            supports_vision: true,
          },
        ],
      }),
    ).toEqual({ available: true });
  });

  it('keeps image attachments local but explains missing vision support', () => {
    expect(
      resolveVisionAttachmentMetadata({
        project: { chat_model_id: 'model-1' },
        models: [{ id: 'model-1', model_type: 'chat', supports_vision: false }],
      }),
    ).toEqual({ available: false, reason: 'model-unavailable' });
  });

  it('explains missing chat model selection', () => {
    expect(
      resolveVisionAttachmentMetadata({ project: { chat_model_id: null }, models: [] }),
    ).toEqual({ available: false, reason: 'chat-model-missing' });
  });
});
