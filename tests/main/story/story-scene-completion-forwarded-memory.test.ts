// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { buildForwardedMemoryReflections } from '@main/story/story-scene-completion';
import type { StoryAttributeForward } from '@main/story/story-scene-attribute-extractor';

function forward(overrides: Partial<StoryAttributeForward> = {}): StoryAttributeForward {
  return {
    holderEntityId: 'char-lika',
    holderLabel: 'Лика',
    holderRefSlug: 'CH_lika_veres',
    attributeKey: 'отношение_к_деревне',
    value: 'Настороженное, но не враждебное.',
    note: '',
    ...overrides,
  };
}

describe('buildForwardedMemoryReflections (Fix 10-real Шаг 3, C.2)', () => {
  it('строит create-рефлексию с character-subject держателя из forward', () => {
    const reflections = buildForwardedMemoryReflections([forward()], []);

    expect(reflections).toHaveLength(1);
    expect(reflections[0]).toMatchObject({
      subject: {
        kind: 'character',
        entityId: 'char-lika',
        label: 'Лика',
        refSlug: 'CH_lika_veres',
        memberEntityIds: ['char-lika'],
      },
      relation: 'new',
      action: 'create',
      decision: 'approved',
    });
    expect(reflections[0]!.result.content).toContain('Лика');
    expect(reflections[0]!.result.content).toContain('отношение к деревне');
    expect(reflections[0]!.result.content).toContain('Настороженное, но не враждебное.');
  });

  it('дедуп: форвард near-duplicate уже существующему memory-контенту дропается', () => {
    // Тот же контент, что построил бы forward() — гарантированное точное совпадение через
    // areStoryTextsNearDuplicate (без риска промахнуться по порогу корневого сходства).
    const existing = ['Лика: отношение к деревне — Настороженное, но не враждебное.'];

    const reflections = buildForwardedMemoryReflections([forward()], existing);

    expect(reflections).toHaveLength(0);
  });

  it('дропает форвард с пустым value', () => {
    const reflections = buildForwardedMemoryReflections([forward({ value: '   ' })], []);

    expect(reflections).toHaveLength(0);
  });

  it('несколько разных форвардов дают отдельные рефлексии и взаимно учитываются в дедупе', () => {
    const reflections = buildForwardedMemoryReflections(
      [
        forward({ attributeKey: 'секрет', value: 'Прячет письмо отца.' }),
        forward({ attributeKey: 'секрет', value: 'Прячет письмо отца.' }),
        forward({
          holderEntityId: 'char-marta',
          holderLabel: 'Марта',
          holderRefSlug: 'CH_marta',
          attributeKey: 'мнение_о_совете',
          value: 'Не доверяет решениям совета.',
        }),
      ],
      [],
    );

    expect(reflections).toHaveLength(2);
    expect(reflections[0]!.subject.entityId).toBe('char-lika');
    expect(reflections[1]!.subject.entityId).toBe('char-marta');
  });
});
