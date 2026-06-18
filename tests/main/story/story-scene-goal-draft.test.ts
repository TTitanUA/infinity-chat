// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  buildStorySceneGoalDraftMessages,
  parseStorySceneGoalDraft,
  MAX_STORY_GOAL_DRAFT_GOALS_PER_CHARACTER,
} from '@main/story/story-scene-goal-draft';

const CHARACTERS = [
  { entityId: 'anna', label: 'Анна', summary: 'Бармен с тайной.' },
  { entityId: 'max', label: 'Макс', summary: '' },
];

describe('buildStorySceneGoalDraftMessages', () => {
  it('grounds the prompt in location, opening situation and the character roster', () => {
    const messages = buildStorySceneGoalDraftMessages({
      projectId: 'p',
      sessionId: 's',
      location: 'Бар',
      openingSituation: 'Игрок входит в пустой бар.',
      characters: CHARACTERS,
    });

    const system = messages.find((message) => message.role === 'system')?.content ?? '';
    const user = messages.find((message) => message.role === 'user')?.content ?? '';

    expect(system).toContain('начальные цели');
    expect(system).toContain('"goals"');
    expect(user).toContain('Место: Бар');
    expect(user).toContain('Стартовая ситуация: Игрок входит в пустой бар.');
    // Roster lists entityId — name — description so the model echoes known ids.
    expect(user).toContain('- anna — Анна — Бармен с тайной.');
    expect(user).toContain('- max — Макс');
  });

  it('falls back to a no-opening note when the opening situation is empty', () => {
    const user =
      buildStorySceneGoalDraftMessages({
        projectId: 'p',
        sessionId: 's',
        location: '',
        openingSituation: '',
        characters: CHARACTERS,
      }).find((message) => message.role === 'user')?.content ?? '';

    expect(user).toContain('Стартовая ситуация не указана.');
    expect(user).not.toContain('Место:');
  });
});

describe('parseStorySceneGoalDraft', () => {
  const known = ['anna', 'max'];

  it('parses well-formed goals, keeping only known holders', () => {
    const result = parseStorySceneGoalDraft(
      JSON.stringify({
        goals: [
          { entityId: 'anna', goals: ['увести игрока в подсобку', 'скрыть пропажу'] },
          { entityId: 'max', goals: ['разговорить Анну'] },
          { entityId: 'ghost', goals: ['не должно попасть'] },
        ],
      }),
      known,
    );

    expect(result).toEqual({
      anna: ['увести игрока в подсобку', 'скрыть пропажу'],
      max: ['разговорить Анну'],
    });
  });

  it('extracts JSON from a fenced code block and ignores prose around it', () => {
    const result = parseStorySceneGoalDraft(
      'Вот цели:\n```json\n{"goals":[{"entityId":"anna","goals":["найти ключ"]}]}\n```\nготово',
      known,
    );

    expect(result).toEqual({ anna: ['найти ключ'] });
  });

  it('trims, dedupes and caps goals per character', () => {
    const result = parseStorySceneGoalDraft(
      JSON.stringify({
        goals: [
          {
            entityId: 'anna',
            goals: ['  цель  ', 'цель', 'вторая', 'третья', 'четвёртая', 42, ''],
          },
        ],
      }),
      known,
    );

    expect(result.anna).toEqual(['цель', 'вторая', 'третья'].slice(0, MAX_STORY_GOAL_DRAFT_GOALS_PER_CHARACTER));
    expect(result.anna).toHaveLength(MAX_STORY_GOAL_DRAFT_GOALS_PER_CHARACTER);
  });

  it('drops holders whose goal list ends up empty', () => {
    const result = parseStorySceneGoalDraft(
      JSON.stringify({ goals: [{ entityId: 'anna', goals: ['', '   '] }] }),
      known,
    );

    expect(result.anna).toBeUndefined();
  });

  it('returns an empty record on non-JSON or malformed payloads', () => {
    expect(parseStorySceneGoalDraft('no json here', known)).toEqual({});
    expect(parseStorySceneGoalDraft('{"goals": "not an array"}', known)).toEqual({});
  });
});
