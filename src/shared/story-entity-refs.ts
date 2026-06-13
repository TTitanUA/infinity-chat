export type StoryEntityRefLike = {
  readonly id: string;
  readonly kindId: string;
  readonly label: string;
  readonly name?: string | undefined;
  readonly refSlug: string;
};

export type StoryEntityReferenceIndex<TEntity extends StoryEntityRefLike = StoryEntityRefLike> = {
  readonly byRefSlug: ReadonlyMap<string, TEntity>;
  readonly byLabel: ReadonlyMap<string, TEntity | null>;
};

export function formatStoryEntityRef(entity: StoryEntityRefLike): string {
  const label = entity.label.trim();
  const refSlug = entity.refSlug.trim();
  const name = entity.name?.trim() ?? '';

  if (entity.kindId === 'character') {
    if (name.length > 0 && name !== label) {
      return `${name} (роль: ${label}, ref: ${refSlug})`;
    }

    return `${label} (${refSlug})`;
  }

  return `${label} (${refSlug})`;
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
  return entities.map((entity) => `${formatStoryEntityRef(entity)} - ${entity.kindId}`).join('\n');
}

export function readStoryEntityNameAttribute(attributes: unknown): string | undefined {
  if (!isRecord(attributes)) {
    return undefined;
  }

  const name = attributes.name;

  if (typeof name !== 'string') {
    return undefined;
  }

  const trimmed = name.trim();

  return trimmed.length === 0 ? undefined : trimmed;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
