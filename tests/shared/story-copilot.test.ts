import { describe, expect, it } from 'vitest';
import {
  buildCopilotThreadSettings,
  COPILOT_SURFACE_OPERATIONS,
  copilotThreadScopeInputSchema,
  resolveAllowedCopilotOperations,
  copilotAttributeTemplatePayloadSchema,
  copilotBeliefAuthorPayloadSchema,
  copilotDispatcherDecisionSchema,
  copilotDraftPatchPayloadSchema,
  copilotEntityCreatePayloadSchema,
  copilotEntityPatchPayloadSchema,
  copilotParametersPatchPayloadSchema,
  copilotProfileFieldCreatePayloadSchema,
  copilotProposalPayloadSchema,
  copilotScenePatchPayloadSchema,
  copilotSceneProposePayloadSchema,
  copilotThreadSettingsSchema,
  isCopilotThreadSession,
} from '@shared/story-copilot';

describe('copilotEntityPatchPayloadSchema', () => {
  it('accepts an entityId-only patch (all other fields optional)', () => {
    const result = copilotEntityPatchPayloadSchema.safeParse({ entityId: 'character-anna' });

    expect(result.success).toBe(true);
  });

  it('accepts a full patch with attributes and attribute visibility overrides', () => {
    const result = copilotEntityPatchPayloadSchema.safeParse({
      entityId: 'character-anna',
      attributes: { role: 'соседка' },
      summary: 'Соседка, которая замечает детали.',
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

  it('rejects the legacy "visibility" field (entity-visibility снесена)', () => {
    const result = copilotEntityPatchPayloadSchema.safeParse({
      entityId: 'character-anna',
      visibility: 'assistant-visible',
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
    expect(buildCopilotThreadSettings({ scope: { surface: 'project' } })).toEqual({
      kind: 'copilot-thread',
      scope: { surface: 'project' },
    });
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

  it('accepts an operation decision for draft.patch, draft.extract, and beliefs.extract (Ф7a)', () => {
    expect(
      copilotDispatcherDecisionSchema.safeParse({
        action: 'operation',
        operation: 'draft.patch',
        instruction: 'Напиши завязку истории.',
      }).success,
    ).toBe(true);
    expect(
      copilotDispatcherDecisionSchema.safeParse({
        action: 'operation',
        operation: 'draft.extract',
        instruction: 'Извлеки персонажей из черновика.',
      }).success,
    ).toBe(true);
    expect(
      copilotDispatcherDecisionSchema.safeParse({
        action: 'operation',
        operation: 'beliefs.extract',
        instruction: 'Извлеки убеждения персонажей из черновика.',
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

describe('copilotDraftPatchPayloadSchema (Ф7a)', () => {
  it('accepts a valid draft patch payload', () => {
    const result = copilotDraftPatchPayloadSchema.safeParse({
      revisedMarkdown: '# Тихий город\n\nАнна слышит шаги на лестнице.',
      summary: 'Добавил открывающую сцену.',
    });

    expect(result.success).toBe(true);
  });

  it('rejects an empty revisedMarkdown', () => {
    const result = copilotDraftPatchPayloadSchema.safeParse({
      revisedMarkdown: '',
      summary: 'Пустой черновик.',
    });

    expect(result.success).toBe(false);
  });

  it('rejects revisedMarkdown longer than 200_000 characters', () => {
    const result = copilotDraftPatchPayloadSchema.safeParse({
      revisedMarkdown: 'a'.repeat(200_001),
      summary: 'Слишком длинный черновик.',
    });

    expect(result.success).toBe(false);
  });

  it('rejects a payload missing summary', () => {
    const result = copilotDraftPatchPayloadSchema.safeParse({
      revisedMarkdown: 'Текст черновика.',
    });

    expect(result.success).toBe(false);
  });

  it('rejects unknown fields (strict)', () => {
    const result = copilotDraftPatchPayloadSchema.safeParse({
      revisedMarkdown: 'Текст черновика.',
      summary: 'Правка.',
      unknownField: 'мусор',
    });

    expect(result.success).toBe(false);
  });
});

describe('copilotBeliefAuthorPayloadSchema (Ф7a)', () => {
  it('accepts a minimal valid belief payload', () => {
    const result = copilotBeliefAuthorPayloadSchema.safeParse({
      holderEntityId: 'character-anna',
      targetEntityId: 'character-max',
      belief: 'Анна думает, что Макс скрывает правду о пожаре.',
    });

    expect(result.success).toBe(true);
  });

  it('accepts a full belief payload with aboutAttribute and confidence', () => {
    const result = copilotBeliefAuthorPayloadSchema.safeParse({
      holderEntityId: 'character-anna',
      targetEntityId: 'character-max',
      aboutAttribute: 'role',
      belief: 'Анна думает, что Макс — торговец контрабандой.',
      confidence: 0.8,
    });

    expect(result.success).toBe(true);
  });

  it('rejects a payload missing holderEntityId', () => {
    const result = copilotBeliefAuthorPayloadSchema.safeParse({
      targetEntityId: 'character-max',
      belief: 'Убеждение без держателя.',
    });

    expect(result.success).toBe(false);
  });

  it('rejects an empty belief', () => {
    const result = copilotBeliefAuthorPayloadSchema.safeParse({
      holderEntityId: 'character-anna',
      targetEntityId: 'character-max',
      belief: '',
    });

    expect(result.success).toBe(false);
  });

  it('rejects confidence outside 0..1', () => {
    const result = copilotBeliefAuthorPayloadSchema.safeParse({
      holderEntityId: 'character-anna',
      targetEntityId: 'character-max',
      belief: 'Убеждение.',
      confidence: 1.5,
    });

    expect(result.success).toBe(false);
  });

  it('rejects unknown fields (strict)', () => {
    const result = copilotBeliefAuthorPayloadSchema.safeParse({
      holderEntityId: 'character-anna',
      targetEntityId: 'character-max',
      belief: 'Убеждение.',
      unknownField: 'мусор',
    });

    expect(result.success).toBe(false);
  });
});

describe('copilotProposalPayloadSchema (Ф7a: draft.patch, belief.author)', () => {
  it('routes draft.patch to the draft patch schema', () => {
    const result = copilotProposalPayloadSchema.safeParse({
      kind: 'draft.patch',
      payload: { revisedMarkdown: 'Текст черновика.', summary: 'Правка.' },
    });

    expect(result.success).toBe(true);
  });

  it('routes belief.author to the belief author schema', () => {
    const result = copilotProposalPayloadSchema.safeParse({
      kind: 'belief.author',
      payload: {
        holderEntityId: 'character-anna',
        targetEntityId: 'character-max',
        belief: 'Убеждение.',
      },
    });

    expect(result.success).toBe(true);
  });

  it('rejects a draft.patch kind with a belief.author-shaped payload', () => {
    const result = copilotProposalPayloadSchema.safeParse({
      kind: 'draft.patch',
      payload: {
        holderEntityId: 'character-anna',
        targetEntityId: 'character-max',
        belief: 'Убеждение.',
      },
    });

    expect(result.success).toBe(false);
  });
});

describe('copilotParametersPatchPayloadSchema (Ф7b)', () => {
  it('accepts a minimal patch with a single scalar field', () => {
    const result = copilotParametersPatchPayloadSchema.safeParse({
      patch: { pace: 'Быстрый' },
      summary: 'Ускорить темп.',
    });

    expect(result.success).toBe(true);
  });

  it('accepts a full patch with genres and toneTags', () => {
    const result = copilotParametersPatchPayloadSchema.safeParse({
      patch: {
        agencyMode: 'open',
        detailLevel: 'dense',
        genres: ['Триллер', 'Драма'],
        notes: 'Держать тревожный подтекст.',
        pace: 'Быстрый',
        perspective: 'third-person-limited',
        rating: 'mature',
        toneTags: ['Тревожный'],
      },
      summary: 'Смещаю жанр к триллеру с тревожным тоном.',
    });

    expect(result.success).toBe(true);
  });

  it('accepts an empty patch object (zero keys is a valid shape at schema level)', () => {
    const result = copilotParametersPatchPayloadSchema.safeParse({
      patch: {},
      summary: 'Без изменений.',
    });

    expect(result.success).toBe(true);
  });

  it('rejects an invalid enum value inside patch', () => {
    const result = copilotParametersPatchPayloadSchema.safeParse({
      patch: { pace: 'Сверхбыстрый' },
      summary: 'Недопустимый темп.',
    });

    expect(result.success).toBe(false);
  });

  it('rejects a payload missing summary', () => {
    const result = copilotParametersPatchPayloadSchema.safeParse({
      patch: { pace: 'Быстрый' },
    });

    expect(result.success).toBe(false);
  });

  it('rejects unknown top-level fields (strict)', () => {
    const result = copilotParametersPatchPayloadSchema.safeParse({
      patch: { pace: 'Быстрый' },
      summary: 'Ускорить темп.',
      unknownField: 'мусор',
    });

    expect(result.success).toBe(false);
  });

  it('rejects unknown fields inside patch (strict)', () => {
    const result = copilotParametersPatchPayloadSchema.safeParse({
      patch: { pace: 'Быстрый', unknownField: 'мусор' },
      summary: 'Ускорить темп.',
    });

    expect(result.success).toBe(false);
  });

  it('routes parameters.patch to the parameters patch schema via copilotProposalPayloadSchema', () => {
    const result = copilotProposalPayloadSchema.safeParse({
      kind: 'parameters.patch',
      payload: { patch: { pace: 'Медленный' }, summary: 'Замедлить темп.' },
    });

    expect(result.success).toBe(true);
  });
});

describe('copilotScenePatchPayloadSchema (Ф7c)', () => {
  it('accepts a sceneSessionId-only patch (all other fields optional)', () => {
    const result = copilotScenePatchPayloadSchema.safeParse({ sceneSessionId: 'scene-1' });

    expect(result.success).toBe(true);
  });

  it('accepts a full patch with direction and one actor', () => {
    const result = copilotScenePatchPayloadSchema.safeParse({
      sceneSessionId: 'scene-1',
      title: 'Разговор в таверне',
      location: 'Таверна «Полынь»',
      locationEntityId: 'location-tavern',
      participantEntityIds: ['character-anna', 'character-max'],
      openingSituation: 'Вечер, дождь за окном.',
      possibleDevelopments: ['Анна признаётся', 'Макс уходит'],
      direction: {
        tempo: 'slow',
        toneTags: ['Тревожный'],
        notes: 'Держать напряжение.',
        maxReactors: 2,
      },
      actors: [
        {
          entityId: 'character-anna',
          roleLabel: 'Хозяйка таверны',
          instructions: 'Скрывает тревогу.',
          goals: ['узнать правду о письме'],
          conditions: ['встревожена'],
          position: 'за барной стойкой',
        },
      ],
    });

    expect(result.success).toBe(true);
  });

  it('accepts locationEntityId: null to explicitly unlink the location entity', () => {
    const result = copilotScenePatchPayloadSchema.safeParse({
      sceneSessionId: 'scene-1',
      locationEntityId: null,
    });

    expect(result.success).toBe(true);
  });

  it('rejects a payload without sceneSessionId', () => {
    const result = copilotScenePatchPayloadSchema.safeParse({ title: 'Без цели патча.' });

    expect(result.success).toBe(false);
  });

  it('rejects more than 12 actors', () => {
    const actors = Array.from({ length: 13 }, (_, index) => ({ entityId: `character-${index}` }));
    const result = copilotScenePatchPayloadSchema.safeParse({ sceneSessionId: 'scene-1', actors });

    expect(result.success).toBe(false);
  });

  it('rejects an invalid tempo enum value', () => {
    const result = copilotScenePatchPayloadSchema.safeParse({
      sceneSessionId: 'scene-1',
      direction: { tempo: 'сверхбыстрый' },
    });

    expect(result.success).toBe(false);
  });

  it('rejects unknown fields on an actor (strict)', () => {
    const result = copilotScenePatchPayloadSchema.safeParse({
      sceneSessionId: 'scene-1',
      actors: [{ entityId: 'character-anna', unknownField: 'мусор' }],
    });

    expect(result.success).toBe(false);
  });

  it('rejects unknown top-level fields (strict)', () => {
    const result = copilotScenePatchPayloadSchema.safeParse({
      sceneSessionId: 'scene-1',
      unknownField: 'мусор',
    });

    expect(result.success).toBe(false);
  });
});

describe('copilotProfileFieldCreatePayloadSchema (Ф7c)', () => {
  it('accepts a minimal valid field-create payload (kindId, key, label only)', () => {
    const result = copilotProfileFieldCreatePayloadSchema.safeParse({
      kindId: 'character',
      key: 'combat_style',
      label: 'Боевой стиль',
    });

    expect(result.success).toBe(true);
  });

  it('accepts a full field-create payload with select settings', () => {
    const result = copilotProfileFieldCreatePayloadSchema.safeParse({
      kindId: 'character',
      key: 'combat_style',
      label: 'Боевой стиль',
      description: 'Как персонаж дерётся.',
      fieldType: 'select',
      valueFormat: 'enum_one',
      genderScope: 'all',
      defaultVisibility: 'public',
      isRequired: false,
      includeInContext: true,
      promptHint: 'Одно из значений списка.',
      settings: { options: ['Фехтование', 'Магия'] },
    });

    expect(result.success).toBe(true);
  });

  it('rejects a key with uppercase or non-snake_case characters', () => {
    const result = copilotProfileFieldCreatePayloadSchema.safeParse({
      kindId: 'character',
      key: 'CombatStyle',
      label: 'Боевой стиль',
    });

    expect(result.success).toBe(false);
  });

  it('rejects a payload missing label', () => {
    const result = copilotProfileFieldCreatePayloadSchema.safeParse({
      kindId: 'character',
      key: 'combat_style',
    });

    expect(result.success).toBe(false);
  });
});

describe('copilotAttributeTemplatePayloadSchema (Ф7c)', () => {
  it('accepts a minimal valid template payload wrapped in `template`', () => {
    const result = copilotAttributeTemplatePayloadSchema.safeParse({
      template: { key: 'combat_style', label: 'Боевой стиль' },
    });

    expect(result.success).toBe(true);
  });

  it('accepts a full template payload', () => {
    const result = copilotAttributeTemplatePayloadSchema.safeParse({
      template: {
        kindId: 'character',
        key: 'combat_style',
        label: 'Боевой стиль',
        description: 'Как персонаж дерётся.',
        fieldType: 'select',
        valueFormat: 'enum_one',
        genderScope: 'all',
        defaultVisibility: 'public',
        includeInContext: true,
        isRequired: false,
        isNsfw: false,
        promptHint: 'Одно из значений списка.',
        settings: { options: ['Фехтование', 'Магия'] },
      },
    });

    expect(result.success).toBe(true);
  });

  it('rejects a payload without the `template` wrapper (flattened fields at top level)', () => {
    const result = copilotAttributeTemplatePayloadSchema.safeParse({
      key: 'combat_style',
      label: 'Боевой стиль',
    });

    expect(result.success).toBe(false);
  });

  it('rejects a template missing the required key', () => {
    const result = copilotAttributeTemplatePayloadSchema.safeParse({
      template: { label: 'Боевой стиль' },
    });

    expect(result.success).toBe(false);
  });
});

describe('copilotProposalPayloadSchema (Ф7c: scene.patch, profile-field.create, attribute-template.create)', () => {
  it('routes scene.patch to the scene patch schema', () => {
    const result = copilotProposalPayloadSchema.safeParse({
      kind: 'scene.patch',
      payload: { sceneSessionId: 'scene-1', title: 'Новое название' },
    });

    expect(result.success).toBe(true);
  });

  it('routes profile-field.create to the profile field create schema', () => {
    const result = copilotProposalPayloadSchema.safeParse({
      kind: 'profile-field.create',
      payload: { kindId: 'character', key: 'combat_style', label: 'Боевой стиль' },
    });

    expect(result.success).toBe(true);
  });

  it('routes attribute-template.create to the attribute template schema', () => {
    const result = copilotProposalPayloadSchema.safeParse({
      kind: 'attribute-template.create',
      payload: { template: { key: 'combat_style', label: 'Боевой стиль' } },
    });

    expect(result.success).toBe(true);
  });

  it('rejects a scene.patch kind with a profile-field.create-shaped payload', () => {
    const result = copilotProposalPayloadSchema.safeParse({
      kind: 'scene.patch',
      payload: { kindId: 'character', key: 'combat_style', label: 'Боевой стиль' },
    });

    expect(result.success).toBe(false);
  });
});

describe('copilotDispatcherDecisionSchema (Ф7c: scene.patch, profile-field.create, attribute-template.create)', () => {
  it('accepts operation decisions for the three new operations', () => {
    expect(
      copilotDispatcherDecisionSchema.safeParse({
        action: 'operation',
        operation: 'scene.patch',
        targetEntityId: 'scene-1',
        instruction: 'Добавь актёра в сцену.',
      }).success,
    ).toBe(true);
    expect(
      copilotDispatcherDecisionSchema.safeParse({
        action: 'operation',
        operation: 'profile-field.create',
        kindId: 'character',
        instruction: 'Предложи поле «боевой стиль».',
      }).success,
    ).toBe(true);
    expect(
      copilotDispatcherDecisionSchema.safeParse({
        action: 'operation',
        operation: 'attribute-template.create',
        instruction: 'Предложи шаблон атрибута для боевого стиля.',
      }).success,
    ).toBe(true);
  });
});

describe('copilotThreadScopeInputSchema — нормализация легаси + каноническая форма', () => {
  it('маппит легаси { type: "entity", id } → { surface: "entity", entityId }', () => {
    expect(copilotThreadScopeInputSchema.parse({ type: 'entity', id: 'character-anna' })).toEqual({
      surface: 'entity',
      entityId: 'character-anna',
    });
  });

  it('маппит легаси { type: "scene", id } → { surface: "scene", sceneId }', () => {
    expect(copilotThreadScopeInputSchema.parse({ type: 'scene', id: 'scene-1' })).toEqual({
      surface: 'scene',
      sceneId: 'scene-1',
    });
  });

  it('маппит легаси { type: "draft" } и { type: "project" } на surface', () => {
    expect(copilotThreadScopeInputSchema.parse({ type: 'draft' })).toEqual({ surface: 'draft' });
    expect(copilotThreadScopeInputSchema.parse({ type: 'project' })).toEqual({ surface: 'project' });
  });

  it('пропускает новую каноническую форму как есть', () => {
    const scope = { surface: 'entity', entityId: 'character-anna', entityKindId: 'character' };

    expect(copilotThreadScopeInputSchema.parse(scope)).toEqual(scope);
  });

  it('легаси-scope в настройках треда не роняет isCopilotThreadSession (тред не пропадает из списка)', () => {
    const legacySettings = { kind: 'copilot-thread', scope: { type: 'entity', id: 'character-anna' } };

    expect(isCopilotThreadSession(legacySettings)).toBe(true);
    expect(copilotThreadSettingsSchema.parse(legacySettings).scope).toEqual({
      surface: 'entity',
      entityId: 'character-anna',
    });
  });
});

describe('resolveAllowedCopilotOperations — гейтинг операций по экрану', () => {
  it('parameters → только parameters.patch', () => {
    expect(resolveAllowedCopilotOperations({ surface: 'parameters' })).toEqual(['parameters.patch']);
  });

  it('world-wiki (кодекс) → включает draft.extract и остальные операции наполнения кодекса', () => {
    const allowed = resolveAllowedCopilotOperations({ surface: 'world-wiki' });

    // Пустая страница мира зовёт «извлеки из черновика» → draft.extract обязан быть доступен здесь.
    expect(allowed).toContain('draft.extract');
    expect(allowed).toContain('entity.create');
    expect(allowed).toContain('beliefs.extract');
    expect(allowed).toContain('relations.extract');
  });

  it('entity-карточка → правки открытой сущности + операции наполнения кодекса из черновика', () => {
    const allowed = resolveAllowedCopilotOperations({ surface: 'entity' });

    expect(allowed).toContain('entity.patch');
    expect(allowed).toContain('profile-field.create');
    // Извлечение из черновика (draft.extract и др.) — проектного уровня, доступно и с карточки сущности.
    expect(allowed).toContain('draft.extract');
    expect(allowed).toContain('beliefs.extract');
    // Конфиг-операции чужих экранов сюда не попадают.
    expect(allowed).not.toContain('parameters.patch');
    expect(allowed).not.toContain('scene.patch');
  });

  it('project / отсутствие scope → все операции (фолбэк, старое неограниченное поведение)', () => {
    expect(resolveAllowedCopilotOperations({ surface: 'project' })).toEqual(
      COPILOT_SURFACE_OPERATIONS.project,
    );
    expect(resolveAllowedCopilotOperations(null)).toEqual(COPILOT_SURFACE_OPERATIONS.project);
    expect(resolveAllowedCopilotOperations(undefined)).toEqual(COPILOT_SURFACE_OPERATIONS.project);
  });

  it('memory / session → пусто (reply-only)', () => {
    expect(resolveAllowedCopilotOperations({ surface: 'memory' })).toEqual([]);
    expect(resolveAllowedCopilotOperations({ surface: 'session' })).toEqual([]);
  });
});
