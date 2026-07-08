import { describe, expect, it } from 'vitest';
import {
  buildChecklistCopilotPrompt,
  buildCopilotThreadOptions,
  copilotTurnIdleState,
  describeCopilotProposal,
  reduceCopilotStreamEvent,
  type ChatMessage,
} from '@features/story/copilot/copilot-panel-model';
import type { CopilotProposalDto, CopilotThreadDto } from '@shared/story-copilot';
import type { CopilotStreamEvent } from '@shared/ipc';

const timestamp = '2026-07-03T10:00:00.000Z';

function chatMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'message-1',
    projectId: 'project-1',
    sessionId: 'thread-1',
    orderIndex: 0,
    role: 'user',
    status: 'complete',
    content: 'Привет',
    metadata: {},
    tokenCount: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function thread(overrides: Partial<CopilotThreadDto> = {}): CopilotThreadDto {
  return {
    id: 'thread-1',
    title: 'Тред 1',
    status: 'active',
    scope: null,
    closedSummary: null,
    createdAt: timestamp,
    pendingProposalCount: 0,
    ...overrides,
  };
}

function proposal(overrides: Partial<CopilotProposalDto> = {}): CopilotProposalDto {
  return {
    id: 'proposal-1',
    projectId: 'project-1',
    threadSessionId: 'thread-1',
    messageId: 'message-assistant-1',
    kind: 'entity.patch',
    payload: {},
    status: 'pending',
    provenance: {},
    appliedAt: null,
    error: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

describe('reduceCopilotStreamEvent', () => {
  const runId = 'run-1';

  it('started вставляет пользовательское и стримящееся сообщение ассистента, переводит фазу в running', () => {
    const userMessage = chatMessage({ id: 'user-1', role: 'user', orderIndex: 0 });
    const assistantMessage = chatMessage({
      id: 'assistant-1',
      role: 'assistant',
      status: 'streaming',
      content: '',
      orderIndex: 1,
    });
    const event: CopilotStreamEvent = {
      type: 'started',
      runId,
      projectId: 'project-1',
      sessionId: 'thread-1',
      userMessage,
      assistantMessage,
    };

    const result = reduceCopilotStreamEvent(copilotTurnIdleState, [], event);

    expect(result.state).toEqual({ phase: 'running', runId, progress: [] });
    expect(result.messages).toEqual([userMessage, assistantMessage]);
  });

  it('progress добавляет шаг к текущему running-состоянию', () => {
    const running = { phase: 'running' as const, runId, progress: [] };
    const event: CopilotStreamEvent = {
      type: 'progress',
      runId,
      projectId: 'project-1',
      sessionId: 'thread-1',
      assistantMessageId: 'assistant-1',
      step: 'recall',
      label: 'Вспоминаю контекст…',
    };

    const result = reduceCopilotStreamEvent(running, [], event);

    expect(result.state).toEqual({
      phase: 'running',
      runId,
      progress: [{ step: 'recall', label: 'Вспоминаю контекст…' }],
    });

    const secondEvent: CopilotStreamEvent = {
      ...event,
      step: 'dispatcher',
      label: 'Диспетчер решает…',
    };
    const secondResult = reduceCopilotStreamEvent(result.state, [], secondEvent);

    expect(secondResult.state).toEqual({
      phase: 'running',
      runId,
      progress: [
        { step: 'recall', label: 'Вспоминаю контекст…' },
        { step: 'dispatcher', label: 'Диспетчер решает…' },
      ],
    });
  });

  it('completed возвращает idle, заменяет ассистента финалом и просит перезагрузить предложения при непустом proposalIds', () => {
    const running = { phase: 'running' as const, runId, progress: [] };
    const assistantMessage = chatMessage({
      id: 'assistant-1',
      role: 'assistant',
      status: 'complete',
      content: 'Готово.',
      orderIndex: 1,
    });
    const event: CopilotStreamEvent = {
      type: 'completed',
      runId,
      projectId: 'project-1',
      sessionId: 'thread-1',
      assistantMessage,
      proposalIds: ['proposal-1'],
    };

    const result = reduceCopilotStreamEvent(
      running,
      [chatMessage({ id: 'user-1', orderIndex: 0 }), chatMessage({ id: 'assistant-1', status: 'streaming', orderIndex: 1 })],
      event,
    );

    expect(result.state).toEqual(copilotTurnIdleState);
    expect(result.messages).toEqual([
      chatMessage({ id: 'user-1', orderIndex: 0 }),
      assistantMessage,
    ]);
    expect(result.refreshProposals).toBe(true);
  });

  it('completed без предложений не просит перезагружать список', () => {
    const running = { phase: 'running' as const, runId, progress: [] };
    const event: CopilotStreamEvent = {
      type: 'completed',
      runId,
      projectId: 'project-1',
      sessionId: 'thread-1',
      assistantMessage: chatMessage({ id: 'assistant-1', role: 'assistant' }),
      proposalIds: [],
    };

    const result = reduceCopilotStreamEvent(running, [], event);

    expect(result.refreshProposals).toBe(false);
  });

  it('failed переводит в фазу failed с текстом ошибки', () => {
    const running = { phase: 'running' as const, runId, progress: [] };
    const event: CopilotStreamEvent = {
      type: 'failed',
      runId,
      projectId: 'project-1',
      sessionId: 'thread-1',
      assistantMessageId: 'assistant-1',
      error: { code: 'internal', message: 'Модель недоступна.' },
    };

    const result = reduceCopilotStreamEvent(running, [], event);

    expect(result.state).toEqual({ phase: 'failed', message: 'Модель недоступна.' });
  });

  it('игнорирует события чужого runId, не трогая текущее running-состояние', () => {
    const running = { phase: 'running' as const, runId, progress: [{ step: 'recall' as const, label: 'A' }] };
    const foreignEvent: CopilotStreamEvent = {
      type: 'progress',
      runId: 'other-run',
      projectId: 'project-1',
      sessionId: 'thread-1',
      assistantMessageId: 'assistant-1',
      step: 'dispatcher',
      label: 'Чужой шаг',
    };

    const result = reduceCopilotStreamEvent(running, [], foreignEvent);

    expect(result.state).toBe(running);
    expect(result.messages).toBeUndefined();
  });

  it('игнорирует failed/completed чужого runId в idle-фазе', () => {
    const foreignCompleted: CopilotStreamEvent = {
      type: 'completed',
      runId: 'other-run',
      projectId: 'project-1',
      sessionId: 'thread-1',
      assistantMessage: chatMessage({ id: 'assistant-x' }),
      proposalIds: [],
    };

    const result = reduceCopilotStreamEvent(copilotTurnIdleState, [], foreignCompleted);

    expect(result.state).toBe(copilotTurnIdleState);
    expect(result.messages).toBeUndefined();
  });
});

describe('buildCopilotThreadOptions', () => {
  it('активные треды идут первыми, архивные — за ними с пометкой «закрыт»', () => {
    const threads = [
      thread({ id: 'archived-1', title: 'Тайна Финеаса', status: 'archived', closedSummary: 'Сводка' }),
      thread({ id: 'active-1', title: 'Антагонист гильдии', status: 'active' }),
    ];

    const options = buildCopilotThreadOptions(threads);

    expect(options).toEqual([
      { id: 'active-1', label: 'Антагонист гильдии', status: 'active', closedSummary: null },
      {
        id: 'archived-1',
        label: 'Тайна Финеаса · закрыт',
        status: 'archived',
        closedSummary: 'Сводка',
      },
    ]);
  });

  it('пустой список тредов даёт пустой список опций', () => {
    expect(buildCopilotThreadOptions([])).toEqual([]);
  });
});

describe('describeCopilotProposal', () => {
  const entityLabelById = new Map([
    ['char-1', 'Мастер Корвин'],
    ['char-2', 'Дорн'],
  ]);

  it('entity.patch — резолвит заголовок по entityId и строит строки атрибутов/описания', () => {
    const card = describeCopilotProposal(
      proposal({
        kind: 'entity.patch',
        payload: {
          entityId: 'char-1',
          attributes: { возраст: '42', занятие: 'ростовщик' },
          summary: 'Тихий и методичный.',
        },
      }),
      entityLabelById,
    );

    expect(card.kindLabel).toBe('Правка сущности');
    expect(card.title).toBe('Мастер Корвин');
    expect(card.lines).toEqual([
      'возраст: 42',
      'занятие: ростовщик',
      'Описание: Тихий и методичный.',
    ]);
    expect(card.status).toBe('pending');
    expect(card.error).toBeNull();
  });

  it('entity.patch — деградирует к пустым lines для легаси-payload с ключом "visibility" (снос entity-visibility)', () => {
    // copilotEntityPatchPayloadSchema — .strict(): payload с легаси-ключом "visibility" (старый
    // proposal, сохранённый ДО сноса) не парсится целиком, а не просто теряет одну строку —
    // describeCopilotProposal деградирует к kindLabel/пустым lines (см. copilot-panel-model.ts).
    const card = describeCopilotProposal(
      proposal({
        kind: 'entity.patch',
        payload: {
          entityId: 'char-1',
          attributes: { возраст: '42' },
          visibility: 'assistant-visible',
        },
      }),
      entityLabelById,
    );

    expect(card.title).toBe('Правка сущности');
    expect(card.lines).toEqual([]);
  });

  it('entity.patch — заголовок падает на entityId, если резолва в карте нет', () => {
    const card = describeCopilotProposal(
      proposal({ kind: 'entity.patch', payload: { entityId: 'char-unknown' } }),
      entityLabelById,
    );

    expect(card.title).toBe('char-unknown');
    expect(card.lines).toEqual([]);
  });

  it('entity.create — заголовок из label (или name), строки атрибутов и связей по label цели', () => {
    const card = describeCopilotProposal(
      proposal({
        kind: 'entity.create',
        payload: {
          kindId: 'character',
          name: 'Корвин',
          label: 'Мастер Корвин',
          attributes: { занятие: 'ростовщик' },
          relations: [{ targetEntityId: 'char-2', relationType: 'держит долги' }],
        },
      }),
      entityLabelById,
    );

    // Вид сущности в шапке карточки — автор видит, ЧТО извлекается (инцидент «не знаю какой тип»).
    expect(card.kindLabel).toBe('Создание сущности · Персонаж');
    expect(card.title).toBe('Мастер Корвин');
    expect(card.lines).toEqual(['занятие: ростовщик', 'держит долги → Дорн']);
  });

  it('entity.create — вид сущности из kindId попадает в шапку карточки (не только персонаж)', () => {
    const card = describeCopilotProposal(
      proposal({
        kind: 'entity.create',
        payload: { kindId: 'faction', name: 'Асуры', label: 'Враг', attributes: { type: 'Магическая раса' } },
      }),
      entityLabelById,
    );

    expect(card.kindLabel).toBe('Создание сущности · Группа');
    expect(card.title).toBe('Враг');
  });

  it('entity.create — all-private карта видимости даёт строку-предупреждение между атрибутами и связями', () => {
    const card = describeCopilotProposal(
      proposal({
        kind: 'entity.create',
        payload: {
          kindId: 'character',
          name: 'Ивга',
          attributes: { role: 'травница', goals: 'вернуть лавку' },
          attributeVisibility: { role: 'private', goals: 'private' },
          relations: [{ targetEntityId: 'char-2', relationType: 'должница' }],
        },
      }),
      entityLabelById,
    );

    expect(card.lines).toEqual([
      'role: травница',
      'goals: вернуть лавку',
      'Атрибуты будут приватными: их видит только сама сущность.',
      'должница → Дорн',
    ]);
  });

  it('scene.propose — заголовок из title, строки места и участников по label', () => {
    const card = describeCopilotProposal(
      proposal({
        kind: 'scene.propose',
        payload: {
          title: 'Разговор в таверне',
          location: 'Таверна «Полынь»',
          participantEntityIds: ['char-1', 'char-2'],
          openingSituation: 'Вечер, дождь за окном.',
        },
      }),
      entityLabelById,
    );

    expect(card.kindLabel).toBe('Черновик сцены');
    expect(card.title).toBe('Разговор в таверне');
    expect(card.lines).toEqual(['Место: Таверна «Полынь»', 'Участники: Мастер Корвин, Дорн']);
  });

  it('parameters.patch — заголовок «Параметры», строки ключ: значение', () => {
    const card = describeCopilotProposal(
      proposal({
        kind: 'parameters.patch',
        payload: {
          patch: {
            pace: 'Быстрый',
            toneTags: ['Тревожный'],
          },
          summary: 'Настройка параметров: ускорить темп.',
        },
      }),
      entityLabelById,
    );

    expect(card.kindLabel).toBe('Параметры истории');
    expect(card.title).toBe('Параметры');
    expect(card.lines).toEqual(['pace: Быстрый', 'toneTags: Тревожный']);
  });

  it('scene.patch — заголовок из title при переименовании + строки с СОДЕРЖИМЫМ полей', () => {
    const card = describeCopilotProposal(
      proposal({
        kind: 'scene.patch',
        payload: {
          sceneSessionId: 'scene-1',
          title: 'Новое название сцены',
          openingSituation: 'Новая опенинг-ситуация.',
        },
      }),
      entityLabelById,
    );

    expect(card.kindLabel).toBe('Правка сцены');
    expect(card.title).toBe('Новое название сцены');
    // Показываем текст полей, а не имена ключей — автор должен видеть, что предлагается.
    expect(card.lines).toEqual([
      'Название: Новое название сцены',
      'Опенинг: Новая опенинг-ситуация.',
    ]);
  });

  it('scene.patch — без переименования заголовок = лейбл вида (не сырой sceneSessionId-UUID)', () => {
    const card = describeCopilotProposal(
      proposal({
        kind: 'scene.patch',
        payload: { sceneSessionId: 'scene-unknown', location: 'Новое место' },
      }),
      entityLabelById,
    );

    // Раньше падало на 'scene-unknown' (UUID); теперь — читаемый лейбл вида.
    expect(card.title).toBe('Правка сцены');
    expect(card.lines).toEqual(['Место: Новое место']);
  });

  it('scene.patch — участники/направление/актёры разворачиваются в содержательные строки', () => {
    const card = describeCopilotProposal(
      proposal({
        kind: 'scene.patch',
        payload: {
          sceneSessionId: 'scene-1',
          participantEntityIds: ['char-1', 'char-2'],
          direction: { tempo: 'steady', toneTags: ['Тревожный', 'Напряжённый'] },
          actors: [
            {
              entityId: 'char-2',
              roleLabel: 'Свидетель',
              goals: ['узнать правду'],
              conditions: ['встревожен'],
              position: 'у окна',
            },
          ],
        },
      }),
      entityLabelById,
    );

    expect(card.title).toBe('Правка сцены');
    expect(card.lines).toEqual([
      'Участники: Мастер Корвин, Дорн',
      'Направление: темп steady, тон Тревожный, Напряжённый',
      'Актёр Дорн: роль «Свидетель», цели: узнать правду, состояние: встревожен, поза: у окна',
    ]);
  });

  it('profile-field.create — заголовок из label, строки ключа и вида сущности', () => {
    const card = describeCopilotProposal(
      proposal({
        kind: 'profile-field.create',
        payload: { kindId: 'character', key: 'combat_style', label: 'Боевой стиль' },
      }),
      entityLabelById,
    );

    expect(card.kindLabel).toBe('Новое поле профиля');
    expect(card.title).toBe('Боевой стиль');
    expect(card.lines).toEqual(['Ключ: combat_style', 'Вид сущности: character']);
  });

  it('attribute-template.create — заголовок из template.label, строки ключа и вида сущности', () => {
    const card = describeCopilotProposal(
      proposal({
        kind: 'attribute-template.create',
        payload: {
          template: { kindId: 'character', key: 'combat_style', label: 'Боевой стиль' },
        },
      }),
      entityLabelById,
    );

    expect(card.kindLabel).toBe('Новый шаблон атрибута');
    expect(card.title).toBe('Боевой стиль');
    expect(card.lines).toEqual(['Ключ: combat_style', 'Вид сущности: character']);
  });

  it('битый payload — заголовок по kindLabel, пустые строки, без падения', () => {
    const card = describeCopilotProposal(
      proposal({ kind: 'scene.propose', payload: { totally: 'wrong shape' } }),
      entityLabelById,
    );

    expect(card.kindLabel).toBe('Черновик сцены');
    expect(card.title).toBe('Черновик сцены');
    expect(card.lines).toEqual([]);
  });

  it('битый payload attribute-template.create — заголовок по kindLabel, пустые строки, без падения', () => {
    const card = describeCopilotProposal(
      proposal({ kind: 'attribute-template.create', payload: { totally: 'wrong shape' } }),
      entityLabelById,
    );

    expect(card.kindLabel).toBe('Новый шаблон атрибута');
    expect(card.title).toBe('Новый шаблон атрибута');
    expect(card.lines).toEqual([]);
  });

  it('переносит error и applied-статус предложения на карточку как есть', () => {
    const card = describeCopilotProposal(
      proposal({
        kind: 'entity.patch',
        payload: { entityId: 'char-1' },
        status: 'accepted',
        error: 'Сущность архивирована.',
      }),
      entityLabelById,
    );

    expect(card.status).toBe('accepted');
    expect(card.error).toBe('Сущность архивирована.');
  });
});

describe('buildChecklistCopilotPrompt', () => {
  it('склеивает заголовок и описание пункта чек-листа', () => {
    const text = buildChecklistCopilotPrompt({
      title: 'У Дорна нет целей агента',
      description: 'Заполни хотя бы одну цель, чтобы персонаж проявлял инициативу в сцене.',
    });

    expect(text).toBe(
      'Помоги с пунктом чек-листа: У Дорна нет целей агента. Заполни хотя бы одну цель, чтобы персонаж проявлял инициативу в сцене.',
    );
  });

  it('пустое описание не оставляет висящую точку с пробелом', () => {
    const text = buildChecklistCopilotPrompt({ title: 'Нет сцен в проекте', description: '' });

    expect(text).toBe('Помоги с пунктом чек-листа: Нет сцен в проекте.');
  });
});
