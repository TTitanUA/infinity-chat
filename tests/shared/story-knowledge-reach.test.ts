import { describe, expect, it } from 'vitest';
import {
  reachFromAttributeVisibility,
  reachFromEntityVisibility,
  reachGrantTo,
  reachPrivate,
  reachSharedWith,
  reachVisibleTo,
  reachWorldKnown,
} from '@shared/story-knowledge-reach';

describe('story knowledge reach', () => {
  it('world-known reach is visible to anyone', () => {
    const reach = reachWorldKnown();

    expect(reach.all).toBe(true);
    expect(reachVisibleTo(reach, 'anyone')).toBe(true);
  });

  it('private reach is visible to no one by reach alone', () => {
    const reach = reachPrivate();

    expect(reach.all).toBe(false);
    expect(reachVisibleTo(reach, 'anyone')).toBe(false);
  });

  it('shared reach is visible only to listed holders, deduped, empties dropped', () => {
    const reach = reachSharedWith(['a', 'a', 'b', '']);

    expect(reach.all).toBe(false);
    expect([...reach.holders].sort()).toEqual(['a', 'b']);
    expect(reachVisibleTo(reach, 'a')).toBe(true);
    expect(reachVisibleTo(reach, 'b')).toBe(true);
    expect(reachVisibleTo(reach, 'c')).toBe(false);
  });

  it('grantTo expands a private/shared reach without touching world-known', () => {
    const expanded = reachGrantTo(reachSharedWith(['a']), ['b', 'a']);

    expect([...expanded.holders].sort()).toEqual(['a', 'b']);
    expect(reachVisibleTo(expanded, 'b')).toBe(true);

    const worldKnown = reachWorldKnown();

    expect(reachGrantTo(worldKnown, ['x'])).toBe(worldKnown);
  });

  it('maps legacy attribute visibility to reach', () => {
    expect(reachFromAttributeVisibility('public').all).toBe(true);
    expect(reachFromAttributeVisibility('private').all).toBe(false);
  });

  it('maps legacy entity/relation visibility to reach', () => {
    expect(reachFromEntityVisibility('assistant-visible').all).toBe(true);
    expect(reachFromEntityVisibility('user-visible').all).toBe(true);
    expect(reachFromEntityVisibility('private').all).toBe(false);
  });
});
