// @vitest-environment node

import { describe, expect, it } from 'vitest';
import type { StoryEntityRow } from '@main/db/schema';
import { inferStoryCompletionMemorySubject } from '@main/story/story-scene-completion';

function characterEntity(overrides: Partial<StoryEntityRow> = {}): StoryEntityRow {
  return {
    id: 'char-lika',
    project_id: 'project-1',
    kind_id: 'character',
    label: 'Лика Верес',
    ref_slug: 'CH_lika_veres',
    summary: 'Дочь пропавшего смотрителя.',
    visibility: 'user-visible',
    status: 'active',
    attributes_json: { name: 'Лика Верес' },
    attribute_visibility_json: {},
    created_at: '2026-06-01T00:00:00.000Z',
    updated_at: '2026-06-01T00:00:00.000Z',
    ...overrides,
  } as StoryEntityRow;
}

describe('inferStoryCompletionMemorySubject (Fix 8: атрибуция по первому имени)', () => {
  it('атрибутирует память персонажу, когда текст использует ПЕРВОЕ имя, а не полное', () => {
    const subject = inferStoryCompletionMemorySubject(
      'Лика убеждена, что маяк скрывает правду об исчезновении отца.',
      null,
      [characterEntity()],
    );

    expect(subject).toMatchObject({ kind: 'character', entityId: 'char-lika' });
  });

  it('ловит первое имя в косвенном падеже (склонения)', () => {
    const subject = inferStoryCompletionMemorySubject('Марте страшно за судьбу города.', null, [
      characterEntity({ id: 'char-marta', label: 'Марта Соловьёва', ref_slug: 'CH_marta', attributes_json: { name: 'Марта Соловьёва' } }),
    ]);

    expect(subject).toMatchObject({ kind: 'character', entityId: 'char-marta' });
  });

  it('по-прежнему матчит полное имя, если оно целиком в тексте', () => {
    const subject = inferStoryCompletionMemorySubject(
      'Лика Верес вернулась в Тихую Гавань спустя десять лет.',
      null,
      [characterEntity()],
    );

    expect(subject).toMatchObject({ kind: 'character', entityId: 'char-lika' });
  });

  it('возвращает «мир», когда ни один персонаж не упомянут', () => {
    const subject = inferStoryCompletionMemorySubject(
      'Гостиница «Прибой» закрывается на зиму.',
      null,
      [characterEntity()],
    );

    expect(subject).toMatchObject({ kind: 'world' });
  });

  it('несколько упомянутых персонажей → групповой субъект', () => {
    const subject = inferStoryCompletionMemorySubject(
      'Лика и Марта договорились не тревожить Гордея.',
      null,
      [
        characterEntity(),
        characterEntity({ id: 'char-marta', label: 'Марта Соловьёва', ref_slug: 'CH_marta', attributes_json: { name: 'Марта Соловьёва' } }),
      ],
    );

    expect(subject.kind).toBe('group');
  });
});
