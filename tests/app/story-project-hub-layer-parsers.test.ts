import { describe, expect, it } from 'vitest';
import {
  STORY_CHARACTER_VALIDATE_CANDIDATES_TOOL_NAME,
  STORY_GROUP_NORMALIZE_TOOL_NAME,
  STORY_STORYLINE_NORMALIZE_TOOL_NAME,
} from '@features/story/story-project-hub-layer-prompts';
import {
  createCanonCandidatesFromToolCall,
  createCharacterCandidatesFromToolCall,
  parseCanonCandidateToolCall,
  parseCharacterCandidateToolCall,
  parseCharacterProfileNormalizationToolCall,
  parseGroupProfileNormalizationToolCall,
  parseStorylineProfileNormalizationToolCall,
  type StoryProfileFieldForParsing,
} from '@features/story/story-project-hub-layer-parsers';
import type { StoryCodexEntity } from '@features/story/story-project-hub-map-model';

const storyEntity = (overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity => ({
  attributes: {},
  createdAt: '2026-05-18T07:50:00.000Z',
  id: 'character-nika',
  kindId: 'character',
  label: 'Ника',
  projectId: 'project-1',
  refSlug: 'CH_NIKA_1',
  status: 'active',
  summary: 'Ищет тайный ход.',
  updatedAt: '2026-05-18T07:50:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

const profileField = (
  overrides: Partial<StoryProfileFieldForParsing> = {},
): StoryProfileFieldForParsing => ({
  description: '',
  fieldType: 'text',
  isEnabled: true,
  isRequired: false,
  key: 'summary',
  label: 'Summary',
  promptHint: '',
  sortOrder: 10,
  storagePath: 'attributes.summary',
  valueFormat: 'plain',
  ...overrides,
});

describe('story-project-hub-layer-parsers', () => {
  it('parses wrapped character candidate tool calls and deduplicates existing names', () => {
    const content = JSON.stringify({
      function: {
        name: STORY_CHARACTER_VALIDATE_CANDIDATES_TOOL_NAME,
        arguments: JSON.stringify({
          summary: 'Проверил имена.',
          characters: [
            { name: ' Ника ', label: 'Ника', evidence: ['уже есть'] },
            { name: 'Максим', label: ' Максим ', reason: 'новый герой' },
            { label: '', evidence: 'битая запись' },
          ],
        }),
      },
    });

    const toolCall = parseCharacterCandidateToolCall(
      content,
      STORY_CHARACTER_VALIDATE_CANDIDATES_TOOL_NAME,
    );

    expect(toolCall?.summary).toBe('Проверил имена.');
    expect(toolCall?.candidates).toHaveLength(2);
    expect(
      createCharacterCandidatesFromToolCall(toolCall!, [
        storyEntity({ attributes: { name: 'Вероника' }, label: 'Ника' }),
      ]),
    ).toEqual([
      {
        evidence: 'новый герой',
        id: 'candidate-1-максим',
        label: 'Максим',
        name: 'Максим',
      },
    ]);
  });

  it('blocks canon candidates that duplicate existing facts or non-canon entities', () => {
    const toolCall = parseCanonCandidateToolCall(
      JSON.stringify({
        tool: 'canon.validate_candidates',
        candidates: [
          { name: 'Максим', label: 'Максим', evidence: 'это персонаж' },
          { name: 'Дети едут к бабушке', label: 'Дети едут к бабушке', evidence: 'уже факт' },
          {
            name: 'Повествование от лица Максима',
            label: 'Повествование от лица Максима',
            evidence: 'нарратор',
          },
        ],
      }),
      'canon.validate_candidates',
    );

    expect(
      createCanonCandidatesFromToolCall(toolCall!, [
        storyEntity({ label: 'Максим' }),
        storyEntity({
          attributes: { fact: 'Дети едут к бабушке' },
          id: 'rule-trip',
          kindId: 'rule',
          label: 'Поездка',
          refSlug: 'CANON_TRIP_1',
        }),
      ]),
    ).toEqual([
      {
        evidence: 'нарратор',
        id: 'candidate-2-повествование-от-лица-максима',
        label: 'Повествование от лица Максима',
        name: 'Повествование от лица Максима',
      },
    ]);
  });

  it('normalizes character profiles with enabled fields and age-free appearance tags', () => {
    const normalized = parseCharacterProfileNormalizationToolCall(
      JSON.stringify({
        tool: 'characters.normalize_profile',
        character: {
          age: '14 лет',
          appearance: '14 лет; карие глаза; темные волосы',
          clothing: 'синяя куртка',
          label: 'Ника',
          name: 'Ника',
          secret_note: 'знает про люк',
          summary: '',
        },
      }),
      [
        profileField({ key: 'age', storagePath: 'attributes.age' }),
        profileField({ key: 'appearance', storagePath: 'attributes.appearance' }),
        profileField({ key: 'secret_note', storagePath: 'attributes.secret_note' }),
        profileField({
          isEnabled: false,
          key: 'clothing',
          storagePath: 'attributes.clothing',
        }),
      ],
    );

    expect(normalized?.label).toBe('Ника');
    expect(normalized?.attributes).toMatchObject({
      age: '14 лет',
      appearance: 'карие глаза; темные волосы',
      name: 'Ника',
      secret_note: 'знает про люк',
    });
    expect(normalized?.attributes).not.toHaveProperty('profileStatus');
    expect(normalized?.attributes).not.toHaveProperty('clothing');
  });

  it('keeps character gender as a core attribute when custom profile fields are present', () => {
    const normalized = parseCharacterProfileNormalizationToolCall(
      JSON.stringify({
        tool: 'characters.normalize_profile',
        character: {
          favorite_color: 'нежно-голубой',
          gender: 'женский',
          label: 'Алиса',
          name: 'Алиса',
          summary: 'Подруга главного героя.',
        },
      }),
      [
        profileField({
          key: 'favorite_color',
          storagePath: 'attributes.favorite_color',
        }),
      ],
    );

    expect(normalized?.attributes).toMatchObject({
      favorite_color: 'нежно-голубой',
      gender: 'Женщина',
      name: 'Алиса',
    });
    expect(normalized?.attributes).not.toHaveProperty('profileStatus');
  });

  it('pins group and storyline profiles to selected fallback candidates', () => {
    const group = parseGroupProfileNormalizationToolCall(
      JSON.stringify({
        function: {
          name: STORY_GROUP_NORMALIZE_TOOL_NAME,
          arguments: JSON.stringify({
            group: {
              name: 'модельное имя',
              role: 'домашнее давление',
              sourceNodeId: 'wrong',
              summary: '',
            },
          }),
        },
      }),
      [],
      'candidate-family',
      'Семья Максима',
    );
    const storyline = parseStorylineProfileNormalizationToolCall(
      JSON.stringify({
        tool: STORY_STORYLINE_NORMALIZE_TOOL_NAME,
        storyline: {
          dramatic_question: 'Сможет ли Максим доверять местным?',
          name: 'не брать',
          sourceNodeId: 'wrong',
        },
      }),
      [],
      'candidate-trust',
      'Доверие местным',
    );

    expect(group?.label).toBe('Семья Максима');
    expect(group?.attributes).toMatchObject({
      name: 'Семья Максима',
      sourceNodeId: 'candidate-family',
      storyGroupProfileVersion: 1,
    });
    expect(storyline?.label).toBe('Доверие местным');
    expect(storyline?.attributes).toMatchObject({
      dramatic_question: 'Сможет ли Максим доверять местным?',
      name: 'Доверие местным',
      sourceNodeId: 'candidate-trust',
      storyLineProfileVersion: 2,
    });
  });
});
