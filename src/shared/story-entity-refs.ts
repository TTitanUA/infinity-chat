export type StoryEntityRefLike = {
  readonly id: string;
  readonly kindId: string;
  readonly label: string;
  readonly name?: string;
  readonly refSlug: string;
};

export type StoryEntityReferenceIndex<TEntity extends StoryEntityRefLike = StoryEntityRefLike> = {
  readonly byRefSlug: ReadonlyMap<string, TEntity>;
  readonly byLabel: ReadonlyMap<string, TEntity | null>;
};

export function formatStoryEntityRef(entity: StoryEntityRefLike): string {
  return `${entity.label} (${entity.refSlug})`;
}

export function createStoryEntityReferenceIndex<TEntity extends StoryEntityRefLike>(
  entities: readonly TEntity[],
): StoryEntityReferenceIndex<TEntity> {
  const byRefSlug = new Map<string, TEntity>();
  const byLabel = new Map<string, TEntity | null>();

  for (const entity of entities) {
    byRefSlug.set(entity.refSlug, entity);
    setAmbiguousFallback(byLabel, entity.label, entity);

    if (entity.name !== undefined) {
      setAmbiguousFallback(byLabel, entity.name, entity);
    }
  }

  return { byRefSlug, byLabel };
}

export function resolveStoryEntityReference<TEntity extends StoryEntityRefLike>(
  reference: string,
  index: StoryEntityReferenceIndex<TEntity>,
): TEntity | null {
  if (reference.trim().length === 0) {
    return null;
  }

  return index.byRefSlug.get(reference) ?? index.byLabel.get(reference) ?? null;
}

export function formatStoryEntityReferenceDirectory(
  entities: readonly StoryEntityRefLike[],
): string {
  return entities
    .map((entity) => `${formatStoryEntityRef(entity)} - ${entity.kindId}`)
    .join('\n');
}

function setAmbiguousFallback<TEntity>(
  map: Map<string, TEntity | null>,
  key: string,
  value: TEntity,
): void {
  const existing = map.get(key);

  if (existing === undefined) {
    map.set(key, value);
    return;
  }

  if (existing !== value) {
    map.set(key, null);
  }
}
