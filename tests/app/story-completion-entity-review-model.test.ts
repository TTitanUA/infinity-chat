import { describe, expect, it } from 'vitest';
import {
  buildStoryDurableChannelGroups,
  buildStoryEntityReviewGroups,
  countStoryEntityReviewApproved,
  durableChannelLabel,
  type StoryEntityReviewInput,
} from '@features/story/story-completion-entity-review-model';

function input(overrides: Partial<StoryEntityReviewInput> = {}): StoryEntityReviewInput {
  return {
    attributeChanges: [],
    relationChanges: [],
    beliefChanges: [],
    ...overrides,
  } as StoryEntityReviewInput;
}

describe('buildStoryEntityReviewGroups', () => {
  it('groups attribute, relation and belief changes under their subject entity', () => {
    const groups = buildStoryEntityReviewGroups(
      input({
        attributeChanges: [
          {
            id: 'a1',
            action: 'update',
            existingAttributeValue: 'спокойная',
            result: {
              entityId: 'anna',
              entityLabel: 'Анна',
              attributeKey: 'mood',
              value: 'встревоженная',
              visibility: 'public',
              note: '',
            },
            decision: 'approved',
          },
        ],
        relationChanges: [
          {
            id: 'r1',
            relation: 'new',
            action: 'create',
            existingRelation: null,
            result: {
              sourceEntityId: 'anna',
              targetEntityId: 'ben',
              sourceLabel: 'Анна',
              targetLabel: 'Бен',
              relationType: 'союзник',
              reachJson: { all: true, holders: [] },
              note: '',
            },
            decision: 'rejected',
          },
        ],
        beliefChanges: [
          {
            id: 'b1',
            action: 'create',
            result: {
              holderEntityId: 'ben',
              holderLabel: 'Бен',
              targetEntityId: 'anna',
              targetLabel: 'Анна',
              kind: 'sentiment',
              stateKey: 'доверие',
              summary: 'Бен доверяет Анне.',
              confidence: 0.7,
              note: '',
            },
            decision: 'approved',
          },
        ],
      }),
    );

    expect(groups.map((group) => group.entityId)).toEqual(['anna', 'ben']);

    const anna = groups.find((group) => group.entityId === 'anna');
    expect(anna?.items.map((item) => item.channel)).toEqual(['attribute', 'relation']);
    expect(anna?.items[0]).toMatchObject({
      channel: 'attribute',
      title: 'Атрибут: mood',
      detail: 'спокойная → встревоженная',
      decision: 'approved',
    });
    // Anna's relation is rejected, so her approved count is just the attribute.
    expect(anna?.approvedCount).toBe(1);
    expect(anna?.totalCount).toBe(2);

    const ben = groups.find((group) => group.entityId === 'ben');
    expect(ben?.items[0]).toMatchObject({ channel: 'belief', title: 'Чувство о Анна' });
    expect(countStoryEntityReviewApproved(input())).toBe(0);
  });

  it('groups a phantom under its holder and badges a false phantom against the truth', () => {
    const groups = buildStoryEntityReviewGroups(
      input({
        phantomChanges: [
          {
            id: 'p1',
            action: 'create',
            result: {
              holderEntityId: 'anna',
              holderLabel: 'Анна',
              targetEntityId: 'ben',
              targetLabel: 'Бен',
              attributeKey: 'роль',
              attributeLabel: '',
              summary: 'Анна уверена, что Бен — простой матрос.',
              confidence: 0.7,
              note: '',
              truthValue: 'капитан',
            },
            decision: 'approved',
          },
        ],
      }),
    );

    const anna = groups.find((group) => group.entityId === 'anna');
    expect(anna?.items[0]).toMatchObject({
      channel: 'phantom',
      title: 'Узнал: Бен · роль',
    });
    expect(anna?.items[0]?.detail).toContain('неверно');
    expect(anna?.items[0]?.detail).toContain('капитан');
  });

  it('groups a proposition phantom under its holder with no target/attribute/verdict', () => {
    const groups = buildStoryEntityReviewGroups(
      input({
        phantomChanges: [
          {
            id: 'p2',
            action: 'create',
            result: {
              holderEntityId: 'timur',
              holderLabel: 'Тимур',
              subjectKind: 'proposition',
              targetEntityId: null,
              targetLabel: '',
              attributeKey: '',
              attributeLabel: '',
              summary: 'Тимур верит, что причина крушения — бракованная линза.',
              confidence: 0.6,
              note: '',
              truthValue: '',
            },
            decision: 'approved',
          },
        ],
      }),
    );

    const timur = groups.find((group) => group.entityId === 'timur');
    expect(timur?.items[0]).toMatchObject({ channel: 'phantom' });
    expect(timur?.items[0]?.detail).toContain('Тимур верит, что причина крушения — бракованная линза.');
    expect(timur?.items[0]?.verdict).toBeUndefined();
    expect(timur?.approvedCount).toBe(1);
  });

  it('does not count skipped or rejected items as approved', () => {
    const groups = buildStoryEntityReviewGroups(
      input({
        attributeChanges: [
          {
            id: 'a1',
            action: 'skip',
            existingAttributeValue: 'x',
            result: {
              entityId: 'anna',
              entityLabel: 'Анна',
              attributeKey: 'mood',
              value: 'x',
              visibility: 'public',
              note: '',
            },
            decision: 'approved',
          },
        ],
      }),
    );

    expect(groups[0]?.approvedCount).toBe(0);
    expect(groups[0]?.items[0]?.skipped).toBe(true);
  });
});

