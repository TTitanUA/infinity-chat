/**
 * Defense-in-depth redaction of private-notes fragments out of text that crosses the firewall
 * (NPC public output, prose-facing fields). The agent is also instructed not to leak private
 * notes; this is the belt to the prompt's suspenders.
 */
const STORY_PRIVATE_REDACTION = '[redacted]';

export function collectStoryPrivateFragments(privateNotes: string): string[] {
  const trimmed = privateNotes.trim();

  if (trimmed.length === 0) {
    return [];
  }

  const fragments = new Set<string>();
  const candidates = [
    trimmed,
    ...trimmed.split(/[\r\n]+/u),
    ...trimmed.split(/[.!?;。！？；]+/u),
    ...(trimmed.match(/[\p{L}\p{N}_-]{8,}/gu) ?? []),
  ];

  for (const candidate of candidates) {
    const fragment = candidate.trim();

    if (fragment.length >= 8) {
      fragments.add(fragment);
    }
  }

  return [...fragments].sort((left, right) => right.length - left.length);
}

export function redactStoryPrivateText(value: string, fragments: readonly string[]): string {
  return fragments.reduce(
    (current, fragment) =>
      current.replace(new RegExp(escapeRegExp(fragment), 'giu'), STORY_PRIVATE_REDACTION),
    value,
  );
}

export function redactStoryPrivateNullable(
  value: string | null,
  fragments: readonly string[],
): string | null {
  return value === null ? null : redactStoryPrivateText(value, fragments);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}
