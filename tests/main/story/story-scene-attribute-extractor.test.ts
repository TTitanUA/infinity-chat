import { describe, expect, it } from 'vitest';
import type { JsonValue } from '@main/db/schema';
import {
  buildAttributeAllowlistFromFields,
  buildStorySceneAttributeExtractionPrompt,
  buildStorySceneAttributeRegeneratePrompt,
  isRelationshipAttributeKey,
  parseStorySceneAttributeExtraction,
  parseStorySceneAttributeRegeneration,
} from '@main/story/story-scene-attribute-extractor';
import type {
  StorySceneCodexDirectoryEntry,
  StorySceneCodexExtractorInput,
} from '@main/story/story-scene-codex-extraction';
import type { StoryCompletionAttributeChange } from '@shared/story-completion';
import type { StorySceneSessionSettings } from '@shared/story-settings';

const directory: StorySceneCodexDirectoryEntry[] = [
  { id: 'anna', refSlug: 'CH_ANNA', label: 'Anna', name: 'Анна', detail: '' },
];

const attributesById = new Map<string, Record<string, JsonValue>>([
  ['anna', { mood: 'спокойная' }],
]);

describe('parseStorySceneAttributeExtraction', () => {
  it('resolves the entity and records the prior value for a changed attribute', () => {
    const raw = JSON.stringify({
      changes: [
        { entity: 'Анна', attributeKey: 'mood', value: 'встревоженная', visibility: 'public' },
      ],
    });

    const { attributeChanges, forwards } = parseStorySceneAttributeExtraction(
      raw,
      directory,
      attributesById,
    );

    expect(attributeChanges).toHaveLength(1);
    expect(forwards).toHaveLength(0);
    expect(attributeChanges[0]).toMatchObject({
      action: 'update',
      existingAttributeValue: 'спокойная',
      result: {
        entityId: 'anna',
        attributeKey: 'mood',
        value: 'встревоженная',
        visibility: 'public',
      },
    });
  });

  it('marks unchanged as skip and drops unknown entities', () => {
    const raw = JSON.stringify({
      changes: [
        { entity: 'CH_ANNA', attributeKey: 'mood', value: 'спокойная' },
        { entity: 'Незнакомец', attributeKey: 'mood', value: 'злой' },
      ],
    });

    const { attributeChanges, forwards } = parseStorySceneAttributeExtraction(
      raw,
      directory,
      attributesById,
    );

    // Unknown entity resolves to nothing (no holder to forward to) — not in either bucket.
    expect(attributeChanges).toHaveLength(1);
    expect(attributeChanges[0]).toMatchObject({ action: 'skip', result: { entityId: 'anna' } });
    expect(forwards).toHaveLength(0);
  });

  it('Fix 10-real (C.2): forwards a relationship-shaped key to holder-scoped memory instead of dropping it', () => {
    const raw = JSON.stringify({
      changes: [{ entity: 'Анна', attributeKey: 'отношение_к_деревне', value: 'тёплое' }],
    });

    const { attributeChanges, forwards } = parseStorySceneAttributeExtraction(
      raw,
      directory,
      attributesById,
    );

    expect(attributeChanges).toHaveLength(0);
    expect(forwards).toHaveLength(1);
    expect(forwards[0]).toMatchObject({
      holderEntityId: 'anna',
      holderLabel: 'Анна',
      holderRefSlug: 'CH_ANNA',
      attributeKey: 'отношение_к_деревне',
      value: 'тёплое',
    });
  });

  it('Fix 10-real (A/C.2): with an allowlist, keeps allowed keys and forwards keys outside it', () => {
    const raw = JSON.stringify({
      changes: [
        { entity: 'Анна', attributeKey: 'mood', value: 'встревоженная' },
        { entity: 'Анна', attributeKey: 'секрет', value: 'x' },
      ],
    });

    const { attributeChanges, forwards } = parseStorySceneAttributeExtraction(
      raw,
      directory,
      attributesById,
      new Set(['mood']),
    );

    expect(attributeChanges).toHaveLength(1);
    expect(attributeChanges[0]).toMatchObject({ result: { attributeKey: 'mood' } });
    expect(forwards).toHaveLength(1);
    expect(forwards[0]).toMatchObject({
      holderEntityId: 'anna',
      attributeKey: 'секрет',
      value: 'x',
    });
  });

  it('Fix 10-real (A): keeps a non-field key that already exists on the entity (e.g. secret)', () => {
    const raw = JSON.stringify({
      changes: [{ entity: 'Анна', attributeKey: 'secret', value: 'новая тайна' }],
    });
    const withSecret = new Map<string, Record<string, JsonValue>>([
      ['anna', { mood: 'спокойная', secret: 'старая тайна' }],
    ]);

    const { attributeChanges, forwards } = parseStorySceneAttributeExtraction(
      raw,
      directory,
      withSecret,
      new Set(['mood']),
    );

    expect(attributeChanges).toHaveLength(1);
    expect(forwards).toHaveLength(0);
    expect(attributeChanges[0]).toMatchObject({
      action: 'update',
      existingAttributeValue: 'старая тайна',
      result: { attributeKey: 'secret', value: 'новая тайна' },
    });
  });

  it('null in optional fields (visibility, note, relation) does not kill the item (nullish, not optional)', () => {
    const raw = JSON.stringify({
      changes: [
        {
          entity: 'Анна',
          attributeKey: 'mood',
          value: 'встревоженная',
          visibility: null,
          note: null,
          relation: null,
        },
      ],
    });

    const { attributeChanges, forwards } = parseStorySceneAttributeExtraction(
      raw,
      directory,
      attributesById,
    );

    expect(attributeChanges).toHaveLength(1);
    expect(forwards).toHaveLength(0);
    expect(attributeChanges[0]).toMatchObject({
      action: 'update',
      result: {
        entityId: 'anna',
        attributeKey: 'mood',
        value: 'встревоженная',
        visibility: 'public',
        note: '',
      },
    });
  });
});

