import { describe, expect, it } from 'vitest';
import {
  parseStoryScenePhantomExtraction,
  parseStoryScenePhantomRegeneration,
} from '@main/story/story-scene-phantom-extractor';
import type { StorySceneCodexDirectoryEntry } from '@main/story/story-scene-codex-extraction';
import type { JsonValue } from '@main/db/schema';
import type { StoryCompletionPhantomChange } from '@shared/story-completion';

const directory: StorySceneCodexDirectoryEntry[] = [
  { id: 'anna', refSlug: 'CH_ANNA', label: 'Anna', name: 'Анна', detail: '' },
  { id: 'ben', refSlug: 'CH_BEN', label: 'Ben', name: 'Бен', detail: '' },
];

const attributesById = new Map<string, Record<string, JsonValue>>([
  ['anna', { возраст: '24' }],
  ['ben', { возраст: '40', роль: 'капитан' }],
]);

describe('parseStoryScenePhantomExtraction', () => {
  it('resolves holder/target, grounds the attributeKey, and snapshots the truth value', () => {
    const raw = JSON.stringify({
      phantoms: [
        {
          holder: 'Анна',
          target: 'Бен',
          attributeKey: 'возраст',
          summary: 'Анна думает, что Бену под пятьдесят.',
          confidence: 0.7,
          note: 'Он обмолвился о старой войне.',
        },
      ],
    });

    const changes = parseStoryScenePhantomExtraction(raw, directory, attributesById);

    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      action: 'create',
      result: {
        holderEntityId: 'anna',
        targetEntityId: 'ben',
        attributeKey: 'возраст',
        summary: 'Анна думает, что Бену под пятьдесят.',
        confidence: 0.7,
        // truthValue несёт снимок L1-правды цели → ревью посчитает «неверно» против '40'.
        truthValue: '40',
      },
    });
  });

  it('keeps a FALSE phantom as-is — content is independent of truth (decision 2b)', () => {
    const raw = JSON.stringify({
      phantoms: [
        { holder: 'CH_ANNA', target: 'CH_BEN', attributeKey: 'роль', summary: 'Анна уверена, что Бен — простой матрос.' },
      ],
    });

    const changes = parseStoryScenePhantomExtraction(raw, directory, attributesById);

    expect(changes[0]?.result.summary).toBe('Анна уверена, что Бен — простой матрос.');
    expect(changes[0]?.result.truthValue).toBe('капитан');
  });

  it('drops a phantom whose attributeKey is not a real attribute of the target', () => {
    const raw = JSON.stringify({
      phantoms: [
        { holder: 'Анна', target: 'Бен', attributeKey: 'выдуманный_ключ', summary: 'Анна что-то выдумала.' },
      ],
    });

    expect(parseStoryScenePhantomExtraction(raw, directory, attributesById)).toEqual([]);
  });

  it('drops phantoms whose holder or target do not resolve, and phantoms about self', () => {
    const unresolved = JSON.stringify({
      phantoms: [{ holder: 'Анна', target: 'Тень', attributeKey: 'возраст', summary: 'x' }],
    });
    const aboutSelf = JSON.stringify({
      phantoms: [{ holder: 'Бен', target: 'Бен', attributeKey: 'возраст', summary: 'x' }],
    });

    expect(parseStoryScenePhantomExtraction(unresolved, directory, attributesById)).toEqual([]);
    expect(parseStoryScenePhantomExtraction(aboutSelf, directory, attributesById)).toEqual([]);
  });

  it('yields a proposition phantom (target null, attributeKey empty) for a belief about an event', () => {
    const raw = JSON.stringify({
      phantoms: [
        {
          holder: 'Анна',
          subjectKind: 'proposition',
          summary: 'Анна верит, что причина крушения — бракованная линза.',
          confidence: 0.6,
          note: 'Осмотрела обломки.',
        },
      ],
    });

    const changes = parseStoryScenePhantomExtraction(raw, directory, attributesById);

    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      action: 'create',
      result: {
        holderEntityId: 'anna',
        subjectKind: 'proposition',
        targetEntityId: null,
        targetLabel: '',
        attributeKey: '',
        summary: 'Анна верит, что причина крушения — бракованная линза.',
        confidence: 0.6,
        truthValue: '',
      },
    });
  });

  it('infers a proposition phantom when subjectKind is omitted but target/attributeKey are absent', () => {
    const raw = JSON.stringify({
      phantoms: [
        { holder: 'CH_ANNA', summary: 'Анна уверена: крушение подстроили специально.' },
      ],
    });

    const changes = parseStoryScenePhantomExtraction(raw, directory, attributesById);

    expect(changes).toHaveLength(1);
    expect(changes[0]?.result).toMatchObject({
      subjectKind: 'proposition',
      targetEntityId: null,
      attributeKey: '',
    });
  });

  it('keeps the existing attribute phantom unchanged when subjectKind is explicitly attribute', () => {
    const raw = JSON.stringify({
      phantoms: [
        {
          holder: 'Анна',
          target: 'Бен',
          subjectKind: 'attribute',
          attributeKey: 'возраст',
          summary: 'Анна думает, что Бену под пятьдесят.',
        },
      ],
    });

    const changes = parseStoryScenePhantomExtraction(raw, directory, attributesById);

    expect(changes).toHaveLength(1);
    expect(changes[0]?.result).toMatchObject({
      subjectKind: 'attribute',
      targetEntityId: 'ben',
      attributeKey: 'возраст',
      truthValue: '40',
    });
  });

  it('drops a proposition phantom whose holder does not resolve', () => {
    const raw = JSON.stringify({
      phantoms: [
        {
          holder: 'Призрак',
          subjectKind: 'proposition',
          summary: 'Кто-то уверен в чём-то, но мы не знаем кто.',
        },
      ],
    });

    expect(parseStoryScenePhantomExtraction(raw, directory, attributesById)).toEqual([]);
  });

  it('null in optional fields (target, attributeKey, note, relation) does not kill the item — falls back to a proposition phantom like an absent target (nullish, not optional)', () => {
    const raw = JSON.stringify({
      phantoms: [
        {
          holder: 'Анна',
          target: null,
          attributeKey: null,
          summary: 'Анна верит, что причина крушения — бракованная линза.',
          note: null,
          relation: null,
        },
      ],
    });

    const changes = parseStoryScenePhantomExtraction(raw, directory, attributesById);

    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      action: 'create',
      result: {
        holderEntityId: 'anna',
        subjectKind: 'proposition',
        targetEntityId: null,
        targetLabel: '',
        attributeKey: '',
        summary: 'Анна верит, что причина крушения — бракованная линза.',
        note: '',
      },
    });
  });
});

