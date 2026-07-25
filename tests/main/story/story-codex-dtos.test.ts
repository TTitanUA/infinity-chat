// @vitest-environment node

import type { StoryCodexEventWithLinks } from '@main/db/repositories/story-codex';
import type {
  StoryEntityKindRow,
  StoryEntityProfileFieldRow,
  StoryEntityRow,
  StoryRelationRow,
} from '@main/db/schema';
import {
  mapStoryCodexEntity,
  mapStoryCodexEntityKind,
  mapStoryCodexEvent,
  mapStoryCodexProfileField,
  mapStoryCodexRelation,
  toStoryCodexDatabaseJsonValue,
} from '@main/story/story-codex-dtos';
import { describe, expect, it } from 'vitest';

describe('story codex DTO mappers', () => {
  it('maps codex rows to IPC DTOs with decoded JSON and ISO timestamps', () => {
    const createdAt = new Date('2026-05-25T10:00:00.000Z');
    const updatedAt = '2026-05-26T11:30:00.000Z';

    expect(
      mapStoryCodexEntityKind({
        id: 'character',
        label: 'Character',
        created_at: createdAt,
      } satisfies StoryEntityKindRow),
    ).toEqual({
      id: 'character',
      label: 'Character',
      createdAt: '2026-05-25T10:00:00.000Z',
    });

    expect(
      mapStoryCodexEntity(entityRow({ created_at: createdAt, updated_at: updatedAt })),
    ).toEqual({
      id: 'entity-1',
      projectId: 'project-1',
      kindId: 'character',
      refSlug: 'CH_ANNA_1',
      label: 'Anna',
      summary: 'Neighbor from across the hall.',
      status: 'active',
      attributes: { voice: 'warm' },
      attributeVisibility: {},
      createdAt: '2026-05-25T10:00:00.000Z',
      updatedAt,
    });

    expect(
      mapStoryCodexProfileField({
        id: 'field-1',
        project_id: 'project-1',
        kind_id: 'character',
        key: 'voice',
        label: 'Voice',
        description: 'Speaking style.',
        field_type: 'short_text',
        value_format: 'free_text',
        storage_path: 'attributes.voice',
        is_system: false,
        is_enabled: true,
        is_required: false,
        include_in_context: true,
        default_visibility: 'public',
        sort_order: 20,
        prompt_hint: 'Keep it concise.',
        settings_json: JSON.stringify({ maxLength: 120 }),
        created_at: createdAt,
        updated_at: updatedAt,
      } satisfies StoryEntityProfileFieldRow),
    ).toEqual({
      id: 'field-1',
      projectId: 'project-1',
      kindId: 'character',
      key: 'voice',
      label: 'Voice',
      description: 'Speaking style.',
      fieldType: 'short_text',
      valueFormat: 'free_text',
      storagePath: 'attributes.voice',
      isSystem: false,
      isEnabled: true,
      isRequired: false,
      includeInContext: true,
      defaultVisibility: 'public',
      sortOrder: 20,
      promptHint: 'Keep it concise.',
      settings: { maxLength: 120 },
      createdAt: '2026-05-25T10:00:00.000Z',
      updatedAt,
    });

    expect(
      mapStoryCodexEvent({
        id: 'event-1',
        project_id: 'project-1',
        session_id: 'session-1',
        scene_key: 'scene-opening',
        story_time: 'morning',
        status: 'canon',
        summary: 'Anna sets tea on the table.',
        source_message_id: 'message-1',
        attributes_json: JSON.stringify({ mood: 'quiet' }),
        // 0049: у события есть охват знания. Строка без него (старая, до миграции) читается как
        // мирознаемая — normalizeStoryReach(undefined) консервативно даёт {all:true}.
        entity_links: [{ event_id: 'event-1', entity_id: 'entity-1', role: 'participant' }],
        created_at: createdAt,
      } satisfies StoryCodexEventWithLinks),
    ).toEqual({
      id: 'event-1',
      projectId: 'project-1',
      sessionId: 'session-1',
      sceneKey: 'scene-opening',
      storyTime: 'morning',
      status: 'canon',
      summary: 'Anna sets tea on the table.',
      sourceMessageId: 'message-1',
      attributes: { mood: 'quiet' },
      reachJson: { all: true, holders: [] },
      entityLinks: [{ eventId: 'event-1', entityId: 'entity-1', role: 'participant' }],
      createdAt: '2026-05-25T10:00:00.000Z',
    });

    // 0049: суженный охват (событие знают только свидетели сцены) доезжает до DTO как есть.
    expect(
      mapStoryCodexEvent({
        id: 'event-2',
        project_id: 'project-1',
        session_id: null,
        scene_key: 'scene-opening',
        story_time: null,
        status: 'canon',
        summary: 'Lika suggests hiding the truth.',
        source_message_id: null,
        attributes_json: {},
        reach_json: JSON.stringify({ all: false, holders: ['entity-1', 'entity-2'] }),
        entity_links: [],
        created_at: createdAt,
      } satisfies StoryCodexEventWithLinks),
    ).toMatchObject({
      id: 'event-2',
      reachJson: { all: false, holders: ['entity-1', 'entity-2'] },
    });

    expect(
      mapStoryCodexRelation(relationRow({ created_at: createdAt, updated_at: updatedAt })),
    ).toEqual({
      id: 'relation-1',
      projectId: 'project-1',
      sourceEntityId: 'entity-1',
      targetEntityId: 'entity-2',
      relationType: 'neighbor',
      status: 'active',
      reachJson: { all: true, holders: [] },
      attributes: { trust: 'low' },
      createdAt: '2026-05-25T10:00:00.000Z',
      updatedAt,
    });
  });

  it('keeps the entity ref slug invariant at the DTO boundary', () => {
    expect(() => mapStoryCodexEntity(entityRow({ ref_slug: '   ' }))).toThrow(/missing ref_slug/i);
  });

  it('clones JSON before sending profile field settings to database code', () => {
    const settings = { options: ['quiet', 'sharp'], nested: { enabled: true } } as const;
    const databaseJson = toStoryCodexDatabaseJsonValue(settings);

    expect(databaseJson).toEqual(settings);
    expect(databaseJson).not.toBe(settings);
  });
});

function entityRow(overrides: Partial<StoryEntityRow> = {}): StoryEntityRow {
  return {
    id: 'entity-1',
    project_id: 'project-1',
    kind_id: 'character',
    label: 'Anna',
    ref_slug: 'CH_ANNA_1',
    summary: 'Neighbor from across the hall.',
    // Legacy DB column (entity-visibility teardown): StoryEntityRow still requires it (no
    // migration), but the DTO mapper no longer copies it into the output.
    visibility: 'assistant-visible',
    status: 'active',
    attributes_json: JSON.stringify({ voice: 'warm' }),
    attribute_visibility_json: JSON.stringify({}),
    created_at: '2026-05-25T10:00:00.000Z',
    updated_at: '2026-05-25T10:00:00.000Z',
    ...overrides,
  };
}

function relationRow(overrides: Partial<StoryRelationRow> = {}): StoryRelationRow {
  return {
    id: 'relation-1',
    project_id: 'project-1',
    source_entity_id: 'entity-1',
    target_entity_id: 'entity-2',
    relation_type: 'neighbor',
    status: 'active',
    reach_json: JSON.stringify({ all: true, holders: [] }),
    attributes_json: JSON.stringify({ trust: 'low' }),
    created_at: '2026-05-25T10:00:00.000Z',
    updated_at: '2026-05-25T10:00:00.000Z',
    ...overrides,
  };
}
