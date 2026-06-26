// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { canViewerSeeFact } from '@main/story/story-knowledge-resolver';
import { reachPrivate, reachSharedWith, reachWorldKnown } from '@shared/story-knowledge-reach';

describe('canViewerSeeFact', () => {
  it('omniscient consumer (null viewer) sees everything', () => {
    expect(
      canViewerSeeFact({ subjectEntityId: 'bob', reach: reachPrivate(), viewerEntityId: null }),
    ).toBe(true);
    expect(
      canViewerSeeFact({ subjectEntityId: 'bob', reach: reachPrivate() }),
    ).toBe(true);
  });

  it('subject always sees its own private fact', () => {
    expect(
      canViewerSeeFact({ subjectEntityId: 'bob', reach: reachPrivate(), viewerEntityId: 'bob' }),
    ).toBe(true);
  });

  it('another character does not see a private fact', () => {
    expect(
      canViewerSeeFact({ subjectEntityId: 'bob', reach: reachPrivate(), viewerEntityId: 'alice' }),
    ).toBe(false);
  });

  it('another character sees a world-known fact', () => {
    expect(
      canViewerSeeFact({
        subjectEntityId: 'bob',
        reach: reachWorldKnown(),
        viewerEntityId: 'alice',
      }),
    ).toBe(true);
  });

  it('another character sees a fact only when reach was shared with them', () => {
    const reach = reachSharedWith(['alice']);

    expect(canViewerSeeFact({ subjectEntityId: 'bob', reach, viewerEntityId: 'alice' })).toBe(true);
    expect(canViewerSeeFact({ subjectEntityId: 'bob', reach, viewerEntityId: 'carol' })).toBe(false);
  });
});
