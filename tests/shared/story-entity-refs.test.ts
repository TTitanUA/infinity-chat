import { describe, expect, it } from 'vitest';
import {
  createStoryEntityReferenceIndex,
  formatStoryEntityRef,
  formatStoryEntityReferenceDirectory,
  resolveStoryEntityReference,
} from '@shared/story-entity-refs';

describe('story entity refs', () => {
  const maxim = {
    id: 'entity-maxim',
    kindId: 'character',
    label: 'Максим',
    refSlug: 'CH_MAKSIM_1',
  } as const;
  const house = {
    id: 'CH_MAKSIM_1',
    kindId: 'location',
    label: 'Дом бабушки',
    name: 'Бабушкин дом',
    refSlug: 'LC_DOM_BABUSHKI_1',
  } as const;
  const slugLabelCollision = {
    id: 'entity-slug-label-collision',
    kindId: 'location',
    label: 'CH_MAKSIM_1',
    refSlug: 'LC_SLUG_LABEL_COLLISION_1',
  } as const;
  const sister = {
    id: 'entity-sister',
    kindId: 'character',
    label: 'Сестра',
    name: 'Алина',
    refSlug: 'CH_SESTRA_1',
  } as const;

  it('formats entity labels with stable ref slugs', () => {
    expect(formatStoryEntityRef(maxim)).toBe('Максим (CH_MAKSIM_1)');
  });

  it('formats named characters with narrative name, role label, and stable ref slug', () => {
    expect(formatStoryEntityRef(sister)).toBe('Алина (роль: Сестра, ref: CH_SESTRA_1)');
  });

  it('resolves exact ref slugs before exact label and name fallback', () => {
    const index = createStoryEntityReferenceIndex([maxim, house, slugLabelCollision]);

    expect(resolveStoryEntityReference('CH_MAKSIM_1', index)).toBe(maxim);
    expect(resolveStoryEntityReference('Дом бабушки', index)).toBe(house);
    expect(resolveStoryEntityReference('Бабушкин дом', index)).toBe(house);
    expect(resolveStoryEntityReference('missing', index)).toBeNull();
  });

  it('treats duplicate label and name fallbacks as ambiguous', () => {
    const duplicateLabel = {
      id: 'entity-duplicate-label',
      kindId: 'character',
      label: 'Максим',
      refSlug: 'CH_OTHER_MAKSIM_1',
    } as const;
    const duplicateName = {
      id: 'entity-duplicate-name',
      kindId: 'location',
      label: 'Старый дом',
      name: 'Бабушкин дом',
      refSlug: 'LC_OLD_HOUSE_1',
    } as const;
    const index = createStoryEntityReferenceIndex([maxim, house, duplicateLabel, duplicateName]);

    expect(resolveStoryEntityReference('CH_MAKSIM_1', index)).toBe(maxim);
    expect(resolveStoryEntityReference('LC_DOM_BABUSHKI_1', index)).toBe(house);
    expect(resolveStoryEntityReference('Максим', index)).toBeNull();
    expect(resolveStoryEntityReference('Бабушкин дом', index)).toBeNull();
  });

  it('does not resolve internal ids or non-exact label variants', () => {
    const index = createStoryEntityReferenceIndex([maxim, house]);

    expect(resolveStoryEntityReference('entity-maxim', index)).toBeNull();
    expect(resolveStoryEntityReference('дом бабушки', index)).toBeNull();
    expect(resolveStoryEntityReference('Дом   бабушки', index)).toBeNull();
    expect(resolveStoryEntityReference('  Дом бабушки  ', index)).toBeNull();
  });

  it('formats a compact directory with label, slug, and kind', () => {
    expect(formatStoryEntityReferenceDirectory([maxim, house])).toContain(
      'Максим (CH_MAKSIM_1) - character',
    );
    expect(formatStoryEntityReferenceDirectory([maxim, house])).toContain(
      'Дом бабушки (LC_DOM_BABUSHKI_1) - location',
    );
    expect(formatStoryEntityReferenceDirectory([sister])).toContain(
      'Алина (роль: Сестра, ref: CH_SESTRA_1) - character',
    );
  });
});
