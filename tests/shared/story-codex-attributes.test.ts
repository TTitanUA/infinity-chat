import { describe, expect, it } from 'vitest';
import {
  buildStoryEntityAttributes,
  storyCanonAttributeBuildConfig,
  storyStorylineAttributeBuildConfig,
} from '@shared/story-codex-attributes';

describe('story-codex-attributes', () => {
  it('builds canon attributes, trimming fields and preserving unknown keys', () => {
    const attributes = buildStoryEntityAttributes({
      draft: {
        contradictions: '',
        evidence: '',
        extras: '',
        fact: '  Цель обряда — привязать Алину.  ',
        implications: '',
        profileStatus: 'confirmed',
        scope: 'семья',
        source: '',
        status: 'секрет',
        customField: '  заметка  ',
      },
      existingAttributes: { extras: 'remove me', fact: 'old', legacy: 'keep' },
      name: 'Цель обряда',
      profileStatus: 'confirmed',
      sourceNodeId: 'canon-node-1',
      config: storyCanonAttributeBuildConfig,
    });

    expect(attributes).toEqual({
      customField: 'заметка',
      fact: 'Цель обряда — привязать Алину.',
      legacy: 'keep',
      name: 'Цель обряда',
      profileStatus: 'confirmed',
      scope: 'семья',
      sourceNodeId: 'canon-node-1',
      status: 'секрет',
      storyCanonProfileVersion: 1,
    });
  });

  it('builds storyline attributes, dropping legacy keys and keeping status as profile status only', () => {
    const attributes = buildStoryEntityAttributes({
      draft: {
        beats: '',
        engine: '  новое давление  ',
        extras: '',
        state: 'активна',
        status: 'confirmed',
      },
      existingAttributes: {
        beats: 'remove me',
        conflict: 'legacy conflict',
        legacy: 'keep',
        status: 'legacy status',
      },
      name: 'Доверие семьи',
      profileStatus: 'confirmed',
      sourceNodeId: 'storyline-node-1',
      config: storyStorylineAttributeBuildConfig,
    });

    expect(attributes).toEqual({
      engine: 'новое давление',
      legacy: 'keep',
      name: 'Доверие семьи',
      profileStatus: 'confirmed',
      sourceNodeId: 'storyline-node-1',
      state: 'активна',
      storyLineProfileVersion: 2,
    });
  });
});
