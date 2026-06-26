import { describe, expect, it } from 'vitest';
import {
  CHARACTER_ASSISTANT_KIND,
  GROUP_ASSISTANT_KIND,
  LOCATION_ASSISTANT_KIND,
  buildEntityAssistantPrompt,
  buildEntityAssistantSessionCreateInput,
  clamp,
  createAssistantSessionMarker,
  formatCharacterContextResponse,
  formatProfileFieldHints,
  getAssistantCopy,
  getAssistantCreatedBy,
  getAssistantProfileLabel,
  getAssistantSessionEntityLabel,
  getLatestCompleteAssistantMessage,
  getMessageRoleLabel,
  isCharacterAssistantSession,
  parseEntityAgentPatchToolCall,
  parseEntityContextRequestToolCall,
  parseEntityProfilePatchToolCall,
  replaceRegeneratedAssistantMessage,
  type CharacterAssistantMessage,
  type CharacterAssistantSession,
  type StoryCharacterAssistantProfile,
  type StoryProject,
} from '@features/story/story-character-assistant-drawer-model';
import {
  CHARACTER_AGENT_PATCH_TOOL_NAME,
  CHARACTER_BELIEF_PATCH_TOOL_NAME,
  CHARACTER_CONTEXT_REQUEST_TOOL_NAME,
  CHARACTER_PROFILE_PATCH_TOOL_NAME,
  parseCharacterAgentPatchToolCall,
  parseCharacterContextRequestToolCall,
} from '@features/story/story-character-assistant-tools';
import { parseEntityBeliefPatchToolCall } from '@features/story/story-character-assistant-drawer-model';

const timestamp = '2026-05-29T10:00:00.000Z';

