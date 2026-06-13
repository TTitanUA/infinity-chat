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

    expect(directory).toContain('Макс (роль: Максим, ref: CH_MAKSIM_1)');
    expect(directory).toContain('label=Максим');
    expect(directory).toContain('refSlug=CH_MAKSIM_1');
    expect(directory).toContain('type=персонаж');
    expect(directory).toContain('summary=младший брат');
    expect(directory).not.toContain('id=character-maxim');
    expect(directory).not.toContain('Скрытый');
  });

  it('uses narrative character names as primary relation prompt references', () => {
    const directory = formatStoryEntitiesForRelationPrompt([
      entity({
        attributes: { name: 'Артем' } satisfies Record<string, JsonValue>,
        label: 'Протагонист',
        refSlug: 'CH_PROTAGONIST_1',
      }),
      entity({
        attributes: { name: 'Алина' } satisfies Record<string, JsonValue>,
        id: 'character-sister',
        label: 'Сестра',
        refSlug: 'CH_SESTRA_1',
      }),
    ]);

    expect(directory).toContain('Артем (роль: Протагонист, ref: CH_PROTAGONIST_1)');
    expect(directory).toContain('Алина (роль: Сестра, ref: CH_SESTRA_1)');
    expect(directory).toContain('label=Протагонист');
    expect(directory).toContain('label=Сестра');
    expect(directory).toContain('name=Артем');
    expect(directory).toContain('name=Алина');
    expect(directory).not.toContain('- Протагонист (ref: CH_PROTAGONIST_1)');
    expect(directory).not.toContain('- Сестра (ref: CH_SESTRA_1)');
  });

  it('formats compact matrix participants with optional names', () => {
    expect(
      formatRelationMatrixParticipantCompact(
        entity({
          attributes: { name: 'Макс' } satisfies Record<string, JsonValue>,
        }),
      ),
    ).toBe(
      'Макс (роль: Максим, ref: CH_MAKSIM_1) | refSlug=CH_MAKSIM_1 | label=Максим | персонаж',
    );
  });
});
