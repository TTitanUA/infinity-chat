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
});