describe('story character assistant drawer model', () => {
  it('parses per-field visibility from a profile patch tool call (Ф6)', () => {
    const fromMap = parseEntityProfilePatchToolCall(
      'character',
      JSON.stringify({
        tool: CHARACTER_PROFILE_PATCH_TOOL_NAME,
        summary: 'Скрыть цели.',
        fieldVisibility: { goals: 'приватно', role: 'public' },
      }),
    );

    expect(fromMap?.patch.fieldVisibility).toEqual({ goals: 'private', role: 'public' });

    const fromArrays = parseEntityProfilePatchToolCall(
      'character',
      JSON.stringify({
        tool: CHARACTER_PROFILE_PATCH_TOOL_NAME,
        summary: 'Пометить секреты.',
        privateFields: ['fears'],
        publicFields: ['age'],
      }),
    );

    expect(fromArrays?.patch.fieldVisibility).toEqual({ fears: 'private', age: 'public' });
  });

  it('parses a belief patch tool call only for the character assistant (Ф6)', () => {
    const content = JSON.stringify({
      tool: CHARACTER_BELIEF_PATCH_TOOL_NAME,
      summary: 'Мнение о Максе.',
      target: 'CH_MAKS_2',
      aboutAttribute: 'age',
      belief: 'Максу около тридцати.',
      confidence: 0.7,
    });

    expect(parseEntityBeliefPatchToolCall('character', content)).toEqual({
      aboutAttribute: 'age',
      belief: 'Максу около тридцати.',
      confidence: 0.7,
      summary: 'Мнение о Максе.',
      target: 'CH_MAKS_2',
    });

    // Group/location assistants don't author beliefs.
    expect(parseEntityBeliefPatchToolCall('group', content)).toBeNull();
  });

  it('derives assistant copy, session labels and kind-specific markers', () => {
    expect(getAssistantCopy('character')).toEqual({
      kicker: 'Story character',
      title: 'Ассистент персонажа',
    });
    expect(getAssistantCopy('group')).toEqual({
      kicker: 'Story group',
      title: 'Ассистент группы',
    });
    expect(getAssistantCopy('location')).toEqual({
      kicker: 'Story location',
      title: 'Ассистент локации',
    });
    expect(getAssistantCreatedBy('character')).toBe('story-character-screen');
    expect(getAssistantCreatedBy('group')).toBe('story-group-screen');
    expect(getAssistantCreatedBy('location')).toBe('story-location-screen');
    expect(
      getAssistantSessionEntityLabel(profile({ displayName: '  ', refSlug: ' CH_ANNA_1 ' })),
    ).toBe('CH_ANNA_1');
    expect(
      getAssistantSessionEntityLabel(profile({ displayName: '', name: ' Анна ', refSlug: '' })),
    ).toBe('Анна');
    expect(
      getAssistantSessionEntityLabel(profile({ displayName: '', name: '', refSlug: '' })),
    ).toBe('Сущность');

    expect(createAssistantSessionMarker('character', 'entity-1')).toEqual({
      storyCharacterAssistant: {
        characterId: 'entity-1',
        kind: CHARACTER_ASSISTANT_KIND,
        version: 1,
      },
    });
    expect(createAssistantSessionMarker('group', 'entity-1')).toEqual({
      storyGroupAssistant: {
        groupId: 'entity-1',
        kind: GROUP_ASSISTANT_KIND,
        version: 1,
      },
    });
    expect(createAssistantSessionMarker('location', 'entity-1')).toEqual({
      storyLocationAssistant: {
        kind: LOCATION_ASSISTANT_KIND,
        locationId: 'entity-1',
        version: 1,
      },
    });
    expect(
      buildEntityAssistantSessionCreateInput({
        assistantKind: 'character',
        characterId: 'character-anna',
        profile: profile(),
        project: storyProject({ id: 'project-1', title: 'Тихий город' }),
      }),
    ).toMatchObject({
      projectId: 'project-1',
      title: 'Ассистент персонажа: Анна',
      settings: {
        createdBy: 'story-character-screen',
        settingsVersion: 1,
        storyCharacterAssistant: {
          characterId: 'character-anna',
          kind: CHARACTER_ASSISTANT_KIND,
        },
      },
    });
  });

  it('detects assistant sessions by assistant kind and entity marker', () => {
    expect(
      isCharacterAssistantSession(
        session({
          settings: {
            storyCharacterAssistant: {
              characterId: 'character-anna',
              kind: CHARACTER_ASSISTANT_KIND,
            },
          },
        }),
        'character',
        'character-anna',
      ),
    ).toBe(true);
    expect(
      isCharacterAssistantSession(
        session({
          settings: {
            storyGroupAssistant: {
              groupId: 'group-neighbors',
              kind: GROUP_ASSISTANT_KIND,
            },
          },
        }),
        'group',
        'group-neighbors',
      ),
    ).toBe(true);
    expect(
      isCharacterAssistantSession(
        session({
          settings: {
            storyLocationAssistant: {
              kind: LOCATION_ASSISTANT_KIND,
              locationId: 'location-yard',
            },
          },
        }),
        'location',
        'location-yard',
      ),
    ).toBe(true);
    expect(
      isCharacterAssistantSession(session({ settings: null }), 'character', 'character-anna'),
    ).toBe(false);
    expect(
      isCharacterAssistantSession(
        session({ settings: { storyCharacterAssistant: { kind: GROUP_ASSISTANT_KIND } } }),
        'character',
        'character-anna',
      ),
    ).toBe(false);
  });

  it('builds bounded prompts and field hints for character, group and location profiles', () => {
    const longProfile = {
      field: 'А'.repeat(18_010),
    };
    const project = storyProject({ title: 'Тихий город' });

    expect(
      buildEntityAssistantPrompt('character', project, profile({ profile: longProfile })),
    ).toContain('Ты AI ассистент карточки персонажа интерактивной истории.');
    expect(
      buildEntityAssistantPrompt('character', project, profile({ profile: longProfile })),
    ).toContain('[карточка обрезана для системного промпта]');
    const characterPrompt = buildEntityAssistantPrompt(
      'character',
      project,
      profile({
        agent: {
          boundariesText: 'Не раскрывать тайну.',
          displayName: 'Анна-агент',
          enabled: false,
          goalsText: 'Держать сцену живой.',
        },
      }),
    );
    expect(characterPrompt).toContain(CHARACTER_AGENT_PATCH_TOOL_NAME);
    expect(characterPrompt).toContain('Текущая конфигурация агента персонажа');
    expect(characterPrompt).toContain('"displayName": "Анна-агент"');
    expect(buildEntityAssistantPrompt('group', project, profile())).toContain(
      'Группа не является одним человеком',
    );
    expect(buildEntityAssistantPrompt('location', project, profile())).toContain(
      'visual пиши как SD-friendly location visual prompt',
    );
    expect(
      formatProfileFieldHints([
        {
          description: 'Внешний вид',
          includeInContext: false,
          key: 'appearance',
          promptHint: 'Только видимые детали.',
        },
        {
          description: 'Оценка внешней выразительности персонажа.',
          fieldType: 'number',
          includeInContext: true,
          key: 'attractiveness_level',
          promptHint: 'Заполняй числом от 1 до 10.',
          settings: { max: 10, min: 1, step: 1, unit: 'ур.' },
          valueFormat: 'number',
        } as unknown as Parameters<typeof formatProfileFieldHints>[0][number],
      ]),
    ).toBe(
      [
        '- appearance (context:no): type=unknown; format=unknown; settings=none; description=Внешний вид; aiHint=Только видимые детали.',
        '- attractiveness_level (context:yes): type=number; format=number; settings=min=1, max=10, step=1, unit=ур.; description=Оценка внешней выразительности персонажа.; aiHint=Заполняй числом от 1 до 10.',
      ].join('\n'),
    );
    expect(formatProfileFieldHints([])).toBe('Активных полей нет.');
  });

  it('routes tool-call parsing and labels by assistant kind', () => {
    expect(
      parseEntityProfilePatchToolCall(
        'character',
        JSON.stringify({
          tool: 'character.propose_profile_patch',
          summary: 'Обновить внешность',
          appearance: 'темные волосы',
          attractiveness_level: 7,
        }),
      )?.summary,
    ).toBe('Обновить внешность');
    expect(
      parseEntityProfilePatchToolCall(
        'character',
        JSON.stringify({
          tool: 'character.propose_profile_patch',
          summary: 'Обновить кастомное поле',
          attractiveness_level: 7,
        }),
      )?.patch.profile,
    ).toEqual({ attractiveness_level: '7' });
    expect(
      parseEntityProfilePatchToolCall(
        'group',
        JSON.stringify({
          tool: 'group.propose_profile_patch',
          summary: 'Обновить состав',
          members_summary: 'Анна; Игрок',
        }),
      )?.summary,
    ).toBe('Обновить состав');
    expect(
      parseEntityProfilePatchToolCall(
        'location',
        JSON.stringify({
          tool: 'location.propose_profile_patch',
          summary: 'Обновить двор',
          visual: 'старый деревянный забор',
        }),
      )?.summary,
    ).toBe('Обновить двор');
    expect(
      parseCharacterAgentPatchToolCall(
        JSON.stringify({
          tool: CHARACTER_AGENT_PATCH_TOOL_NAME,
          summary: 'Заполнить агента',
          enabled: true,
          displayName: 'Артем',
          goals: ['защищать сестру', 'не раскрывать ритуал слишком рано'],
          boundaries: ['не знать чужие секреты без сцены'],
        }),
      )?.patch,
    ).toEqual({
      boundaries: 'не знать чужие секреты без сцены',
      displayName: 'Артем',
      enabled: true,
      goals: 'защищать сестру\nне раскрывать ритуал слишком рано',
    });
    expect(
      parseEntityAgentPatchToolCall(
        'character',
        JSON.stringify({
          tool: CHARACTER_AGENT_PATCH_TOOL_NAME,
          summary: 'Настроить агента',
          displayName: 'Держит реплики короткими.',
        }),
      )?.summary,
    ).toBe('Настроить агента');
    expect(
      parseEntityAgentPatchToolCall(
        'group',
        JSON.stringify({
          tool: CHARACTER_AGENT_PATCH_TOOL_NAME,
          summary: 'Настроить агента',
          displayName: 'Держит реплики короткими.',
        }),
      ),
    ).toBeNull();
    expect(parseEntityProfilePatchToolCall('character', '{}')).toBeNull();
    expect(getAssistantProfileLabel('character')).toBe('персонажа');
    expect(getAssistantProfileLabel('group')).toBe('группы');
    expect(getAssistantProfileLabel('location')).toBe('локации');
  });

  it('parses on-request context tool calls and ignores non-character kinds', () => {
    expect(
      parseCharacterContextRequestToolCall(
        JSON.stringify({
          tool: CHARACTER_CONTEXT_REQUEST_TOOL_NAME,
          summary: 'нужны соседи и черновик',
          draft: true,
          entities: ['CH_BORIS_1', 'Двор'],
        }),
      ),
    ).toEqual({
      allEntities: false,
      draft: true,
      entities: ['CH_BORIS_1', 'Двор'],
      summary: 'нужны соседи и черновик',
    });
    expect(
      parseCharacterContextRequestToolCall(
        JSON.stringify({ tool: CHARACTER_CONTEXT_REQUEST_TOOL_NAME, entities: ['*'] }),
      ),
    ).toMatchObject({ allEntities: true, draft: false, entities: [] });
    // No requested payload (no draft, no entities) → not a usable request.
    expect(
      parseCharacterContextRequestToolCall(
        JSON.stringify({ tool: CHARACTER_CONTEXT_REQUEST_TOOL_NAME, summary: 'пусто' }),
      ),
    ).toBeNull();
    expect(parseCharacterContextRequestToolCall(JSON.stringify({ tool: 'other.tool' }))).toBeNull();
    // Dispatcher only wires the context tool for character assistants.
    const requestJson = JSON.stringify({
      tool: CHARACTER_CONTEXT_REQUEST_TOOL_NAME,
      draft: true,
    });
    expect(parseEntityContextRequestToolCall('character', requestJson)?.draft).toBe(true);
    expect(parseEntityContextRequestToolCall('group', requestJson)).toBeNull();
    expect(parseEntityContextRequestToolCall('location', requestJson)).toBeNull();
  });

  it('exposes the roster and request_context tool only when extra context is provided', () => {
    const project = storyProject({ title: 'Тихий город' });
    const withoutContext = buildEntityAssistantPrompt('character', project, profile());

    expect(withoutContext).not.toContain(CHARACTER_CONTEXT_REQUEST_TOOL_NAME);
    expect(withoutContext).not.toContain('Другие сущности проекта');

    const withContext = buildEntityAssistantPrompt('character', project, profile(), {
      draftAvailable: true,
      roster: [
        { kindId: 'character', label: 'Борис', refSlug: 'CH_BORIS_1', summary: 'Сосед сверху.' },
        { kindId: 'location', label: 'Двор', refSlug: 'LOC_YARD_1', summary: '' },
      ],
    });

    expect(withContext).toContain(CHARACTER_CONTEXT_REQUEST_TOOL_NAME);
    expect(withContext).toContain('Другие сущности проекта');
    expect(withContext).toContain('- Борис (CH_BORIS_1, character) — Сосед сверху.');
    expect(withContext).toContain('- Двор (LOC_YARD_1, location)');
  });

  it('formats fetched context with draft, entity attributes and missing refs', () => {
    const response = formatCharacterContextResponse({
      draftMarkdown: 'Городок у моря.',
      entities: [
        {
          attributes: { appearance: 'седые волосы', goals: '' },
          kindId: 'character',
          label: 'Борис',
          refSlug: 'CH_BORIS_1',
          summary: 'Сосед сверху.',
          visibility: 'assistant-visible',
        },
      ],
      missing: ['CH_GHOST_9'],
    });

    expect(response).toContain('[Контекст по запросу ассистента]');
    expect(response).toContain('## Черновик/сеттинг истории\nГородок у моря.');
    expect(response).toContain('## Борис (CH_BORIS_1, character)');
    expect(response).toContain('- appearance: седые волосы');
    expect(response).not.toContain('- goals:');
    expect(response).toContain('Не найдены сущности: CH_GHOST_9.');
    expect(formatCharacterContextResponse({ draftMarkdown: null, entities: [], missing: [] })).toContain(
      'Запрошенный контекст недоступен.',
    );
  });

  it('derives message labels, latest assistant message and regeneration windows', () => {
    const messages = [
      message({ id: 'system-1', orderIndex: 0, role: 'system' }),
      message({ id: 'user-1', orderIndex: 1, role: 'user' }),
      message({ id: 'assistant-1', orderIndex: 2, role: 'assistant' }),
      message({ id: 'user-2', orderIndex: 3, role: 'user' }),
      message({ id: 'assistant-2', orderIndex: 4, role: 'assistant' }),
    ];

    expect(getMessageRoleLabel('user')).toBe('Вы');
    expect(getMessageRoleLabel('assistant')).toBe('Ассистент');
    expect(getMessageRoleLabel('tool')).toBe('Tool');
    expect(getMessageRoleLabel('system')).toBe('System');
    expect(getLatestCompleteAssistantMessage(messages)?.id).toBe('assistant-2');
    expect(
      replaceRegeneratedAssistantMessage(
        messages,
        message({ id: 'user-2', content: 'Уточнение', orderIndex: 3, role: 'user' }),
        message({ id: 'assistant-2-next', orderIndex: 4, role: 'assistant' }),
      ).map((item) => item.id),
    ).toEqual(['system-1', 'user-1', 'assistant-1', 'user-2', 'assistant-2-next']);
    expect(clamp(5, 0, 2)).toBe(2);
    expect(clamp(-1, 0, 2)).toBe(0);
  });
});

