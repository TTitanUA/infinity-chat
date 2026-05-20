const redacted = '[redacted]';
const localPath = '[local-path]';

const openAiKeyPattern = /\bsk-[A-Za-z0-9_-]{8,}\b/g;
const bearerPattern = /\bBearer\s+[A-Za-z0-9._~+/=-]+\b/gi;
const authorizationHeaderPattern = /\bAuthorization\s*:\s*Bearer\s+[A-Za-z0-9._~+/=-]+\b/gi;
const windowsAbsolutePathPattern =
  /\b[A-Za-z]:[\\/](?:[^<>:"|?*\r\n]+[\\/])*[^<>:"|?*\r\n]*/g;
const posixAbsolutePathPattern =
  /(?<![:\w])\/(?:Users|home|var|tmp|private|Volumes|mnt|opt)\/[^\s"'`<>]+/g;
const credentialUrlSchemes = new Set([
  'file-vault:',
  'http:',
  'https:',
  'postgres:',
  'postgresql:',
  'qdrant:',
]);

export function redactJournalValue<T>(value: T): T {
  return redactUnknown(value, undefined) as T;
}

function redactUnknown(value: unknown, key: string | undefined): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (isSecretKey(key)) {
    return redacted;
  }

  if (typeof value === 'string') {
    return redactString(value);
  }

  if (typeof value !== 'object') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactUnknown(item, undefined));
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message),
      ...(value.stack ? { stack: redactString(value.stack) } : {}),
    };
  }

  const output: Record<string, unknown> = {};
  for (const [entryKey, entryValue] of Object.entries(value)) {
    output[entryKey] = redactUnknown(entryValue, entryKey);
  }
  return output;
}

function isSecretKey(key: string | undefined): boolean {
  if (key === undefined) {
    return false;
  }

  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  return (
    normalized.includes('apikey') ||
    normalized === 'authorization' ||
    normalized === 'auth' ||
    normalized.includes('bearer') ||
    normalized.includes('password') ||
    normalized.includes('passwd') ||
    normalized === 'pwd' ||
    normalized.includes('secret') ||
    normalized.endsWith('token') ||
    normalized.includes('accesstoken') ||
    normalized.includes('refreshtoken') ||
    normalized.includes('privatekey')
  );
}

function redactString(value: string): string {
  const credentialSafe = redactCredentialUrl(value);
  return credentialSafe
    .replace(authorizationHeaderPattern, 'Authorization: [redacted]')
    .replace(bearerPattern, redacted)
    .replace(openAiKeyPattern, redacted)
    .replace(windowsAbsolutePathPattern, localPath)
    .replace(posixAbsolutePathPattern, localPath);
}

function redactCredentialUrl(value: string): string {
  try {
    const url = new URL(value);
    if (!credentialUrlSchemes.has(url.protocol) || (url.username === '' && url.password === '')) {
      return value;
    }

    const authPrefix = `${url.protocol}//`;
    const hostAndPath = value.slice(authPrefix.length).replace(/^[^@]+@/, '');
    return `${authPrefix}${redacted}@${hostAndPath}`;
  } catch {
    return value.replace(
      /\b((?:file-vault|postgres(?:ql)?|https?|qdrant):\/\/)([^/\s:@]+):([^@\s/]+)@/gi,
      `$1${redacted}@`,
    );
  }
}