describe('parseStoryScenePhantomRegeneration', () => {
  it('rewrites prose/confidence and keeps the fixed holder, target and attributeKey', () => {
    const raw = JSON.stringify({
      change: { summary: 'Анна теперь думает, что Бен молод.', confidence: 0.5, note: 'Разглядела лицо.' },
    });

    const regenerated = parseStoryScenePhantomRegeneration(raw, phantomCandidate());

    expect(regenerated).toMatchObject({
      action: 'create',
      result: {
        holderEntityId: 'anna',
        targetEntityId: 'ben',
        attributeKey: 'возраст',
        summary: 'Анна теперь думает, что Бен молод.',
        confidence: 0.5,
        note: 'Разглядела лицо.',
        truthValue: '40',
      },
    });
  });

  it('honours duplicate as skip and falls back to the draft on unusable JSON', () => {
    expect(
      parseStoryScenePhantomRegeneration(
        JSON.stringify({ change: { relation: 'duplicate' } }),
        phantomCandidate(),
      ).action,
    ).toBe('skip');

    const fallback = parseStoryScenePhantomRegeneration('not json {', phantomCandidate());

    expect(fallback.result.summary).toBe('Анна думает, что Бену под пятьдесят.');
    expect(fallback.action).toBe('create');
  });
});

function phantomCandidate(): StoryCompletionPhantomChange {
  return {
    id: 'phantom-change-1',
    action: 'create',
    result: {
      holderEntityId: 'anna',
      holderLabel: 'Анна',
      targetEntityId: 'ben',
      targetLabel: 'Бен',
      attributeKey: 'возраст',
      attributeLabel: '',
      summary: 'Анна думает, что Бену под пятьдесят.',
      confidence: 0.7,
      note: '',
      truthValue: '40',
    },
    decision: 'approved',
  };
}
