// @vitest-environment node

import { describe, expect, it } from 'vitest';
import type { StoryEntityRow } from '@main/db/schema';
import {
  inferStoryCompletionMemorySubject,
  reachFromStoryCompletionMemorySubject,
  reachFromStorySceneWitnesses,
  toCanonEventReachJson,
} from '@main/story/story-scene-completion';
import { storyMemorySubjectKey } from '@main/story/story-scene-memory-reflection';
import type { StoryCompletionMemorySubject } from '@shared/story-completion';
import {
  storySceneSessionSettingsSchema,
  type StorySceneSessionSettings,
} from '@shared/story-settings';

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

  it('character-субъект несёт держателя в memberEntityIds', () => {
    const subject = inferStoryCompletionMemorySubject('Лика убеждена в правде.', null, [
      characterEntity(),
    ]);

    expect(subject).toMatchObject({ kind: 'character', memberEntityIds: ['char-lika'] });
  });

  it('group-субъект несёт id всех участников в memberEntityIds', () => {
    const subject = inferStoryCompletionMemorySubject(
      'Лика и Марта договорились не тревожить Гордея.',
      null,
      [
        characterEntity(),
        characterEntity({ id: 'char-marta', label: 'Марта Соловьёва', ref_slug: 'CH_marta', attributes_json: { name: 'Марта Соловьёва' } }),
      ],
    );

    expect(subject.kind).toBe('group');
    expect([...subject.memberEntityIds].sort()).toEqual(['char-lika', 'char-marta']);
  });

  it('world-субъект: держателей нет (memberEntityIds пуст)', () => {
    const subject = inferStoryCompletionMemorySubject('Гостиница закрывается на зиму.', null, [
      characterEntity(),
    ]);

    expect(subject).toMatchObject({ kind: 'world', memberEntityIds: [] });
  });
});

// Ф3 (G-C), причина 1: label группового субъекта строится по ПОРЯДКУ УПОМИНАНИЯ в тексте
// (orderEntitiesByMention → formatGroupSubjectLabel), поэтому «Лика и Марта…» и «Марта и Лика…» дают
// РАЗНЫЕ label при ОДИНАКОВОМ составе держателей. Раньше group-subjectKey (story-scene-memory-
// reflection.ts) строился от этого label — и никогда не совпадал для перефразов с разным порядком
// упоминаний, из-за чего shouldGroupPromotions даже не вызывался. storyMemorySubjectKey теперь
// ключует по отсортированному составу memberEntityIds — он обязан совпасть для обоих порядков.
describe('storyMemorySubjectKey (Ф3 G-C: канонический ключ группы по составу держателей, не по label)', () => {
  const marta = characterEntity({
    id: 'char-marta',
    label: 'Марта Соловьёва',
    ref_slug: 'CH_marta',
    attributes_json: { name: 'Марта Соловьёва' },
  });

  it('не зависит от порядка упоминания персонажей в тексте', () => {
    const mentionedLikaFirst = inferStoryCompletionMemorySubject(
      'Лика и Марта договорились не тревожить Гордея.',
      null,
      [characterEntity(), marta],
    );
    const mentionedMartaFirst = inferStoryCompletionMemorySubject(
      'Марта и Лика договорились не тревожить Гордея.',
      null,
      [characterEntity(), marta],
    );

    expect(mentionedLikaFirst.kind).toBe('group');
    expect(mentionedMartaFirst.kind).toBe('group');
    // Старый баг: label зависит от порядка упоминания — labels у двух формулировок разные.
    expect(mentionedLikaFirst.label).not.toBe(mentionedMartaFirst.label);
    // Канонический ключ не зависит от label — он строится по отсортированному составу держателей.
    expect(storyMemorySubjectKey(mentionedLikaFirst)).toBe(storyMemorySubjectKey(mentionedMartaFirst));
  });

  it('различается для разных составов участников группы', () => {
    const duo = inferStoryCompletionMemorySubject(
      'Лика и Марта договорились не тревожить Гордея.',
      null,
      [characterEntity(), marta],
    );
    const solo = inferStoryCompletionMemorySubject('Лика убеждена в правде.', null, [
      characterEntity(),
    ]);

    expect(storyMemorySubjectKey(duo)).not.toBe(storyMemorySubjectKey(solo));
  });
});

