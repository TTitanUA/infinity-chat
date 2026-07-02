import { describe, expect, it } from 'vitest';
import {
  buildCopilotThreadSettings,
  copilotEntityCreatePayloadSchema,
  copilotEntityPatchPayloadSchema,
  copilotProposalPayloadSchema,
  copilotThreadSettingsSchema,
  isCopilotThreadSession,
} from '@shared/story-copilot';

describe('copilotEntityPatchPayloadSchema', () => {
  it('accepts an entityId-only patch (all other fields optional)', () => {
    const result = copilotEntityPatchPayloadSchema.safeParse({ entityId: 'character-anna' });

    expect(result.success).toBe(true);
  });

  it('accepts a full patch with attributes, visibility, and attribute visibility overrides', () => {
    const result = copilotEntityPatchPayloadSchema.safeParse({
      entityId: 'character-anna',
      attributes: { role: 'соседка' },
      summary: 'Соседка, которая замечает детали.',
      visibility: 'assistant-visible',
      attributeVisibility: { role: 'private' },
    });

    expect(result.success).toBe(true);
  });

  it('rejects a payload without entityId', () => {
    const result = copilotEntityPatchPayloadSchema.safeParse({ summary: 'Без цели патча.' });

    expect(result.success).toBe(false);
  });

  it('rejects unknown fields (strict)', () => {
    const result = copilotEntityPatchPayloadSchema.safeParse({
      entityId: 'character-anna',
      unknownField: 'мусор',
    });

    expect(result.success).toBe(false);
  });

  it('rejects non-string attribute values', () => {
    const result = copilotEntityPatchPayloadSchema.safeParse({
      entityId: 'character-anna',
      attributes: { importance: 5 },
    });

    expect(result.success).toBe(false);
  });
});

describe('copilotEntityCreatePayloadSchema', () => {
  it('accepts a minimal valid create payload', () => {
    const result = copilotEntityCreatePayloadSchema.safeParse({
      kindId: 'character',
      name: 'Марк',
      attributes: {},
    });

    expect(result.success).toBe(true);
  });

  it('accepts up to 10 relations', () => {
    const relations = Array.from({ length: 10 }, (_, index) => ({
      targetEntityId: `entity-${index}`,
      relationType: 'knows',
    }));

    const result = copilotEntityCreatePayloadSchema.safeParse({
      kindId: 'character',
      name: 'Марк',
      attributes: {},
      relations,
    });

    expect(result.success).toBe(true);
  });

  it('rejects more than 10 relations', () => {
    const relations = Array.from({ length: 11 }, (_, index) => ({
      targetEntityId: `entity-${index}`,
      relationType: 'knows',
    }));

    const result = copilotEntityCreatePayloadSchema.safeParse({
      kindId: 'character',
      name: 'Марк',
      attributes: {},
      relations,
    });

    expect(result.success).toBe(false);
  });

  it('rejects a payload missing required attributes field', () => {
    const result = copilotEntityCreatePayloadSchema.safeParse({
      kindId: 'character',
      name: 'Марк',
    });

    expect(result.success).toBe(false);
  });

  it('rejects an unknown entity kind', () => {
    const result = copilotEntityCreatePayloadSchema.safeParse({
      kindId: 'not-a-kind',
      name: 'Марк',
      attributes: {},
    });

    expect(result.success).toBe(false);
  });
});

describe('copilotProposalPayloadSchema', () => {
  it('routes entity.patch to the patch schema', () => {
    const result = copilotProposalPayloadSchema.safeParse({
      kind: 'entity.patch',
      payload: { entityId: 'character-anna' },
    });

    expect(result.success).toBe(true);
  });

  it('routes entity.create to the create schema', () => {
    const result = copilotProposalPayloadSchema.safeParse({
      kind: 'entity.create',
      payload: { kindId: 'character', name: 'Марк', attributes: {} },
    });

    expect(result.success).toBe(true);
  });

  it('rejects a payload that does not match its declared kind', () => {
    const result = copilotProposalPayloadSchema.safeParse({
      kind: 'entity.patch',
      // entity.create payload shape under an entity.patch kind — must fail.
      payload: { kindId: 'character', name: 'Марк', attributes: {} },
    });

    expect(result.success).toBe(false);
  });

  it('rejects an unknown proposal kind', () => {
    const result = copilotProposalPayloadSchema.safeParse({
      kind: 'entity.delete',
      payload: {},
    });

    expect(result.success).toBe(false);
  });
});

describe('copilotThreadSettingsSchema / isCopilotThreadSession', () => {
  it('identifies a copilot-thread settings object', () => {
    expect(isCopilotThreadSession({ kind: 'copilot-thread' })).toBe(true);
    expect(
      isCopilotThreadSession({
        kind: 'copilot-thread',
        scope: { type: 'entity', id: 'character-anna' },
        closedSummary: 'Применено 2 предложения.',
      }),
    ).toBe(true);
  });

  it('rejects settings that are not a copilot thread', () => {
    expect(isCopilotThreadSession({})).toBe(false);
    expect(isCopilotThreadSession({ kind: 'scene' })).toBe(false);
    expect(isCopilotThreadSession(null)).toBe(false);
    expect(isCopilotThreadSession(undefined)).toBe(false);
    expect(isCopilotThreadSession('copilot-thread')).toBe(false);
  });

  it('rejects a scope missing its required type field', () => {
    const result = copilotThreadSettingsSchema.safeParse({
      kind: 'copilot-thread',
      scope: { id: 'character-anna' },
    });

    expect(result.success).toBe(false);
  });
});

describe('buildCopilotThreadSettings', () => {
  it('builds bare settings with no scope or summary', () => {
    expect(buildCopilotThreadSettings({})).toEqual({ kind: 'copilot-thread' });
  });

  it('builds settings with a scope', () => {
    expect(
      buildCopilotThreadSettings({ scope: { type: 'project' } }),
    ).toEqual({ kind: 'copilot-thread', scope: { type: 'project' } });
  });

  it('builds settings with a closed summary', () => {
    expect(
      buildCopilotThreadSettings({ closedSummary: 'Применено 1 предложение: правка сущности X.' }),
    ).toEqual({
      kind: 'copilot-thread',
      closedSummary: 'Применено 1 предложение: правка сущности X.',
    });
  });
});
