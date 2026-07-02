import { describe, expect, it } from 'vitest';
import {
  isStoryParameterGenreNsfw,
  storyParameterPresets,
  storyParametersSchema,
} from '@shared/story-settings';

describe('story parameter presets', () => {
  it('parses every preset with the story parameters schema', () => {
    for (const preset of storyParameterPresets) {
      const parsed = storyParametersSchema.safeParse(preset.parameters);

      expect(parsed.success, `preset ${preset.id} must satisfy storyParametersSchema`).toBe(true);
    }
  });

  it('keeps preset ids unique', () => {
    const ids = storyParameterPresets.map((preset) => preset.id);

    expect(new Set(ids).size).toBe(ids.length);
  });

  it('does not include NSFW genres in any preset', () => {
    for (const preset of storyParameterPresets) {
      const nsfwGenres = preset.parameters.genres.filter((genre) =>
        isStoryParameterGenreNsfw(genre),
      );

      expect(nsfwGenres, `preset ${preset.id} must not use NSFW genres`).toEqual([]);
    }
  });

  it('provides title and tagline for every preset', () => {
    for (const preset of storyParameterPresets) {
      expect(preset.title.length).toBeGreaterThan(0);
      expect(preset.tagline.length).toBeGreaterThan(0);
    }
  });
});