describe('reachFromStoryCompletionMemorySubject (Fix 8-reach: subject = держатель)', () => {
  function subject(overrides: Partial<StoryCompletionMemorySubject>): StoryCompletionMemorySubject {
    return {
      kind: 'world',
      entityId: null,
      label: 'мир',
      refSlug: null,
      memberEntityIds: [],
      ...overrides,
    };
  }

  it('world → мирознаемо (reach.all)', () => {
    expect(reachFromStoryCompletionMemorySubject(subject({ kind: 'world' }))).toEqual({
      all: true,
      holders: [],
    });
  });

  it('character → знает только сам субъект', () => {
    const reach = reachFromStoryCompletionMemorySubject(
      subject({ kind: 'character', entityId: 'char-lika', memberEntityIds: ['char-lika'] }),
    );

    expect(reach).toEqual({ all: false, holders: ['char-lika'] });
  });

  it('group → знают только участники группы', () => {
    const reach = reachFromStoryCompletionMemorySubject(
      subject({ kind: 'group', memberEntityIds: ['char-lika', 'char-gordey'] }),
    );

    expect(reach).toEqual({ all: false, holders: ['char-lika', 'char-gordey'] });
  });

  it('character с пустым memberEntityIds, но заданным entityId → держатель из entityId', () => {
    const reach = reachFromStoryCompletionMemorySubject(
      subject({ kind: 'character', entityId: 'char-lika', memberEntityIds: [] }),
    );

    expect(reach).toEqual({ all: false, holders: ['char-lika'] });
  });

  it('вырожденный не-world без держателей → приватно (НЕ в мир: утечки нет)', () => {
    const reach = reachFromStoryCompletionMemorySubject(
      subject({ kind: 'group', memberEntityIds: [] }),
    );

    expect(reach).toEqual({ all: false, holders: [] });
  });
});

// 0049: событие канона перестало быть безусловно мирознаемым — его знают свидетели сцены.
describe('reachFromStorySceneWitnesses (0049: событие знают свидетели сцены)', () => {
  it('участники сетапа + сыгранная роль игрока становятся держателями', () => {
    const reach = reachFromStorySceneWitnesses(
      sceneSettings({ participants: ['char-lika', 'char-miron'], playerRoleEntityId: 'char-hero' }),
    );

    expect(reach).toEqual({
      all: false,
      holders: ['char-lika', 'char-miron', 'char-hero'],
    });
  });

  it('роль игрока без привязки к сущности не добавляет держателя', () => {
    const reach = reachFromStorySceneWitnesses(
      sceneSettings({ participants: ['char-lika'], playerRoleEntityId: null }),
    );

    expect(reach).toEqual({ all: false, holders: ['char-lika'] });
  });

  it('сцена без sceneSetup → мирознаемо (скоупить не по кому, прежнее поведение канона)', () => {
    const reach = reachFromStorySceneWitnesses({
      sessionKind: 'scene',
      phase: 'completed',
      preparationRequired: false,
    });

    expect(reach).toEqual({ all: true, holders: [] });
  });

  it('сетап без единого свидетеля → мирознаемо, а НЕ «не знает никто»', () => {
    const reach = reachFromStorySceneWitnesses(
      sceneSettings({ participants: [], playerRoleEntityId: null }),
    );

    expect(reach).toEqual({ all: true, holders: [] });
  });
});

describe('toCanonEventReachJson (0049: reach кандидата в пакете ревью)', () => {
  const settings = sceneSettings({
    participants: ['char-lika'],
    playerRoleEntityId: 'char-hero',
  });

  it('мирознаемая строка («охват никто не задавал») сужается до свидетелей сцены', () => {
    expect(toCanonEventReachJson({ all: true, holders: [] }, settings)).toEqual({
      all: false,
      holders: ['char-lika', 'char-hero'],
    });
  });

  it('уже суженный reach существующей строки уважается как есть', () => {
    expect(toCanonEventReachJson({ all: false, holders: ['char-miron'] }, settings)).toEqual({
      all: false,
      holders: ['char-miron'],
    });
  });
});

function sceneSettings(setup: {
  readonly participants: readonly string[];
  readonly playerRoleEntityId: string | null;
}): StorySceneSessionSettings {
  return storySceneSessionSettingsSchema.parse({
    sessionKind: 'scene',
    phase: 'completed',
    preparationRequired: false,
    sceneSetup: {
      location: 'Маяк',
      participants: [...setup.participants],
      playerRoleMode: setup.playerRoleEntityId === null ? 'observer' : 'character',
      playerRoleEntityId: setup.playerRoleEntityId,
    },
  });
}
