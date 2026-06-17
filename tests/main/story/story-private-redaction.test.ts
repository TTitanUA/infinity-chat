import { describe, expect, it } from 'vitest';
import {
  collectStoryPrivateFragments,
  redactStoryPrivateNullable,
  redactStoryPrivateText,
} from '@main/story/story-private-redaction';

describe('story private redaction', () => {
  it('redacts private-note fragments from text that would cross the firewall', () => {
    const fragments = collectStoryPrivateFragments('Анна тайно отравила деда прошлой зимой.');

    const redacted = redactStoryPrivateText('Я не отравила деда вслух.', fragments);

    expect(redacted).not.toContain('отравила');
    expect(redacted).toContain('[redacted]');
  });

  it('keeps very short fragments intact and passes through null', () => {
    expect(collectStoryPrivateFragments('кот')).toEqual([]);
    expect(redactStoryPrivateNullable(null, ['anything-long'])).toBeNull();
  });
});
