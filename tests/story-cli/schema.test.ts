import { describe, expect, it } from 'vitest';
import { describeChannel, describeChannels } from '../../packages/story-cli/src/schema';

describe('describeChannels', () => {
  it('returns a non-empty, sorted list of channel names', () => {
    const channels = describeChannels();

    expect(channels.length).toBeGreaterThan(0);
    expect(channels).toContain('messageTraces:get');
    expect(channels).toContain('storyRuntime:sendTurn');
    expect([...channels].sort((a, b) => a.localeCompare(b))).toEqual(channels);
  });
});

describe('describeChannel', () => {
  it('returns JSON-schema input/output for a known channel', () => {
    const description = describeChannel('messageTraces:get');

    expect(description).toHaveProperty('input');
    expect(description).toHaveProperty('output');
    expect(typeof description.input).toBe('object');
    expect(typeof description.output).toBe('object');
  });

  it('throws a clear error for an unknown channel', () => {
    expect(() => describeChannel('not:a-channel')).toThrow(/Неизвестный канал/u);
  });

  // Regression: many contracts use `.transform()`/`.superRefine()`, which the default
  // `z.toJSONSchema` refuses to serialize ("Transforms cannot be represented in JSON
  // Schema"). `describe` must degrade those to `{}` (unrepresentable: 'any') rather
  // than throw, otherwise it's unusable for a large fraction of channels.
  it.each(['memory:update', 'projects:updateConfiguration'])(
    'describes transform-bearing channel %s without throwing',
    (channel) => {
      const description = describeChannel(channel);

      expect(Object.keys(description.input as object).length).toBeGreaterThan(0);
      expect(Object.keys(description.output as object).length).toBeGreaterThan(0);
      // A real object schema, not an empty degraded blob for the whole payload.
      expect(description.input).toMatchObject({ type: 'object' });
    },
  );

  it('describes every known channel without throwing', () => {
    for (const channel of describeChannels()) {
      expect(() => describeChannel(channel)).not.toThrow();
    }
  });
});
