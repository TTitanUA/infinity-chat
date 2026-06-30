import { describe, expect, it } from 'vitest';
import {
  buildStoryCandidatePool,
  buildStoryMemoryCandidates,
  MAX_STORY_CANDIDATE_TEXT,
  selectStoryCandidatesForNarrator,
  selectStoryCandidatesForSubject,
  type StoryCandidatePoolInput,
} from '@main/story/story-candidate-pool';
import { reachSharedWith, reachWorldKnown } from '@shared/story-knowledge-reach';
import {
  formatStoryCandidateLine,
  type StoryCandidate,
  type StorySceneSharedMemory,
} from '@shared/story-scene-memory';

function sharedMemory(
  overrides: Partial<StorySceneSharedMemory> = {},
): StorySceneSharedMemory {
  return {
    location: 'Кухня',
    timeBlock: 'утро',
    present: ['anna', 'max'],
    currentThread: null,
    tone: null,
    tempo: null,
    objectStates: [],
    positions: [],
    openQuestions: [
      { id: 'note', text: 'кто оставил записку?', status: 'open' },
      { id: 'past', text: 'почему расстались?', status: 'resolved' },
    ],
    beats: [{ id: 'b1', text: 'Анна вошла на кухню', turnIndex: 0 }],
    ...overrides,
  };
}

describe('story candidate pool', () => {
  it('assembles self-contained candidates from every source with kind-prefixed ids', () => {
    const input: StoryCandidatePoolInput = {
      shared: sharedMemory(),
      establishedFacts: ['Игрок пришёл из-за деда'],
      memoryItems: [{ id: 'm1', text: 'Анна не доверяет Максу', subjectEntityId: 'anna' }],
      relations: [{ id: 'r1', text: 'Макс ↔ Анна: бывшие', subjectEntityId: 'max' }],
      canon: [{ id: 'rule-18', text: 'Дед прячет ключ от подвала' }],
    };
    const pool = buildStoryCandidatePool(input);

    const byKey = new Map(pool.map((candidate) => [`${candidate.kind}:${candidate.id}`, candidate]));

    expect(byKey.has('thread:note')).toBe(true);
    expect(byKey.has('thread:past')).toBe(false); // resolved questions excluded
    expect(byKey.has('fact:beat-b1')).toBe(true);
    expect(byKey.has('fact:est-0')).toBe(true);
    expect(byKey.has('rel:r1')).toBe(true);
    expect(byKey.has('mem:m1')).toBe(true);
    expect(byKey.has('canon:rule-18')).toBe(true);

    expect(byKey.get('mem:m1')?.subjectEntityId).toBe('anna');

    const canonCandidate = byKey.get('canon:rule-18');
    expect(canonCandidate).toBeDefined();
    expect(canonCandidate && formatStoryCandidateLine(canonCandidate)).toBe(
      '[canon:rule-18] Дед прячет ключ от подвала',
    );
  });

  it('dedupes by kind:id and truncates overly long candidate text', () => {
    const longText = 'я '.repeat(800);
    const pool = buildStoryCandidatePool({
      shared: sharedMemory({ openQuestions: [], beats: [] }),
      memoryItems: [
        { id: 'dup', text: 'первая версия' },
        { id: 'dup', text: 'вторая версия — дубль, отбрасывается' },
        { id: 'long', text: longText },
      ],
    });

    expect(pool.filter((candidate) => candidate.id === 'dup')).toHaveLength(1);
    expect(pool.find((candidate) => candidate.id === 'dup')?.text).toBe('первая версия');

    const long = pool.find((candidate) => candidate.id === 'long');
    expect(long?.text.length).toBeLessThanOrEqual(MAX_STORY_CANDIDATE_TEXT);
    expect(long?.text.endsWith('…')).toBe(true);
  });

  it('returns an empty pool when there is nothing to retrieve', () => {
    expect(
      buildStoryCandidatePool({ shared: sharedMemory({ openQuestions: [], beats: [] }) }),
    ).toEqual([]);
  });

  it('propagates the secret flag from a private relation source onto its pool candidate', () => {
    const pool = buildStoryCandidatePool({
      shared: sharedMemory({ openQuestions: [], beats: [] }),
      relations: [
        { id: 'r1@max', text: 'Макс → Алина: влюблённость', subjectEntityId: 'max', secret: true },
        { id: 'r2', text: 'Анна → Макс: бывшие' },
      ],
    });

    const secretCandidate = pool.find((candidate) => candidate.id === 'r1@max');
    expect(secretCandidate?.secret).toBe(true);
    expect(secretCandidate?.subjectEntityId).toBe('max');
    expect(pool.find((candidate) => candidate.id === 'r2')?.secret).toBeUndefined();
  });
});