describe('parseStorySceneAttributeExtraction — Ф5 (H-E) detail-loss detection', () => {
  it('notes possible detail loss when the new value is short and drops the old roots (role Марты)', () => {
    const marthaDirectory: StorySceneCodexDirectoryEntry[] = [
      { id: 'marta', refSlug: 'CH_MARTA', label: 'Marta', name: 'Марта', detail: '' },
    ];
    const marthaAttributes = new Map<string, Record<string, JsonValue>>([
      [
        'marta',
        { role: 'Хозяйка кофейни «Соль»; негласный центр городка, знает все слухи' },
      ],
    ]);
    const raw = JSON.stringify({
      changes: [{ entity: 'Марта', attributeKey: 'role', value: 'участница союза защиты маяка' }],
    });

    const { attributeChanges } = parseStorySceneAttributeExtraction(
      raw,
      marthaDirectory,
      marthaAttributes,
    );

    expect(attributeChanges).toHaveLength(1);
    expect(attributeChanges[0]?.action).toBe('update');
    expect(attributeChanges[0]?.result.note).toContain('⚠ возможна потеря деталей');
  });

  it('does not note a legitimate compression that keeps the old roots (role Гордея)', () => {
    const gordeyDirectory: StorySceneCodexDirectoryEntry[] = [
      { id: 'gordey', refSlug: 'CH_GORDEY', label: 'Gordey', name: 'Гордей', detail: '' },
    ];
    const gordeyAttributes = new Map<string, Record<string, JsonValue>>([
      [
        'gordey',
        {
          role: 'Бывший моряк, обосновавшийся в порту; родственная душа для Лики, всегда готов выслушать',
        },
      ],
    ]);
    const raw = JSON.stringify({
      changes: [
        { entity: 'Гордей', attributeKey: 'role', value: 'бывший моряк; родственная душа для Лики' },
      ],
    });

    const { attributeChanges } = parseStorySceneAttributeExtraction(
      raw,
      gordeyDirectory,
      gordeyAttributes,
    );

    expect(attributeChanges).toHaveLength(1);
    expect(attributeChanges[0]?.result.note).not.toContain('⚠');
  });

  it('does not note when the old value is short (<=60 chars) even if the new value is unrelated', () => {
    const raw = JSON.stringify({
      changes: [{ entity: 'Анна', attributeKey: 'role', value: 'совершенно другое занятие' }],
    });
    const shortOld = new Map<string, Record<string, JsonValue>>([
      ['anna', { role: 'Хозяйка кофейни' }],
    ]);

    const { attributeChanges } = parseStorySceneAttributeExtraction(raw, directory, shortOld);

    expect(attributeChanges).toHaveLength(1);
    expect(attributeChanges[0]?.result.note).not.toContain('⚠');
  });

  it('does not note a create-candidate (no prior value to lose)', () => {
    const raw = JSON.stringify({
      changes: [
        {
          entity: 'Анна',
          attributeKey: 'backstory',
          value: 'выросла в приморской деревне, потеряла родителей в шторм, стала хранительницей маяка',
        },
      ],
    });

    const { attributeChanges } = parseStorySceneAttributeExtraction(raw, directory, attributesById);

    expect(attributeChanges).toHaveLength(1);
    expect(attributeChanges[0]?.existingAttributeValue).toBeNull();
    expect(attributeChanges[0]?.result.note).not.toContain('⚠');
  });

  it('appends the warning after an existing note rather than replacing it', () => {
    const marthaDirectory: StorySceneCodexDirectoryEntry[] = [
      { id: 'marta', refSlug: 'CH_MARTA', label: 'Marta', name: 'Марта', detail: '' },
    ];
    const marthaAttributes = new Map<string, Record<string, JsonValue>>([
      [
        'marta',
        { role: 'Хозяйка кофейни «Соль»; негласный центр городка, знает все слухи' },
      ],
    ]);
    const raw = JSON.stringify({
      changes: [
        {
          entity: 'Марта',
          attributeKey: 'role',
          value: 'участница союза защиты маяка',
          note: 'Взяла на себя новую задачу.',
        },
      ],
    });

    const { attributeChanges } = parseStorySceneAttributeExtraction(
      raw,
      marthaDirectory,
      marthaAttributes,
    );

    expect(attributeChanges[0]?.result.note.startsWith('Взяла на себя новую задачу.')).toBe(true);
    expect(attributeChanges[0]?.result.note).toContain('⚠ возможна потеря деталей');
  });
});

