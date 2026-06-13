// @vitest-environment node

import { describe, expect, it } from 'vitest';
import type { StoryEntityRow } from '@main/db/schema';
import { mapStoryEntityRefs } from '@main/story/story-runtime-setup';

describe('story runtime setup', () => {
  it('maps character narrative names from attributes into runtime entity refs', () => {
    const refs = mapStoryEntityRefs([
      storyEntityRow({
        kindId: 'character',
        label: 'Сестра',
        refSlug: 'CH_SESTRA_1',
        attributes: { name: 'Алина' },
      }),
    ]);

    expect(refs).toEqual([
      {
        id: 'entity-1',
        kindId: 'character',
        label: 'Сестра',
        name: 'Алина',
        refSlug: 'CH_SESTRA_1',
      },
    ]);
  });
});

function storyEntityRow(input: {
  readonly kindId: StoryEntityRow['kind_id'];
  readonly label: string;
  readonly refSlug: string;
  readonly attributes: unknown;
}): StoryEntityRow {
  return {
    id: 'entity-1',
    project_id: 'project-1',
    kind_id: input.kindId,
    label: input.label,
    ref_slug: input.refSlug,
    summary: '',
    visibility: 'assistant-visible',
    status: 'active',
    attributes_json: input.attributes as StoryEntityRow['attributes_json'],
    created_at: '2026-06-13T10:00:00.000Z',
    updated_at: '2026-06-13T10:00:00.000Z',
  };
}
