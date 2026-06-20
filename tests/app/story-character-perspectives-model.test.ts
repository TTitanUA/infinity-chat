import { describe, expect, it } from 'vitest';
import {
  buildStoryCharacterPerspectives,
  describeStoryPerspectiveVerdict,
  type PerspectiveState,
} from '@features/story/story-character-perspectives-model';

const timestamp = '2026-06-18T10:00:00.000Z';

function state(overrides: Partial<PerspectiveState> & Pick<PerspectiveState, 'id'>): PerspectiveState {
  return {
    projectId: 'project-1',
    sessionId: 'session-1',
    holderEntityId: 'ally',
    targetEntityId: 'me',
    kind: 'belief',
    stateKey: 'about-role',
    sourceMessageId: null,
    source: 'extractor',
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
    value: {
      summary: 'он капитан корабля',
      evidence: [],
      confidence: 0.8,
      polarity: 0,
      band: null,
      details: {},
      aboutAttribute: 'role',
      ...overrides.value,
    },
  };
}

const entities = [
  { id: 'me', label: 'Я', attributes: { role: 'капитан корабля' } },
  { id: 'ally', label: 'Союзник', attributes: {} },
  { id: 'foe', label: 'Враг', attributes: {} },
  { id: 'rival', label: 'Соперник', attributes: { role: 'торговец' } },
];

describe('buildStoryCharacterPerspectives', () => {
  it('splits and badges how others see me vs how I see others', () => {
    const states: PerspectiveState[] = [
      state({ id: 's-ally', holderEntityId: 'ally', targetEntityId: 'me' }),
      state({
        id: 's-foe',
        holderEntityId: 'foe',
        targetEntityId: 'me',
        value: { summary: 'он деревенский пекарь' } as PerspectiveState['value'],
      }),
      state({
        id: 's-mine',
        holderEntityId: 'me',
        targetEntityId: 'rival',
        value: { summary: 'он торговец' } as PerspectiveState['value'],
      }),
      // Self-belief (holder === target === me) belongs to neither panel.
      state({ id: 's-self', holderEntityId: 'me', targetEntityId: 'me' }),
      // Sentiment carries no truth claim → unlinked even though aboutAttribute is set.
      state({
        id: 's-sentiment',
        holderEntityId: 'ally',
        targetEntityId: 'me',
        kind: 'sentiment',
        value: { summary: 'тепло относится' } as PerspectiveState['value'],
      }),
    ];

    const result = buildStoryCharacterPerspectives({ entityId: 'me', states, entities });

    // How others see me: foe and ally (groups sorted by label — «Враг» before «Союзник»).
    expect(result.asTarget.map((group) => group.entityId)).toEqual(['foe', 'ally']);
    const ally = result.asTarget.find((group) => group.entityId === 'ally');
    expect(ally?.entries.find((entry) => entry.stateId === 's-ally')?.verdict).toBe('correct');
    expect(ally?.entries.find((entry) => entry.stateId === 's-sentiment')?.verdict).toBe(
      'unlinked',
    );
    expect(
      result.asTarget.find((group) => group.entityId === 'foe')?.entries[0]?.verdict,
    ).toBe('wrong');

    // How I see others: only the rival belief, classified against the rival's truth.
    expect(result.asHolder.map((group) => group.entityId)).toEqual(['rival']);
    expect(result.asHolder[0]?.entries[0]?.verdict).toBe('correct');
    expect(result.asHolder[0]?.label).toBe('Соперник');
  });

  it('drops perspective entries whose other entity is unknown (deleted) instead of showing a raw id', () => {
    const result = buildStoryCharacterPerspectives({
      entityId: 'me',
      states: [
        // holder удалён → запись «как меня видят» дропается, а не рендерит сырой UUID
        state({ id: 's-target', holderEntityId: 'ghost', targetEntityId: 'me' }),
        // target удалён → запись «как я вижу других» тоже дропается
        state({ id: 's-holder', holderEntityId: 'me', targetEntityId: 'ghost' }),
      ],
      entities: [{ id: 'me', label: 'Я', attributes: { role: 'капитан корабля' } }],
    });

    expect(result.asTarget).toEqual([]);
    expect(result.asHolder).toEqual([]);
  });

  it('resolves non-character entities (factions, locations) by label, not raw id', () => {
    const result = buildStoryCharacterPerspectives({
      entityId: 'me',
      states: [
        state({
          id: 's-faction',
          holderEntityId: 'me',
          targetEntityId: 'faction-1',
          kind: 'sentiment',
          value: { summary: 'я часть приезжих' } as PerspectiveState['value'],
        }),
      ],
      entities: [
        { id: 'me', label: 'Я', attributes: {} },
        { id: 'faction-1', label: 'Приезжие', attributes: {} },
      ],
    });

    expect(result.asHolder.map((group) => group.label)).toEqual(['Приезжие']);
  });
});

describe('describeStoryPerspectiveVerdict', () => {
  it('maps verdicts to Russian labels', () => {
    expect(describeStoryPerspectiveVerdict('correct')).toBe('верно');
    expect(describeStoryPerspectiveVerdict('wrong')).toBe('неверно');
    expect(describeStoryPerspectiveVerdict('partial')).toBe('частично');
    expect(describeStoryPerspectiveVerdict('unlinked')).toBe('без привязки');
  });
});
