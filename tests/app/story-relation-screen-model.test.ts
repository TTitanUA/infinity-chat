import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  clampRelationStrength,
  createRelationAttributes,
  createRelationForm,
  formatStoryEntityRef,
  getRelationDeleteErrorMessage,
  getRelationSaveErrorMessage,
} from '@features/story/story-relation-screen-model';

type StoryEntity = IpcResponse<'storyCodex:listEntities'>[number];
type StoryRelation = IpcResponse<'storyCodex:listRelations'>[number];

const timestamp = '2026-06-08T12:00:00.000Z';

describe('story relation screen model', () => {
  it('normalizes relation row attributes into the editable form draft', () => {
    const form = createRelationForm(
      relation({
        attributes: {
          dynamics: ['старый долг', 'новое доверие'],
          evidence: true,
          notes: null,
          summary: 'Соседи по старому дому.',
          tension: 2,
        },
        relationType: 'союзники',
        strength: 130,
        visibility: 'private',
      }),
    );

    expect(form).toEqual({
      attributes: {
        dynamics: 'старый долг; новое доверие',
        evidence: 'true',
        notes: '',
        summary: 'Соседи по старому дому.',
        tension: '2',
      },
      relationType: 'союзники',
      sourceEntityId: 'character-anna',
      strength: '130',
      targetEntityId: 'location-house',
      visibility: 'private',
    });
  });

  it('builds trimmed save attributes and removes blank relation fields', () => {
    const form = createRelationForm(relation());

    expect(
      createRelationAttributes(
        {
          dynamics: 'old dynamics',
          legacy: 'keep',
          notes: 'remove me',
          summary: 'old summary',
        },
        {
          ...form,
          attributes: {
            dynamics: '',
            evidence: '  общее письмо  ',
            notes: '   ',
            summary: '  доверяют ключу  ',
            tension: '  скрытое напряжение  ',
          },
        },
      ),
    ).toEqual({
      evidence: 'общее письмо',
      legacy: 'keep',
      summary: 'доверяют ключу',
      tension: 'скрытое напряжение',
    });
  });

  it('clamps relation strength to the allowed editor range', () => {
    expect(clampRelationStrength(-150)).toBe(-100);
    expect(clampRelationStrength(42)).toBe(42);
    expect(clampRelationStrength(150)).toBe(100);
    expect(clampRelationStrength(Number.NaN)).toBe(0);
  });

  it('formats story entity references with ref slugs', () => {
    expect(formatStoryEntityRef(entity())).toBe('Анна (CH_ANNA_1)');
  });

  it('uses operation-specific fallback error messages', () => {
    expect(getRelationSaveErrorMessage('bad')).toBe('Не удалось сохранить связь.');
    expect(getRelationDeleteErrorMessage('bad')).toBe('Не удалось удалить связь.');
    expect(getRelationSaveErrorMessage(new Error('provider failed'))).toBe('provider failed');
  });
});

function entity(overrides: Partial<StoryEntity> = {}): StoryEntity {
  return {
    id: 'character-anna',
    projectId: 'project-1',
    kindId: 'character',
    label: 'Анна',
    summary: 'Соседка.',
    visibility: 'assistant-visible',
    attributes: {},
    refSlug: 'CH_ANNA_1',
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function relation(overrides: Partial<StoryRelation> = {}): StoryRelation {
  return {
    id: 'relation-1',
    projectId: 'project-1',
    sourceEntityId: 'character-anna',
    targetEntityId: 'location-house',
    relationType: 'живет рядом',
    summary: '',
    visibility: 'assistant-visible',
    attributes: {},
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}
