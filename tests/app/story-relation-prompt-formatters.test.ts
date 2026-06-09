import { describe, expect, it } from 'vitest';
import type { JsonValue } from '@shared/ipc';
import type { StoryRelationAiEntity } from '@features/story/story-relation-ai-tools';
import {
  formatRelationMatrixParticipantCompact,
  formatStoryEntitiesForRelationPrompt,
} from '@features/story/story-relation-prompt-formatters';

function entity(overrides: Partial<StoryRelationAiEntity> = {}): StoryRelationAiEntity {
  return {
    attributes: {},
    id: 'character-maxim',
    kindId: 'character',
    label: 'Максим',
    refSlug: 'CH_MAKSIM_1',
    status: 'active',
    summary: '',
    ...overrides,
  };
}

describe('story relation prompt formatters', () => {
  it('formats active relation prompt entities with refSlug and without internal ids', () => {
    const directory = formatStoryEntitiesForRelationPrompt([
      entity({
        attributes: { name: 'Макс' } satisfies Record<string, JsonValue>,
        summary: 'младший брат',
      }),
      entity({
        id: 'character-hidden',
        label: 'Скрытый',
        refSlug: 'CH_HIDDEN_1',
        status: 'archived',
      }),
    ]);

    expect(directory).toContain('Максим (CH_MAKSIM_1)');
    expect(directory).toContain('refSlug=CH_MAKSIM_1');
    expect(directory).toContain('type=персонаж');
    expect(directory).toContain('summary=младший брат');
    expect(directory).not.toContain('id=character-maxim');
    expect(directory).not.toContain('Скрытый');
  });

  it('formats compact matrix participants with optional names', () => {
    expect(
      formatRelationMatrixParticipantCompact(
        entity({
          attributes: { name: 'Старший брат' } satisfies Record<string, JsonValue>,
        }),
      ),
    ).toBe('Максим (CH_MAKSIM_1) | refSlug=CH_MAKSIM_1 | name=Старший брат | персонаж');
  });
});