function storyProject(overrides: Partial<StoryProject> = {}): StoryProject {
  return {
    id: 'project-1',
    title: 'История',
    type: 'interactive-story',
    description: '',
    createdAt: timestamp,
    updatedAt: timestamp,
    lastOpenedAt: null,
    storyDraft: '',
    storySetup: {
      templateId: 'slice-of-life',
      templateName: 'Slice of life',
      parameters: {},
      canvasLayout: null,
    },
    ...overrides,
  };
}

function session(overrides: Partial<CharacterAssistantSession> = {}): CharacterAssistantSession {
  return {
    id: 'session-1',
    projectId: 'project-1',
    title: 'Ассистент',
    settings: {},
    createdAt: timestamp,
    updatedAt: timestamp,
    lastMessageAt: null,
    ...overrides,
  };
}

function profile(
  overrides: Partial<StoryCharacterAssistantProfile> = {},
): StoryCharacterAssistantProfile {
  return {
    description: 'Соседка из квартиры напротив.',
    displayName: 'Анна',
    fields: [
      {
        description: 'Внешний вид',
        includeInContext: true,
        key: 'appearance',
        promptHint: 'Только видимые детали.',
      },
    ],
    id: 'character-anna',
    importance: '3',
    name: 'Анна',
    profile: {
      appearance: 'темные волосы',
    },
    refSlug: 'CH_ANNA_1',
    status: 'draft',
    visibility: 'assistant-visible',
    ...overrides,
  };
}

function message(overrides: Partial<CharacterAssistantMessage> = {}): CharacterAssistantMessage {
  return {
    id: 'message-1',
    projectId: 'project-1',
    sessionId: 'session-1',
    orderIndex: 0,
    role: 'assistant',
    status: 'complete',
    content: 'Ответ',
    metadata: {},
    tokenCount: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}
