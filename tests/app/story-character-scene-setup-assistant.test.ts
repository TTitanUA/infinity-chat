import { describe, expect, it } from 'vitest';
import {
  parseCharacterRecallToolCall,
  parseCharacterSceneSetupPatchToolCall,
} from '@features/story/story-character-scene-setup-assistant-tools';
import type { StoryCharacterSceneKnowledge } from '@features/story/story-character-scene-setup-assistant-prompt';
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
    projectTitle: 'Деревня',
    ...overrides,
  };
}

describe('character scene-setup assistant prompt', () => {
  it('builds a first-person in-character role-play prompt with the character card', () => {
    const prompt = buildCharacterSceneSetupAssistantPrompt(storyProject(), setupProfile());

    expect(prompt).toContain('Ты — Макс');
    expect(prompt).toContain('ОТ ПЕРВОГО ЛИЦА');
    expect(prompt).toContain('CH_MAKS_1');
    expect(prompt).toContain('Характер: дерзкий; уверенный');
    expect(prompt).toContain('Первый вечер Артёма в деревне.');
    // Режим редактора-ассистента убран — остался только отыгрыш персонажа.
    expect(prompt).not.toContain('AI ассистент подготовки ОДНОГО персонажа');
    // В роли всё ещё доступен tool заполнения подготовки.
    expect(prompt).toContain('character.propose_scene_setup_patch');
  });

  it('states up front that the author is the one talking to the character', () => {
    const prompt = buildCharacterSceneSetupAssistantPrompt(storyProject(), setupProfile());

    expect(prompt).toContain('С ТОБОЙ ГОВОРИТ АВТОР');
  });

  it('falls back to the label when the character has no name', () => {
    const prompt = buildCharacterSceneSetupAssistantPrompt(
      storyProject(),
      setupProfile({ characterName: '' }),
    );

    expect(prompt).toContain('Ты — Лидер компании');
  });

  it('documents the RAG recall tool so the character can pull memories', () => {
    const prompt = buildCharacterSceneSetupAssistantPrompt(storyProject(), setupProfile());

    expect(prompt).toContain('character.recall_memories');
    expect(prompt).toContain('ВСПОМНИТЬ');
  });

  it('injects server-assembled knowledge (profile/subjective/relations/canon/memories)', () => {
    const knowledge: StoryCharacterSceneKnowledge = {
      profileContext: 'Контекст профилей истории:\n- Макс: дерзкий лидер',
      subjectiveContext: 'Субъективный контекст персонажа:\nДрайв: доказать своё',
      relationFacts: ['Макс → Алина: сестра'],
      canonContext: 'Контекст канона истории:\nСущности:\n- [character] Алина',
      memories: ['Год назад Макс поссорился с отцом'],
    };

    const prompt = buildCharacterSceneSetupAssistantPrompt(storyProject(), setupProfile(), knowledge);

    // Серверный firewall-профиль вытесняет карточку из сырых атрибутов.
    expect(prompt).toContain('Контекст профилей истории:\n- Макс: дерзкий лидер');
    expect(prompt).toContain('Драйв: доказать своё');
    expect(prompt).toContain('Макс → Алина: сестра');
    expect(prompt).toContain('Контекст канона истории:');
    expect(prompt).toContain('Год назад Макс поссорился с отцом');
  });
});

describe('character recall tool', () => {
  it('parses a recall tool call with a non-empty query', () => {
    expect(
      parseCharacterRecallToolCall(
        JSON.stringify({ tool: 'character.recall_memories', query: 'что было с Элидасом' }),
      ),
    ).toEqual({ query: 'что было с Элидасом' });
  });

  it('returns null for a wrong tool, empty query, or non-JSON', () => {
    expect(
      parseCharacterRecallToolCall(
        JSON.stringify({ tool: 'character.propose_scene_setup_patch', summary: 'x' }),
      ),
    ).toBeNull();
    expect(
      parseCharacterRecallToolCall(
        JSON.stringify({ tool: 'character.recall_memories', query: '   ' }),
      ),
    ).toBeNull();
    expect(parseCharacterRecallToolCall('просто реплика без tool')).toBeNull();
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

    // Устаревший positionWhere (Ф7) парсер молча игнорирует — в patch его нет.
    expect(toolCall).toEqual({
      summary: 'Подготовка Милы',
      patch: {
        conditions: ['встревожена', 'в халате'],
        goals: ['разговорить героя'],
        positionPose: 'сидит',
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
      { conditionsText: 'устал', goalsText: 'выспаться', pose: 'стоит' },
      { goals: ['выспаться', 'поесть'], conditions: ['голоден'], positionPose: 'сидит у двери' },
    );

    expect(next).toEqual({
      conditionsText: 'устал; голоден',
      goalsText: 'выспаться\nпоесть',
      pose: 'сидит у двери',
    });
  });

  it('appendUniqueTags normalizes ; , and newline separators to "; " and dedupes', () => {
    expect(appendUniqueTags('спокоен, уверен', ['Спокоен', 'в летней одежде'])).toBe(
      'спокоен; уверен; в летней одежде',
    );
    expect(appendUniqueTags('встревожен\nв халате', [])).toBe('встревожен; в халате');
  });

  it('leaves fields untouched when patch omits them', () => {
    const fields = { conditionsText: 'a', goalsText: 'b', pose: 'c' };

    expect(applyCharacterSceneSetupPatch(fields, {})).toEqual(fields);
  });
});
