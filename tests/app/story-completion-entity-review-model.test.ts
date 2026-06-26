import { describe, expect, it } from 'vitest';
import {
  buildStoryEntityReviewGroups,
  countStoryEntityReviewApproved,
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
              strength: 3,
              visibility: 'assistant-visible',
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
