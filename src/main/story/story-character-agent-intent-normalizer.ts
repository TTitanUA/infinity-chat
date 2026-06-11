function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizeGeneratedCharacterAgentIntentJson(value: unknown): unknown {
  if (!isRecord(value)) {
    return value;
  }

  return {
    ...value,
    imageIntent: normalizeGeneratedImageIntent(value.imageIntent),
    psycheSignals: normalizeGeneratedPsycheSignals(value.psycheSignals),
    publicConstraints: normalizeGeneratedPublicConstraints(value.publicConstraints),
  };
}

function normalizeGeneratedImageIntent(value: unknown): unknown {
  if (value === undefined || value === null) {
    return value;
  }

  if (!isRecord(value)) {
    return value;
  }

  return {
    ...value,
    targetEntityId: normalizeEmptyNullableId(value.targetEntityId),
    aboutEntityId: normalizeEmptyNullableId(value.aboutEntityId),
  };
}

function normalizeGeneratedPsycheSignals(value: unknown): unknown {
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

    return {
      ...signal,
      targetEntityId: normalizeEmptyNullableId(signal.targetEntityId),
      evidence: typeof signal.evidence === 'string' ? [signal.evidence] : signal.evidence,
      confidence: normalizeFiniteNumberString(signal.confidence),
      polarity: normalizeFiniteNumberString(signal.polarity),
      band: normalizeFiniteNumberString(signal.band),
    };
  });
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

function normalizeEmptyNullableId(value: unknown): unknown {
  return typeof value === 'string' && value.trim().length === 0 ? null : value;
}

function normalizeFiniteNumberString(value: unknown): unknown {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return value;
  }

  const numericValue = Number(value);

  return Number.isFinite(numericValue) ? numericValue : value;
}