describe('buildStoryDurableChannelGroups', () => {
  it('groups durable candidates by channel with per-channel counters and a phantom verdict', () => {
    const groups = buildStoryDurableChannelGroups(
      input({
        attributeChanges: [
          {
            id: 'a1',
            action: 'update',
            existingAttributeValue: 'спокойная',
            result: {
              entityId: 'anna',
              entityLabel: 'Анна',
              attributeKey: 'mood',
              value: 'встревоженная',
              visibility: 'public',
              note: '',
            },
            decision: 'approved',
          },
        ],
        relationChanges: [
          {
            id: 'r1',
            relation: 'new',
            action: 'create',
            existingRelation: null,
            result: {
              sourceEntityId: 'anna',
              targetEntityId: 'ben',
              sourceLabel: 'Анна',
              targetLabel: 'Бен',
              relationType: 'союзник',
              reachJson: { all: true, holders: [] },
              note: '',
            },
            decision: 'rejected',
          },
        ],
        phantomChanges: [
          {
            id: 'p1',
            action: 'create',
            result: {
              holderEntityId: 'anna',
              holderLabel: 'Анна',
              targetEntityId: 'ben',
              targetLabel: 'Бен',
              attributeKey: 'роль',
              attributeLabel: '',
              summary: 'Анна уверена, что Бен — простой матрос.',
              confidence: 0.7,
              note: '',
              truthValue: 'капитан',
            },
            decision: 'approved',
          },
        ],
      }),
    );

    // Only channels with items, ordered attribute → relation → phantom (belief empty, so omitted).
    expect(groups.map((group) => group.channel)).toEqual(['attribute', 'relation', 'phantom']);
    expect(groups.map((group) => group.label)).toEqual(['Атрибуты', 'Связи', 'Фантомы']);

    const attribute = groups.find((group) => group.channel === 'attribute');
    expect(attribute).toMatchObject({ approvedCount: 1, totalCount: 1 });
    expect(attribute?.items[0]).toMatchObject({
      detail: 'спокойная → встревоженная',
      entityLabel: 'Анна',
    });

    const relation = groups.find((group) => group.channel === 'relation');
    expect(relation).toMatchObject({ approvedCount: 0, totalCount: 1 });
    expect(relation?.items[0]).toMatchObject({ entityLabel: 'Анна', detail: 'союзник' });

    const phantom = groups.find((group) => group.channel === 'phantom');
    expect(phantom?.items[0]?.verdict).toBe('wrong');
  });

  it('Fix 11: включает note связи в detail карточки (не только тип-слово)', () => {
    const groups = buildStoryDurableChannelGroups(
      input({
        relationChanges: [
          {
            id: 'r1',
            relation: 'refinement',
            action: 'update',
            existingRelation: null,
            result: {
              sourceEntityId: 'anna',
              targetEntityId: 'ben',
              sourceLabel: 'Анна',
              targetLabel: 'Бен',
              relationType: 'союзник',
              reachJson: { all: true, holders: [] },
              note: 'Анна ищет встречи с Беном.',
            },
            decision: 'approved',
          },
        ],
      }),
    );

    const relation = groups.find((group) => group.channel === 'relation');
    expect(relation?.items[0]).toMatchObject({ detail: 'союзник — Анна ищет встречи с Беном.' });
  });

  it('counts a proposition phantom in the phantom channel alongside attribute phantoms', () => {
    const groups = buildStoryDurableChannelGroups(
      input({
        phantomChanges: [
          {
            id: 'p1',
            action: 'create',
            result: {
              holderEntityId: 'anna',
              holderLabel: 'Анна',
              targetEntityId: 'ben',
              targetLabel: 'Бен',
              attributeKey: 'роль',
              attributeLabel: '',
              summary: 'Анна уверена, что Бен — простой матрос.',
              confidence: 0.7,
              note: '',
              truthValue: 'капитан',
            },
            decision: 'approved',
          },
          {
            id: 'p2',
            action: 'create',
            result: {
              holderEntityId: 'timur',
              holderLabel: 'Тимур',
              subjectKind: 'proposition',
              targetEntityId: null,
              targetLabel: '',
              attributeKey: '',
              attributeLabel: '',
              summary: 'Тимур верит, что причина крушения — бракованная линза.',
              confidence: 0.6,
              note: '',
              truthValue: '',
            },
            decision: 'approved',
          },
        ],
      }),
    );

    const phantom = groups.find((group) => group.channel === 'phantom');
    expect(phantom).toMatchObject({ approvedCount: 2, totalCount: 2 });
    expect(phantom?.items.map((item) => item.entityLabel).sort()).toEqual(['Анна', 'Тимур']);
  });

  it('exposes readable channel labels', () => {
    expect(durableChannelLabel('attribute')).toBe('Атрибуты');
    expect(durableChannelLabel('relation')).toBe('Связи');
    expect(durableChannelLabel('belief')).toBe('Мнения');
    expect(durableChannelLabel('phantom')).toBe('Фантомы');
  });
});
