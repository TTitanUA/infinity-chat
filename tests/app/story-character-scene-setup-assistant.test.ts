import { describe, expect, it } from 'vitest';
import { parseCharacterSceneSetupPatchToolCall } from '@features/story/story-character-scene-setup-assistant-tools';
import {
  appendUniqueTags,
  applyCharacterSceneSetupPatch,
} from '@features/story/story-character-scene-setup-proposals';
import {
  buildCharacterSceneSetupAssistantPrompt,
  type StoryCharacterSceneSetupProfile,
} from '@features/story/story-character-scene-setup-assistant-prompt';
import type { StoryProject } from '@features/story/story-scene-assistant-drawer-model';

const timestamp = '2026-06-20T10:00:00.000Z';

function storyProject(overrides: Partial<StoryProject> = {}): StoryProject {
  return {
    id: 'project-1',
    title: 'Деревня',
    type: 'interactive-story',
    description: '',
    createdAt: timestamp,
    updatedAt: timestamp,
    lastOpenedAt: null,
    storyDraft: '',
    storySetup: {
      templateId: 'slice-of-life',
      templateName: 'Slice of life',
      parameters: {},
      canvasLayout: null,
    },
    ...overrides,
  };
}

function setupProfile(
  overrides: Partial<StoryCharacterSceneSetupProfile> = {},
): StoryCharacterSceneSetupProfile {
  return {
    characterAttributes: { role: 'лидер компании', personality: 'дерзкий; уверенный' },
    characterLabel: 'Лидер компании',
    characterName: 'Макс',
    characterRefSlug: 'CH_MAKS_1',
    characterSummary: 'Связующее звено между детьми и традициями.',
    conditionsText: '',
    goalsText: '',
    location: 'Мостки у реки',
    openingSituation: 'Первый вечер Артёма в деревне.',
    positionPose: '',
    positionWhere: '',
    projectTitle: 'Деревня',
    ...overrides,
  };
}

describe('character scene-setup assistant prompt', () => {
  it('feeds the character name and attributes in the default editor mode', () => {
    const prompt = buildCharacterSceneSetupAssistantPrompt(storyProject(), setupProfile());

    expect(prompt).toContain('AI ассистент подготовки ОДНОГО персонажа');
    expect(prompt).toContain('Макс');
    expect(prompt).toContain('CH_MAKS_1');
    expect(prompt).toContain('Характер: дерзкий; уверенный');
  });

  it('switches to a first-person in-character role-play prompt', () => {
    const prompt = buildCharacterSceneSetupAssistantPrompt(storyProject(), setupProfile(), {
      inCharacter: true,
    });

    expect(prompt).toContain('Ты — Макс');
    expect(prompt).toContain('ОТ ПЕРВОГО ЛИЦА');
    expect(prompt).not.toContain('AI ассистент подготовки ОДНОГО персонажа');
    // В роли всё ещё доступен tool заполнения подготовки.
    expect(prompt).toContain('character.propose_scene_setup_patch');
    expect(prompt).toContain('Первый вечер Артёма в деревне.');
  });

  it('falls back to the label when the character has no name', () => {
    const prompt = buildCharacterSceneSetupAssistantPrompt(
      storyProject(),
      setupProfile({ characterName: '' }),
      { inCharacter: true },
    );

    expect(prompt).toContain('Ты — Лидер компании');
  });
});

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
  it('appends goals per line and condition tags via "; " without duplicates', () => {
    const next = applyCharacterSceneSetupPatch(
      { conditionsText: 'устал', goalsText: 'выспаться', pose: 'стоит', where: 'у двери' },
      { goals: ['выспаться', 'поесть'], conditions: ['голоден'], positionWhere: 'у окна' },
    );

    expect(next).toEqual({
      conditionsText: 'устал; голоден',
      goalsText: 'выспаться\nпоесть',
      pose: 'стоит',
      where: 'у окна',
    });
  });

  it('appendUniqueTags normalizes ; , and newline separators to "; " and dedupes', () => {
    expect(appendUniqueTags('спокоен, уверен', ['Спокоен', 'в летней одежде'])).toBe(
      'спокоен; уверен; в летней одежде',
    );
    expect(appendUniqueTags('встревожен\nв халате', [])).toBe('встревожен; в халате');
  });

  it('leaves fields untouched when patch omits them', () => {
    const fields = { conditionsText: 'a', goalsText: 'b', pose: 'c', where: 'd' };

    expect(applyCharacterSceneSetupPatch(fields, {})).toEqual(fields);
  });
});