describe('selectStoryCandidatesForNarrator (writer secret guard)', () => {
  const pool: StoryCandidate[] = [
    { id: 'g1', kind: 'fact', text: 'общий факт' },
    { id: 'r-open', kind: 'rel', text: 'не-приватная связь' },
    { id: 'r-secret', kind: 'rel', text: 'тайная влюблённость', subjectEntityId: 'max', secret: true },
  ];

  it('drops secret candidates from the omniscient writer pool, keeps the rest', () => {
    expect(selectStoryCandidatesForNarrator(pool).map((candidate) => candidate.id)).toEqual([
      'g1',
      'r-open',
    ]);
  });
});

describe('selectStoryCandidatesForSubject (firewall scope)', () => {
  const pool: StoryCandidate[] = [
    { id: 'g1', kind: 'fact', text: 'общий факт' },
    { id: 'r-anna', kind: 'rel', text: 'связь Анны', subjectEntityId: 'anna' },
    { id: 'r-max', kind: 'rel', text: 'связь Макса', subjectEntityId: 'max' },
  ];

  it('keeps global candidates and only the holder-own subject-scoped ones', () => {
    expect(selectStoryCandidatesForSubject(pool, 'anna').map((candidate) => candidate.id)).toEqual([
      'g1',
      'r-anna',
    ]);
  });

  it('does not leak another holder subject-scoped candidate', () => {
    const annaIds = selectStoryCandidatesForSubject(pool, 'anna').map((candidate) => candidate.id);

    expect(annaIds).not.toContain('r-max');
  });
});

describe('buildStoryMemoryCandidates (Ф-M3 reach-scoped memory)', () => {
  it('emits world-known memory as a single shared candidate (no subject, no secret)', () => {
    const candidates = buildStoryMemoryCandidates({
      memory: [{ id: 'm1', text: 'В деревне есть колодец', reach: reachWorldKnown() }],
      holderEntityIds: ['anna', 'max'],
    });

    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toEqual({ id: 'm1', text: 'В деревне есть колодец' });
  });

  it('scopes narrow-reach memory to each present holder with subjectEntityId + secret', () => {
    // Память воспринята Анной и игроком; в сцене присутствуют anna и max.
    const candidates = buildStoryMemoryCandidates({
      memory: [{ id: 'm2', text: 'Анна слышала шорох за дверью', reach: reachSharedWith(['anna', 'player']) }],
      holderEntityIds: ['anna', 'max'],
    });

    // Только Анна (present holder); игрок не НПС-агент, max не воспринимал.
    expect(candidates).toEqual([
      { id: 'm2@anna', text: 'Анна слышала шорох за дверью', subjectEntityId: 'anna', secret: true },
    ]);
  });

  it('does NOT leak narrow memory to an NPC outside its reach (the bug being fixed)', () => {
    const pool = buildStoryCandidatePool({
      shared: sharedMemory({ openQuestions: [], beats: [] }),
      memoryItems: buildStoryMemoryCandidates({
        memory: [{ id: 'secretMem', text: 'Макс прячет письмо', reach: reachSharedWith(['max']) }],
        holderEntityIds: ['anna', 'max'],
      }),
    });

    // Макс видит свою память; Анна — нет.
    expect(selectStoryCandidatesForSubject(pool, 'max').map((c) => c.id)).toContain('secretMem@max');
    expect(selectStoryCandidatesForSubject(pool, 'anna').map((c) => c.id)).not.toContain(
      'secretMem@max',
    );
    // Писателю секрет в видимую прозу не течёт.
    expect(selectStoryCandidatesForNarrator(pool).map((c) => c.id)).not.toContain('secretMem@max');
  });

  it('drops narrow-reach memory when no holder is present (nobody to tell)', () => {
    expect(
      buildStoryMemoryCandidates({
        memory: [{ id: 'm3', text: 'тайна отсутствующего', reach: reachSharedWith(['ghost']) }],
        holderEntityIds: ['anna', 'max'],
      }),
    ).toEqual([]);
  });
});
