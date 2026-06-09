import { describe, expect, it } from 'vitest';
import { toStorySessionUserFacingError } from '@features/story/session/story-session-screen-errors';

describe('story session screen errors', () => {
  it('returns embedded user-facing errors and falls back for unknown failures', () => {
    expect(
      toStorySessionUserFacingError(
        {
          userFacing: {
            code: 'story-runtime-error',
            message: 'Провайдер недоступен.',
          },
        },
        'Не удалось выполнить действие.',
      ),
    ).toEqual({
      code: 'story-runtime-error',
      message: 'Провайдер недоступен.',
    });

    expect(
      toStorySessionUserFacingError(new Error('raw'), 'Не удалось выполнить действие.'),
    ).toEqual({
      code: 'internal',
      message: 'Не удалось выполнить действие.',
    });
  });
});
