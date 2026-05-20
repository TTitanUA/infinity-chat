export const journalLevels = ['trace', 'debug', 'info', 'warn', 'error'] as const;
export type JournalLevel = (typeof journalLevels)[number];
export type JournalLevelThreshold = JournalLevel | 'off';

export const journalSources = [
  'main',
  'preload',
  'renderer',
  'ipc',
  'job',
  'provider',
  'file-vault',
  'qdrant',
  'db',
] as const;
export type JournalSource = (typeof journalSources)[number];

export type JournalEnvironment = 'development' | 'production' | 'test';

const journalLevelRank: Record<JournalLevel, number> = {
  trace: 10,
  debug: 20,
  info: 30,
  warn: 40,
  error: 50,
};

export function isJournalLevel(value: string | undefined): value is JournalLevel {
  return journalLevels.includes(value as JournalLevel);
}

export function isJournalLevelThreshold(value: string | undefined): value is JournalLevelThreshold {
  return value === 'off' || isJournalLevel(value);
}

export function resolveJournalLevelThreshold(input?: {
  readonly environment?: JournalEnvironment;
  readonly override?: string;
  readonly env?: Pick<NodeJS.ProcessEnv, 'INFINITY_JOURNAL_LEVEL' | 'NODE_ENV'>;
}): JournalLevelThreshold {
  const env = input?.env ?? process.env;
  const override = input?.override ?? env.INFINITY_JOURNAL_LEVEL;
  if (isJournalLevelThreshold(override)) {
    return override;
  }

  const environment =
    input?.environment ?? (env.NODE_ENV === 'production' ? 'production' : 'development');
  return environment === 'production' ? 'info' : 'debug';
}

export function shouldRecordJournalLevel(
  level: JournalLevel,
  threshold: JournalLevelThreshold,
): boolean {
  if (threshold === 'off') {
    return false;
  }

  return journalLevelRank[level] >= journalLevelRank[threshold];
}
