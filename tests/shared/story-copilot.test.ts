import { describe, expect, it } from 'vitest';
import {
  buildCopilotThreadSettings,
  copilotDispatcherDecisionSchema,
  copilotEntityCreatePayloadSchema,
  copilotEntityPatchPayloadSchema,
  copilotProposalPayloadSchema,
  copilotSceneProposePayloadSchema,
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

describe('copilotEntityPatchPayloadSchema (Ф5: agent section)', () => {
  it('accepts a patch with a full agent section', () => {
    const result = copilotEntityPatchPayloadSchema.safeParse({
      entityId: 'character-anna',
      agent: {
        enabled: true,
        displayName: 'Анна',
        initiative: 'high',
        voice: 'terse',
        goals: ['выяснить правду'],
        boundaries: ['не раскрывать секрет сестры'],
      },
    });

    expect(result.success).toBe(true);
  });

  it('accepts a partial agent section (only goals)', () => {
    const result = copilotEntityPatchPayloadSchema.safeParse({
      entityId: 'character-anna',
      agent: { goals: ['выяснить правду'] },
    });

    expect(result.success).toBe(true);
  });

  it('rejects an invalid initiative value', () => {
    const result = copilotEntityPatchPayloadSchema.safeParse({
      entityId: 'character-anna',
      agent: { initiative: 'extreme' },
    });

    expect(result.success).toBe(false);
  });

  it('rejects an unknown key inside the agent section (strict)', () => {
    const result = copilotEntityPatchPayloadSchema.safeParse({
      entityId: 'character-anna',
      agent: { publicPersona: 'мусор' },
    });

    expect(result.success).toBe(false);
  });
});

describe('copilotSceneProposePayloadSchema', () => {
  it('accepts a minimal valid scene proposal', () => {
    const result = copilotSceneProposePayloadSchema.safeParse({
      title: 'Утро на кухне',
      participantEntityIds: ['character-anna'],
      openingSituation: 'Анна допивает остывший чай, разглядывая письмо на столе.',
    });

    expect(result.success).toBe(true);
  });

  it('accepts a full scene proposal with location text and entity link', () => {
    const result = copilotSceneProposePayloadSchema.safeParse({
      title: 'Утро на кухне',
      location: 'Кухня в доме Анны',
      locationEntityId: 'location-kitchen',
      participantEntityIds: ['character-anna', 'character-max'],
      openingSituation: 'Анна и Макс молча пьют чай, избегая смотреть друг на друга.',
    });

    expect(result.success).toBe(true);
  });

  it('rejects a proposal with no participants', () => {
    const result = copilotSceneProposePayloadSchema.safeParse({
      title: 'Утро на кухне',
      participantEntityIds: [],
      openingSituation: 'Пустая сцена.',
    });

    expect(result.success).toBe(false);
  });

  it('rejects more than 12 participants', () => {
    const result = copilotSceneProposePayloadSchema.safeParse({
      title: 'Толпа',
      participantEntityIds: Array.from({ length: 13 }, (_, index) => `character-${index}`),
      openingSituation: 'Слишком много народу.',
    });

    expect(result.success).toBe(false);
  });

  it('rejects unknown fields (strict)', () => {
    const result = copilotSceneProposePayloadSchema.safeParse({
      title: 'Утро на кухне',
      participantEntityIds: ['character-anna'],
      openingSituation: 'Сцена.',
      unknownField: 'мусор',
    });

    expect(result.success).toBe(false);
  });
});

describe('copilotProposalPayloadSchema (Ф5: scene.propose)', () => {
  it('routes scene.propose to the scene propose schema', () => {
    const result = copilotProposalPayloadSchema.safeParse({
      kind: 'scene.propose',
      payload: {
        title: 'Утро на кухне',
        participantEntityIds: ['character-anna'],
        openingSituation: 'Сцена.',
      },
    });

    expect(result.success).toBe(true);
  });

  it('rejects a scene.propose kind with an entity.create-shaped payload', () => {
    const result = copilotProposalPayloadSchema.safeParse({
      kind: 'scene.propose',
      payload: { kindId: 'character', name: 'Марк', attributes: {} },
    });

    expect(result.success).toBe(false);
  });
});

describe('copilotDispatcherDecisionSchema', () => {
  it('accepts a reply decision', () => {
    const result = copilotDispatcherDecisionSchema.safeParse({
      action: 'reply',
      text: 'Уточни, пожалуйста, о каком персонаже речь.',
    });

    expect(result.success).toBe(true);
  });

  it('accepts an operation decision for entity.create with kindId', () => {
    const result = copilotDispatcherDecisionSchema.safeParse({
      action: 'operation',
      operation: 'entity.create',
      kindId: 'character',
      instruction: 'Создай нового персонажа — соседку Анны по имени Ольга.',
    });

    expect(result.success).toBe(true);
  });

  it('accepts an operation decision for entity.patch with targetEntityId', () => {
    const result = copilotDispatcherDecisionSchema.safeParse({
      action: 'operation',
      operation: 'entity.patch',
      targetEntityId: 'character-anna',
      instruction: 'Заполни характер и роль Анны.',
    });

    expect(result.success).toBe(true);
  });

  it('accepts an operation decision for audit.fill and scene.propose', () => {
    expect(
      copilotDispatcherDecisionSchema.safeParse({
        action: 'operation',
        operation: 'audit.fill',
        instruction: 'Заполни пропуски из чек-листа.',
      }).success,
    ).toBe(true);
    expect(
      copilotDispatcherDecisionSchema.safeParse({
        action: 'operation',
        operation: 'scene.propose',
        instruction: 'Предложи сцену для утра на кухне.',
      }).success,
    ).toBe(true);
  });

  it('rejects an unknown action', () => {
    const result = copilotDispatcherDecisionSchema.safeParse({
      action: 'ignore',
      text: 'мусор',
    });

    expect(result.success).toBe(false);
  });

  it('rejects an unknown operation kind', () => {
    const result = copilotDispatcherDecisionSchema.safeParse({
      action: 'operation',
      operation: 'entity.delete',
      instruction: 'Удали сущность.',
    });

    expect(result.success).toBe(false);
  });

  it('rejects a reply decision with empty text', () => {
    const result = copilotDispatcherDecisionSchema.safeParse({ action: 'reply', text: '' });

    expect(result.success).toBe(false);
  });

  it('rejects an operation decision missing instruction', () => {
    const result = copilotDispatcherDecisionSchema.safeParse({
      action: 'operation',
      operation: 'entity.create',
      kindId: 'character',
    });

    expect(result.success).toBe(false);
  });

  it('rejects unknown fields on a reply decision (strict)', () => {
    const result = copilotDispatcherDecisionSchema.safeParse({
      action: 'reply',
      text: 'Ответ.',
      extraField: 'мусор',
    });

    expect(result.success).toBe(false);
  });
});
