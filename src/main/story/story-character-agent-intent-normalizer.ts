function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export type CharacterAgentIntentEntityRef = {
  readonly id: string;
  readonly label: string;
  readonly refSlug: string;
};

export type NormalizeGeneratedCharacterAgentIntentJsonOptions = {
  readonly holderEntityId?: string;
  readonly holderDisplayName?: string;
  readonly entityRefs?: readonly CharacterAgentIntentEntityRef[];
};

export function normalizeGeneratedCharacterAgentIntentJson(
  value: unknown,
  options: NormalizeGeneratedCharacterAgentIntentJsonOptions = {},
): unknown {
  if (!isRecord(value)) {
    return value;
  }

  const entityAliasIndex = createEntityAliasIndex(
    options.entityRefs ?? [],
    createEntityAliasHolder(options),
  );
  const entityContext = createEntityNormalizationContext(entityAliasIndex, options.holderEntityId);

  return {
    ...value,
    noticed: normalizeGeneratedNoticed(value.noticed),
    imageIntent: normalizeGeneratedImageIntent(value.imageIntent, entityContext),
    psycheSignals: normalizeGeneratedPsycheSignals(value.psycheSignals, entityContext),
    publicConstraints: normalizeGeneratedPublicConstraints(value.publicConstraints),
  };
}

type EntityNormalizationContext = {
  readonly entityAliasIndex: ReadonlyMap<string, string>;
  readonly holderEntityId?: string;
};

function normalizeGeneratedImageIntent(
  value: unknown,
  context: EntityNormalizationContext,
): unknown {
  if (value === undefined || value === null) {
    return value;
  }

  if (!isRecord(value)) {
    return value;
  }

  return {
    ...value,
    targetEntityId: normalizeNullableEntityId(value.targetEntityId, context),
    aboutEntityId: normalizeNullableEntityId(value.aboutEntityId, {
      ...context,
      nullWhenHolderEntityId: true,
    }),
  };
}

function normalizeGeneratedPsycheSignals(
  value: unknown,
  context: EntityNormalizationContext,
): unknown {
  if (value === undefined || value === null) {
    return [];
  }

  if (!Array.isArray(value)) {
    return value;
  }

  return value.map((signal) => {
    if (!isRecord(signal)) {
      return signal;
    }

    const kind = typeof signal.kind === 'string' ? signal.kind : null;
    const targetEntityId = isSelfDefaultPsycheSignalKind(kind)
      ? null
      : normalizeNullableEntityId(signal.targetEntityId, context);

    return {
      ...signal,
      targetEntityId,
      stateKey: isSelfDefaultPsycheSignalKind(kind) ? 'default' : signal.stateKey,
      evidence: typeof signal.evidence === 'string' ? [signal.evidence] : signal.evidence,
      confidence: normalizeFiniteNumberString(signal.confidence),
      polarity: normalizeFiniteNumberString(signal.polarity),
      band: normalizeGeneratedBand(signal.band),
    };
  });
}

function normalizeGeneratedNoticed(value: unknown): unknown {
  if (value === undefined || value === null || typeof value === 'string') {
    return value;
  }

  if (Array.isArray(value)) {
    const entries = value.map((entry) => normalizeGeneratedNoticedEntry(entry));

    if (entries.some((entry) => entry === null)) {
      return value;
    }

    return entries.filter((entry): entry is string => entry !== '').join('; ');
  }

  const entry = normalizeGeneratedNoticedEntry(value);

  return entry === null ? value : entry;
}

function normalizeGeneratedNoticedEntry(value: unknown): string | null {
  if (typeof value === 'string') {
    return value.trim();
  }

  if (!isRecord(value)) {
    return null;
  }

  const description = typeof value.description === 'string' ? value.description.trim() : '';

  if (description.length > 0) {
    return description;
  }

  return null;
}

function normalizeGeneratedPublicConstraints(value: unknown): unknown {
  if (value === null) {
    return [];
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();

    return trimmed.length === 0 ? [] : [value];
  }

  return value;
}

function normalizeNullableEntityId(
  value: unknown,
  context: {
    readonly entityAliasIndex: ReadonlyMap<string, string>;
    readonly holderEntityId?: string;
    readonly nullWhenHolderEntityId?: boolean;
  },
): unknown {
  if (typeof value !== 'string') {
    return value;
  }

  const trimmed = value.trim();

  if (trimmed.length === 0 || trimmed.toLowerCase() === 'self') {
    return null;
  }

  const resolvedEntityId = context.entityAliasIndex.get(normalizeAliasKey(trimmed)) ?? value;

  return context.nullWhenHolderEntityId === true && resolvedEntityId === context.holderEntityId
    ? null
    : resolvedEntityId;
}

function normalizeFiniteNumberString(value: unknown): unknown {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return value;
  }

  const numericValue = Number(value);

  return Number.isFinite(numericValue) ? numericValue : value;
}

function normalizeGeneratedBand(value: unknown): unknown {
  const normalizedValue = normalizeFiniteNumberString(value);

  if (typeof normalizedValue === 'string' && normalizedValue.trim().length > 0) {
    return null;
  }

  return normalizedValue;
}

function createEntityAliasIndex(
  refs: readonly CharacterAgentIntentEntityRef[],
  holder: {
    readonly holderDisplayName?: string;
    readonly holderEntityId?: string;
  },
): ReadonlyMap<string, string> {
  const idsByAlias = new Map<string, Set<string>>();
  const aliases: Array<readonly [string, string]> = [];

  for (const ref of refs) {
    for (const alias of [ref.id, ref.refSlug, ref.label]) {
      const key = normalizeAliasKey(alias);

      if (key.length === 0) {
        continue;
      }

      addEntityAliasId(idsByAlias, key, ref.id);
      aliases.push([key, ref.id]);
    }
  }

  if (holder.holderDisplayName !== undefined && holder.holderEntityId !== undefined) {
    const key = normalizeAliasKey(holder.holderDisplayName);

    if (key.length > 0) {
      addEntityAliasId(idsByAlias, key, holder.holderEntityId);
      aliases.push([key, holder.holderEntityId]);
    }
  }

  return new Map(aliases.filter(([key]) => idsByAlias.get(key)?.size === 1));
}

function normalizeAliasKey(value: string): string {
  return value.trim().toLocaleLowerCase();
}

function isSelfDefaultPsycheSignalKind(kind: string | null): boolean {
  return kind === 'currentThought' || kind === 'drive';
}

function addEntityAliasId(idsByAlias: Map<string, Set<string>>, key: string, id: string): void {
  const ids = idsByAlias.get(key) ?? new Set<string>();

  ids.add(id);
  idsByAlias.set(key, ids);
}

function createEntityNormalizationContext(
  entityAliasIndex: ReadonlyMap<string, string>,
  holderEntityId: string | undefined,
): EntityNormalizationContext {
  return holderEntityId === undefined ? { entityAliasIndex } : { entityAliasIndex, holderEntityId };
}

function createEntityAliasHolder(options: NormalizeGeneratedCharacterAgentIntentJsonOptions): {
  readonly holderDisplayName?: string;
  readonly holderEntityId?: string;
} {
  return options.holderDisplayName === undefined || options.holderEntityId === undefined
    ? {}
    : {
        holderDisplayName: options.holderDisplayName,
        holderEntityId: options.holderEntityId,
      };
}
