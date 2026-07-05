// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  buildStoryExtractedAttributeVisibility,
  normalizeStoryAttributeKey,
  remapStoryExtractedAttributeKeys,
} from '@main/story/copilot-operations/extracted-attributes';

const CHARACTER_FIELD_KEYS: ReadonlySet<string> = new Set([
  'name',
  'age',
  'gender',
  'appearance',
  'clothing',
  'personality',
  'manners',
  'role',
  'goals',
  'fears',
  'relations_summary',
  'extras',
]);

describe('normalizeStoryAttributeKey', () => {
  it('lowercases, trims and collapses whitespace/dashes into single underscores', () => {
    expect(normalizeStoryAttributeKey('  Role In-Story ')).toBe('role_in_story');
    expect(normalizeStoryAttributeKey('ХАРАКТЕР')).toBe('характер');
    expect(normalizeStoryAttributeKey('physical - appearance')).toBe('physical_appearance');
  });
});

describe('remapStoryExtractedAttributeKeys', () => {
  it('keeps exact field keys untouched and remaps dictionary aliases into existing fields', () => {
    const result = remapStoryExtractedAttributeKeys({
      attributes: { role: 'трактирщик', goal: 'вернуть лавку', traits: 'упрямая; добрая' },
      fieldKeys: CHARACTER_FIELD_KEYS,
    });

    expect(result).toEqual({
      role: 'трактирщик',
      goals: 'вернуть лавку',
      personality: 'упрямая; добрая',
    });
  });

  it('remaps via plural heuristic and normalization when the dictionary has no entry', () => {
    const result = remapStoryExtractedAttributeKeys({
      // fear→fears покрыт и словарём, но 'Manner '→manners достижим только эвристикой +s
      // после нормализации; 'GOALS' → нормализация в goals без словаря.
      attributes: { manner: 'сдержанная речь', GOALS: 'открыть пекарню' },
      fieldKeys: CHARACTER_FIELD_KEYS,
    });

    expect(result).toEqual({
      manners: 'сдержанная речь',
      goals: 'открыть пекарню',
    });
  });

  it('remaps russian alias keys from a local model into seed fields', () => {
    const result = remapStoryExtractedAttributeKeys({
      attributes: { характер: 'вспыльчивый', внешность: 'седые виски', цели: 'найти сына' },
      fieldKeys: CHARACTER_FIELD_KEYS,
    });

    expect(result).toEqual({
      personality: 'вспыльчивый',
      appearance: 'седые виски',
      goals: 'найти сына',
    });
  });

  it('leaves an unmatched key as an orphan instead of dropping it', () => {
    const result = remapStoryExtractedAttributeKeys({
      attributes: { abilities: 'левитация', items: 'медный компас' },
      fieldKeys: CHARACTER_FIELD_KEYS,
    });

    expect(result).toEqual({ abilities: 'левитация', items: 'медный компас' });
  });

  it('merges values with «; » when an alias collides with an already present field key', () => {
    const result = remapStoryExtractedAttributeKeys({
      attributes: { goal: 'вернуть лавку', goals: 'уберечь дочь' },
      fieldKeys: CHARACTER_FIELD_KEYS,
    });

    expect(result).toEqual({ goals: 'вернуть лавку; уберечь дочь' });
  });

  it('never remaps into the name field: create.name overwrites attributes.name at apply', () => {
    const result = remapStoryExtractedAttributeKeys({
      // 'имя' не в словаре, но 'names' срезался бы эвристикой -s в name — блоклист не пускает.
      attributes: { names: 'Ивга Красная' },
      fieldKeys: CHARACTER_FIELD_KEYS,
    });

    expect(result).toEqual({ names: 'Ивга Красная' });
  });

  it('does not remap an alias whose target field is absent from the project', () => {
    const result = remapStoryExtractedAttributeKeys({
      attributes: { goal: 'вернуть лавку' },
      fieldKeys: new Set(['name', 'role']),
    });

    expect(result).toEqual({ goal: 'вернуть лавку' });
  });
});

describe('buildStoryExtractedAttributeVisibility', () => {
  it('marks every attribute key private', () => {
    expect(
      buildStoryExtractedAttributeVisibility({ role: 'трактирщик', goals: 'вернуть лавку' }),
    ).toEqual({ role: 'private', goals: 'private' });
  });

  it('returns an empty map for empty attributes', () => {
    expect(buildStoryExtractedAttributeVisibility({})).toEqual({});
  });
});