describe('isRelationshipAttributeKey', () => {
  it('matches relationship-shaped keys regardless of case', () => {
    expect(isRelationshipAttributeKey('отношение_к_деревне')).toBe(true);
    expect(isRelationshipAttributeKey('чувства_к_Анне')).toBe(true);
    expect(isRelationshipAttributeKey('Мнение_о_Борисе')).toBe(true);
  });

  it('does not match ordinary attribute keys', () => {
    expect(isRelationshipAttributeKey('personality')).toBe(false);
    expect(isRelationshipAttributeKey('mood')).toBe(false);
    expect(isRelationshipAttributeKey('роль')).toBe(false);
  });
});

describe('buildAttributeAllowlistFromFields', () => {
  it('collects keys only from attributes.* storage paths', () => {
    const allowed = buildAttributeAllowlistFromFields([
      { storage_path: 'attributes.personality' },
      { storage_path: 'entity.label' },
      { storage_path: 'attributes.role' },
    ]);

    expect(allowed.has('personality')).toBe(true);
    expect(allowed.has('role')).toBe(true);
    expect(allowed.has('label')).toBe(false);
    expect(allowed.size).toBe(2);
  });
});

describe('parseStorySceneAttributeRegeneration', () => {
  it('rewrites value/visibility, keeps the entity, and recomputes update vs prior value', () => {
    const raw = JSON.stringify({
      change: { value: 'подавленная', visibility: 'private', note: 'После ссоры.' },
    });

    const regenerated = parseStorySceneAttributeRegeneration(raw, attributeCandidate());

    expect(regenerated).toMatchObject({
      action: 'update',
      result: {
        entityId: 'anna',
        attributeKey: 'mood',
        value: 'подавленная',
        visibility: 'private',
        note: 'После ссоры.',
      },
    });
  });

  it('marks a value matching the prior attribute as skip', () => {
    const raw = JSON.stringify({ change: { value: 'спокойная' } });

    const regenerated = parseStorySceneAttributeRegeneration(raw, attributeCandidate());

    expect(regenerated.action).toBe('skip');
  });

  it('falls back to the candidate draft when JSON is unusable', () => {
    const regenerated = parseStorySceneAttributeRegeneration('not json {', attributeCandidate());

    expect(regenerated.result.value).toBe('встревоженная');
    expect(regenerated.action).toBe('update');
  });
});

describe('buildStorySceneAttributeExtractionPrompt — Ф5 (H-E) prompt', () => {
  it('instructs the model to preserve the prior core and raises the value preview to 300 chars', () => {
    const longValue = 'x'.repeat(400);
    const prompt = buildStorySceneAttributeExtractionPrompt({
      request: extractorInput(),
      directory,
      attributesById: new Map([['anna', { role: longValue }]]),
    });

    expect(prompt).toContain(
      'Если атрибут уже имеет значение (см. справочник ниже) — верни ОБНОВЛЁННОЕ значение, СОХРАНИВ прежнее ядро (биографию, характер, устойчивые черты), если сцена его не опровергла.',
    );
    // Превью в справочнике обрезано на 300 символов, а не на старые 160.
    expect(prompt).toContain(`${'x'.repeat(300)}...`);
    expect(prompt).not.toContain(`${'x'.repeat(301)}`);
  });
});

describe('buildStorySceneAttributeRegeneratePrompt — Ф5 (H-E) prompt', () => {
  it('instructs the model to preserve the prior core when a prior value exists', () => {
    const prompt = buildStorySceneAttributeRegeneratePrompt({
      ...extractorInput(),
      candidate: attributeCandidate(),
    });

    expect(prompt).toContain(
      'Если у атрибута есть прежнее значение (см. ниже) — сохрани его ядро (биографию, характер, устойчивые черты), если сцена его не опровергла',
    );
  });
});

function extractorInput(): StorySceneCodexExtractorInput {
  return {
    projectId: 'project-1',
    sessionId: 'session-1',
    sessionTitle: 'Тихая гавань',
    storySettings: storySettings(),
    checkpointSummaries: [],
    sceneSummary: 'Марта и Гордей обсуждают маяк.',
  };
}

function storySettings(): StorySceneSessionSettings {
  return {
    sessionKind: 'scene',
    phase: 'completed',
    preparationRequired: false,
  };
}

function attributeCandidate(): StoryCompletionAttributeChange {
  return {
    id: 'attr-change-1',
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
  };
}
