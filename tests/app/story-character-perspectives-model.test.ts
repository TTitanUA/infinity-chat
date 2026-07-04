import { describe, expect, it } from 'vitest';
import {
  buildPerspectiveCreateSaveInput,
  buildPerspectiveEditSaveInput,
  buildStoryCharacterPerspectives,
  createPerspectiveDraft,
  describeStoryPerspectiveCreateKind,
  describeStoryPerspectiveVerdict,
  isStorySentimentPerspectiveKind,
  type PerspectiveCreateDraft,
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

describe('createPerspectiveDraft', () => {
  it('defaults to sentiment/holder direction and picks the first candidate as the other side', () => {
    const draft = createPerspectiveDraft([{ id: 'lira' }, { id: 'victor' }]);

    expect(draft).toMatchObject({
      kind: 'sentiment',
      direction: 'holder',
      otherEntityId: 'lira',
      summary: '',
      band: null,
      confidence: 0.6,
      aboutAttribute: null,
    });
  });

  it('falls back to an empty otherEntityId when there is no candidate', () => {
    expect(createPerspectiveDraft([]).otherEntityId).toBe('');
  });
});

describe('buildPerspectiveCreateSaveInput', () => {
  const baseDraft: PerspectiveCreateDraft = {
    kind: 'sentiment',
    direction: 'holder',
    otherEntityId: 'lira',
    summary: 'тепло относится',
    band: 2,
    confidence: 0.6,
    aboutAttribute: null,
  };

  it('builds an authorRelationPerspective payload for kind=sentiment, holder=current entity', () => {
    const result = buildPerspectiveCreateSaveInput('project-1', 'tobias', baseDraft);

    expect(result).toEqual({
      channel: 'authorRelationPerspective',
      input: {
        projectId: 'project-1',
        holderEntityId: 'tobias',
        targetEntityId: 'lira',
        summary: 'тепло относится',
        band: 2,
      },
    });
  });

  it('reverses holder/target when direction=target (other party sees the current entity)', () => {
    const result = buildPerspectiveCreateSaveInput('project-1', 'tobias', {
      ...baseDraft,
      direction: 'target',
    });

    expect(result).toEqual({
      channel: 'authorRelationPerspective',
      input: {
        projectId: 'project-1',
        holderEntityId: 'lira',
        targetEntityId: 'tobias',
        summary: 'тепло относится',
        band: 2,
      },
    });
  });

  it('builds an authorCharacterBelief payload for kind=belief, carrying confidence and aboutAttribute', () => {
    const result = buildPerspectiveCreateSaveInput('project-1', 'tobias', {
      ...baseDraft,
      kind: 'belief',
      summary: 'он капитан корабля',
      confidence: 0.75,
      aboutAttribute: 'role',
    });

    expect(result).toEqual({
      channel: 'authorCharacterBelief',
      input: {
        projectId: 'project-1',
        holderEntityId: 'tobias',
        targetEntityId: 'lira',
        summary: 'он капитан корабля',
        confidence: 0.75,
        aboutAttribute: 'role',
      },
    });
  });

  it('returns null when summary is blank', () => {
    expect(
      buildPerspectiveCreateSaveInput('project-1', 'tobias', { ...baseDraft, summary: '   ' }),
    ).toBeNull();
  });

  it('returns null when otherEntityId is empty or equals the current entity', () => {
    expect(
      buildPerspectiveCreateSaveInput('project-1', 'tobias', { ...baseDraft, otherEntityId: '' }),
    ).toBeNull();
    expect(
      buildPerspectiveCreateSaveInput('project-1', 'tobias', {
        ...baseDraft,
        otherEntityId: 'tobias',
      }),
    ).toBeNull();
  });
});

describe('describeStoryPerspectiveCreateKind', () => {
  it('describes both dialog kinds in Russian', () => {
    expect(describeStoryPerspectiveCreateKind('sentiment')).toBe('Отношение (симпатия/warmth)');
    expect(describeStoryPerspectiveCreateKind('belief')).toBe(
      'Убеждение (что один думает о другом)',
    );
  });
});

describe('isStorySentimentPerspectiveKind', () => {
  it('is true only for sentiment', () => {
    expect(isStorySentimentPerspectiveKind('sentiment')).toBe(true);
    expect(isStorySentimentPerspectiveKind('belief')).toBe(false);
    expect(isStorySentimentPerspectiveKind('phantom')).toBe(false);
    expect(isStorySentimentPerspectiveKind('desiredImage')).toBe(false);
  });
});

describe('buildPerspectiveEditSaveInput', () => {
  it('sends band (not confidence) for kind=sentiment', () => {
    const result = buildPerspectiveEditSaveInput({
      projectId: 'project-1',
      stateId: 'state-1',
      kind: 'sentiment',
      summary: '  тепло  ',
      confidence: 0.9,
      band: -2,
    });

    expect(result).toEqual({
      projectId: 'project-1',
      stateId: 'state-1',
      summary: 'тепло',
      band: -2,
    });
  });

  it('sends confidence (not band) for kind=belief', () => {
    const result = buildPerspectiveEditSaveInput({
      projectId: 'project-1',
      stateId: 'state-1',
      kind: 'belief',
      summary: 'он капитан корабля',
      confidence: 0.75,
      band: -2,
    });

    expect(result).toEqual({
      projectId: 'project-1',
      stateId: 'state-1',
      summary: 'он капитан корабля',
      confidence: 0.75,
    });
  });
});
