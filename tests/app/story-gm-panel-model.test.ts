import { describe, expect, it } from 'vitest';
import {
  gmAddConditionEdit,
  gmAddGoalEdit,
  gmClearConditionEdit,
  gmCloseGoalEdit,
  gmRevealDefaultValue,
  gmSetPositionEdit,
} from '@features/story/session/story-gm-panel-model';
import { deriveStorySceneGoalId } from '@shared/story-state';

describe('story GM panel model', () => {
  it('builds a position upsert, omitting an empty pose', () => {
    expect(gmSetPositionEdit('anna', '  у окна  ', '  стоит  ')).toEqual({
      positions: [{ entityId: 'anna', where: 'у окна', pose: 'стоит' }],
    });
    expect(gmSetPositionEdit('anna', 'у окна', '   ')).toEqual({
      positions: [{ entityId: 'anna', where: 'у окна' }],
    });
  });

  it('builds add/clear condition deltas', () => {
    expect(gmAddConditionEdit('anna', '  отравлена  ', '  тяжёлое  ')).toEqual({
      conditionDeltas: [
        { entityId: 'anna', op: 'add', tag: 'отравлена', since: 0, severity: 'тяжёлое' },
      ],
    });
    expect(gmAddConditionEdit('anna', 'ранена', '')).toEqual({
      conditionDeltas: [{ entityId: 'anna', op: 'add', tag: 'ранена', since: 0 }],
    });
    expect(gmClearConditionEdit('anna', 'испуг')).toEqual({
      conditionDeltas: [{ entityId: 'anna', op: 'clear', tag: 'испуг' }],
    });
  });

  it('builds a goal add whose id matches the shared derivation, and a close by id', () => {
    const edit = gmAddGoalEdit('anna', '  увести игрока  ');
    const expectedId = deriveStorySceneGoalId('увести игрока');

    expect(edit).toEqual({
      goalDeltas: [{ entityId: 'anna', op: 'add', id: expectedId, text: 'увести игрока', since: 0 }],
    });
    expect(gmCloseGoalEdit('anna', expectedId)).toEqual({
      goalDeltas: [{ entityId: 'anna', op: 'close', id: expectedId }],
    });
  });

  it('derives a truthful reveal default from L1 attributes', () => {
    expect(gmRevealDefaultValue({ age: 40 }, 'age')).toBe('40');
    expect(gmRevealDefaultValue({ role: '  капитан  ' }, 'role')).toBe('капитан');
    expect(gmRevealDefaultValue({ traits: ['храбрый', 'скрытный'] }, 'traits')).toBe(
      'храбрый, скрытный',
    );
    expect(gmRevealDefaultValue({}, 'missing')).toBe('');
    expect(gmRevealDefaultValue(undefined, 'age')).toBe('');
  });
});
