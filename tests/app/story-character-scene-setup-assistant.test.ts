import { describe, expect, it } from 'vitest';
import { parseCharacterSceneSetupPatchToolCall } from '@features/story/story-character-scene-setup-assistant-tools';
import { applyCharacterSceneSetupPatch } from '@features/story/story-character-scene-setup-proposals';

describe('character scene-setup assistant tool', () => {
  it('parses a flat scene-setup patch tool call (lists deduped, string lists split)', () => {
    const toolCall = parseCharacterSceneSetupPatchToolCall(
      JSON.stringify({
        tool: 'character.propose_scene_setup_patch',
        summary: 'Подготовка Милы',
        goals: ['разговорить героя', 'разговорить героя'],
        positionWhere: 'у окна',
        positionPose: 'сидит',
        conditions: 'встревожена, в халате',
      }),
    );

    expect(toolCall).toEqual({
      summary: 'Подготовка Милы',
      patch: {
        conditions: ['встревожена', 'в халате'],
        goals: ['разговорить героя'],
        positionPose: 'сидит',
        positionWhere: 'у окна',
      },
    });
  });

  it('returns null for a non-matching tool, empty patch, or non-JSON', () => {
    expect(
      parseCharacterSceneSetupPatchToolCall(JSON.stringify({ tool: 'scene.propose_patch' })),
    ).toBeNull();
    expect(
      parseCharacterSceneSetupPatchToolCall(
        JSON.stringify({ tool: 'character.propose_scene_setup_patch', summary: 'x' }),
      ),
    ).toBeNull();
    expect(parseCharacterSceneSetupPatchToolCall('not json at all')).toBeNull();
  });
});

describe('applyCharacterSceneSetupPatch', () => {
  it('appends list fields without duplicates and overwrites position when present', () => {
    const next = applyCharacterSceneSetupPatch(
      { conditionsText: 'устал', goalsText: 'выспаться', pose: 'стоит', where: 'у двери' },
      { goals: ['выспаться', 'поесть'], conditions: ['голоден'], positionWhere: 'у окна' },
    );

    expect(next).toEqual({
      conditionsText: 'устал\nголоден',
      goalsText: 'выспаться\nпоесть',
      pose: 'стоит',
      where: 'у окна',
    });
  });

  it('leaves fields untouched when patch omits them', () => {
    const fields = { conditionsText: 'a', goalsText: 'b', pose: 'c', where: 'd' };

    expect(applyCharacterSceneSetupPatch(fields, {})).toEqual(fields);
  });
});
