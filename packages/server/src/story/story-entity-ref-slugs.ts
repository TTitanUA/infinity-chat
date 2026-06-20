import type { StoryEntityKindId } from '@shared/story-codex';
import { readStoryEntityNameAttribute } from '@shared/story-entity-refs';

const storyEntityKindRefSlugPrefixes: Record<StoryEntityKindId, string> = {
  character: 'CH',
  location: 'LC',
  faction: 'GR',
  item: 'IT',
  quest: 'QU',
  rule: 'CN',
  species: 'SP',
  'magic-system': 'MG',
};

export const STORY_ENTITY_REF_SLUG_MAX_LENGTH = 160;

const cyrillicTransliteration: Readonly<Record<string, string>> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'i',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'sch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
  є: 'ie',
  і: 'i',
  ї: 'yi',
  ґ: 'g',
};

export type CreateNextStoryEntityRefSlugInput = {
  readonly projectId?: string;
  readonly kindId: StoryEntityKindId;
  readonly label: string;
  readonly existingSlugs: readonly (string | null | undefined)[];
};

/**
 * Источник текста для ref_slug сущности. Имя (атрибут `name`) — каноничная идентичность: у персонажей
 * `label` часто оказывается ролью/должностью («Лидер компании»), а имя лежит в `attributes.name`
 * («Макс»). Реф должен строиться от имени, иначе по всему приложению (включая ассистентов) всплывают
 * нечитаемые роль-рефы вроде `CH_LIDER_KOMPANII_1`. Когда имени нет — откатываемся к label.
 */
export function resolveStoryEntityRefSlugSource(input: {
  readonly label: string;
  readonly attributes?: unknown;
}): string {
  return readStoryEntityNameAttribute(input.attributes) ?? input.label;
}

export function createStoryEntityRefSlugBase(kindId: StoryEntityKindId, label: string): string {
  const prefix = storyEntityKindRefSlugPrefixes[kindId];
  const transliterated = transliterateCyrillic(label)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');
  const slugLabel = transliterated
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');

  return `${prefix}_${slugLabel || 'ENTITY'}`;
}

export function createNextStoryEntityRefSlug(input: CreateNextStoryEntityRefSlugInput): string {
  const base = createStoryEntityRefSlugBase(input.kindId, input.label);
  const existing = new Set(
    input.existingSlugs
      .filter((slug): slug is string => typeof slug === 'string' && slug.trim().length > 0)
      .map((slug) => slug.toUpperCase()),
  );

  for (let suffix = 1; suffix < Number.MAX_SAFE_INTEGER; suffix += 1) {
    const suffixSegment = `_${suffix}`;
    const candidate = `${base.slice(0, STORY_ENTITY_REF_SLUG_MAX_LENGTH - suffixSegment.length)}${suffixSegment}`;

    if (!existing.has(candidate)) {
      return candidate;
    }
  }

  throw new RangeError(`Unable to allocate story entity ref_slug for ${base}.`);
}

function transliterateCyrillic(value: string): string {
  return [...value]
    .map((character) => cyrillicTransliteration[character.toLowerCase()] ?? character)
    .join('');
}
