import { describe, expect, it } from 'vitest';
import {
  buildStoryWriterRerankQuery,
  buildStoryWriterTurnInstruction,
  type StoryWriterTurnInput,
} from '@main/story/story-writer';
import type { StorySceneSharedMemory } from '@shared/story-scene-memory';

const SHARED: StorySceneSharedMemory = {
  location: 'Кухня',
  timeBlock: 'утро',
  present: ['anna', 'max'],
  currentThread: 'кто оставил записку',
  tone: 'напряжённый',
  tempo: 'steady',
  objectStates: [{ id: 'door', label: 'дверь', state: 'приоткрыта' }],
  positions: [{ entityId: 'anna', pose: 'спиной у плиты' }],
  openQuestions: [
    { id: 'note', text: 'кто оставил записку?', status: 'open' },
    { id: 'past', text: 'почему расстались?', status: 'resolved' },
  ],
  beats: [],
};

function turnInput(overrides: Partial<StoryWriterTurnInput> = {}): StoryWriterTurnInput {
  return {
    sceneView: { shared: SHARED },
    topK: [{ id: '1', kind: 'mem', text: 'Анна боится Макса' }],
    npcPublicOutputs: [
      { entityId: 'anna', action: 'отводит взгляд', line: 'Доброе утро.', visibleEmotion: null },
    ],
    stimulus: { visibleAction: 'я вхожу на кухню', oocDirective: 'мягче' },
    priorAssistantMessage: 'Утро было тихим.',
    ...overrides,
  };
}

describe('buildStoryWriterRerankQuery', () => {
  it('joins beat, present and visible action, skipping empties', () => {
    expect(
      buildStoryWriterRerankQuery({
        beatHint: 'к развязке',
        present: ['anna', 'max'],
        visibleAction: 'я вхожу',
      }),
    ).toBe('к развязке. present: anna, max. я вхожу');

    expect(
      buildStoryWriterRerankQuery({ beatHint: null, present: [], visibleAction: 'я вхожу' }),
    ).toBe('я вхожу');
  });
});

describe('buildStoryWriterTurnInstruction', () => {
  it('renders only public scene state, NPC public outputs, stimulus and one prior message', () => {
    const instruction = buildStoryWriterTurnInstruction(turnInput());

    expect(instruction).toContain('location: Кухня');
    expect(instruction).toContain('отводит взгляд');
    expect(instruction).toContain('Доброе утро.');
    expect(instruction).toContain('я вхожу на кухню');
    expect(instruction).toContain('мягче');
    expect(instruction).toContain('Анна боится Макса');
    expect(instruction).toContain('Утро было тихим.');
    // open questions only
    expect(instruction).toContain('кто оставил записку?');
    expect(instruction).not.toContain('почему расстались?');
  });

  it('scene awareness: renders objective, a recent-beats tail and a sceneChanges block only when present', () => {
    const withChronicle = buildStoryWriterTurnInstruction(
      turnInput({
        sceneView: {
          shared: {
            ...SHARED,
            objective: 'Совет решает судьбу маяка.',
            beats: Array.from({ length: 8 }, (_, index) => ({
              id: `b-${index}`,
              text: `бит ${index}`,
            })),
            sceneChanges: [
              { turnIndex: 2, kind: 'character-left', detail: 'Тимофей покидает сцену.', entityId: 'tim' },
            ],
          },
        },
      }),
    );

    expect(withChronicle).toContain('objective: Совет решает судьбу маяка.');
    // Хвост из 6 битов: самые старые (0, 1) отрезаны.
    expect(withChronicle).toContain('бит 7');
    expect(withChronicle).toContain('бит 2');
    expect(withChronicle).not.toContain('бит 1');
    expect(withChronicle).toContain('sceneChanges (недавние перемены): Тимофей покидает сцену.');

    // Без изменений — блока sceneChanges нет (промпт байт-в-байт прежний), objective: none.
    const bare = buildStoryWriterTurnInstruction(turnInput());
    expect(bare).toContain('objective: none');
    expect(bare).not.toContain('sceneChanges (недавние перемены)');
  });

  it('forbids a character addressing itself and pins each line to its own NPC', () => {
    const instruction = buildStoryWriterTurnInstruction(turnInput());

    expect(instruction).toContain('Ни один персонаж не обращается к самому себе');
    expect(instruction).toContain('Каждую реплику приписывай ровно тому персонажу');
  });

  it('scopes positions to present and forbids voicing absent characters', () => {
    const instruction = buildStoryWriterTurnInstruction(
      turnInput({
        sceneView: {
          shared: {
            ...SHARED,
            present: ['anna'],
            positions: [
              { entityId: 'anna', pose: 'спиной у плиты' },
              { entityId: 'max', pose: 'стоит в дверях' },
            ],
            conditions: { anna: [{ tag: 'встревожена', since: 1 }], max: [{ tag: 'зол', since: 1 }] },
          },
        },
      }),
    );

    // present теперь только Анна; позиция/состояние Макса в инструкцию не попадают.
    expect(instruction).toContain('present: anna');
    expect(instruction).toContain('anna: спиной у плиты');
    expect(instruction).not.toContain('в дверях');
    expect(instruction).not.toContain('зол');
    // Жёсткая директива против возврата отсутствующих в кадр.
    expect(instruction).toContain('физически присутствуют ТОЛЬКО персонажи из present');
  });

  it('has no channel for private content (firewall invariant)', () => {
    // No private layer / NpcPrivateProposal / self-report type is accepted by the builder.
    // A private phrase that is never passed must never appear.
    const instruction = buildStoryWriterTurnInstruction(turnInput());

    expect(instruction).not.toContain('боюсь'); // would be a (Я:) self-report — never passed
    expect(instruction).not.toContain('psyche');
    expect(instruction).not.toContain('currentThought');
  });

  it('lists silent present NPCs and warns not to fabricate their lines (Ф3 turn-taking)', () => {
    const instruction = buildStoryWriterTurnInstruction(
      turnInput({
        silentNpcEntityIds: ['max'],
        entityLabels: new Map([
          ['anna', 'Анна'],
          ['max', 'Макс'],
        ]),
      }),
    );

    expect(instruction).toContain('Присутствуют, но промолчали в этот ход');
    expect(instruction).toContain('в кадре, реплик им не придумывай):\nМакс');
    // Правило: молчащих не оживлять репликой и не делать центром.
    expect(instruction).toContain('придумывай им реплик');
  });

  it('renders «none» for the silent block when nobody stayed silent (Ф3 turn-taking)', () => {
    const instruction = buildStoryWriterTurnInstruction(turnInput());

    expect(instruction).toContain('в кадре, реплик им не придумывай):\nnone');
  });

  it('annotates a semantically-addressed but silent NPC as «(к нему обратились)» (Ф2→Ф3)', () => {
    const instruction = buildStoryWriterTurnInstruction(
      turnInput({
        silentNpcEntityIds: ['max', 'sam'],
        addressedSilentNpcEntityIds: ['max'],
        entityLabels: new Map([
          ['max', 'Макс'],
          ['sam', 'Сэм'],
        ]),
      }),
    );

    expect(instruction).toContain('Макс (к нему обратились)');
    // sam молчит, но не был адресован смыслово → без пометки.
    expect(instruction).not.toContain('Сэм (к нему обратились)');
    // Правило: молчание задетого — заметный бит, а не игнор.
    expect(instruction).toContain('покажи его молчание как заметный бит');
  });

  it('annotates a planner-chosen background NPC as «(фон)» (Ф4 back-channel)', () => {
    const instruction = buildStoryWriterTurnInstruction(
      turnInput({
        silentNpcEntityIds: ['max', 'sam'],
        backgroundNpcEntityIds: ['max'],
        entityLabels: new Map([
          ['max', 'Макс'],
          ['sam', 'Сэм'],
        ]),
      }),
    );

    expect(instruction).toContain('Макс (фон)');
    expect(instruction).not.toContain('Сэм (фон)');
    // Правило: фоновому — короткий невербальный штрих.
    expect(instruction).toContain('короткий НЕВЕРБАЛЬНЫЙ штрих');
  });

  it('prefers «(к нему обратились)» over «(фон)» when an NPC is both (Ф2/Ф4)', () => {
    const instruction = buildStoryWriterTurnInstruction(
      turnInput({
        silentNpcEntityIds: ['max'],
        addressedSilentNpcEntityIds: ['max'],
        backgroundNpcEntityIds: ['max'],
        entityLabels: new Map([['max', 'Макс']]),
      }),
    );

    expect(instruction).toContain('Макс (к нему обратились)');
    expect(instruction).not.toContain('Макс (фон)');
  });

  it('renders parallel conversation clusters when the scene schisms (Ф7)', () => {
    const instruction = buildStoryWriterTurnInstruction(
      turnInput({
        conversationClusters: [
          ['anna', 'max'],
          ['sam', 'kim'],
        ],
        entityLabels: new Map([
          ['anna', 'Анна'],
          ['max', 'Макс'],
          ['sam', 'Сэм'],
          ['kim', 'Ким'],
        ]),
      }),
    );

    expect(instruction).toContain('Параллельные разговоры в этот ход');
    expect(instruction).toContain('НЕ сливай в один общий обмен');
    expect(instruction).toContain('- разговор 1: Анна, Макс');
    expect(instruction).toContain('- разговор 2: Сэм, Ким');
  });

  it('omits the cluster block for a single (non-schismed) conversation (Ф7)', () => {
    const single = buildStoryWriterTurnInstruction(turnInput({ conversationClusters: [['anna', 'max']] }));
    const none = buildStoryWriterTurnInstruction(turnInput());

    expect(single).not.toContain('Параллельные разговоры');
    // Малая сцена без кластеров — байт-в-байт прежний промпт (блок отсутствует).
    expect(none).not.toContain('Параллельные разговоры');
    expect(single).toBe(none);
  });

  it('renders a «Покинули сцену» block naming departed setup participants (Ф5 G-A)', () => {
    const instruction = buildStoryWriterTurnInstruction(
      turnInput({
        departedEntityIds: ['max'],
        entityLabels: new Map([
          ['anna', 'Анна'],
          ['max', 'Макс'],
        ]),
      }),
    );

    expect(instruction).toContain('Покинули сцену: Макс — не возвращай их в кадр.');
  });

  it('names multiple departed characters in the order given', () => {
    const instruction = buildStoryWriterTurnInstruction(
      turnInput({
        departedEntityIds: ['max', 'sam'],
        entityLabels: new Map([
          ['max', 'Макс'],
          ['sam', 'Сэм'],
        ]),
      }),
    );

    expect(instruction).toContain('Покинули сцену: Макс, Сэм — не возвращай их в кадр.');
  });

  it('omits the «Покинули сцену» block when nobody left (byte-for-byte, Ф5 G-A)', () => {
    const withEmptyList = buildStoryWriterTurnInstruction(turnInput({ departedEntityIds: [] }));
    const withoutField = buildStoryWriterTurnInstruction(turnInput());

    expect(withEmptyList).not.toContain('Покинули сцену');
    expect(withoutField).not.toContain('Покинули сцену');
    expect(withEmptyList).toBe(withoutField);
  });

  it('marks a concealed present entity with the «(скрыт)» suffix in the present line, non-concealed ones get none', () => {
    const instruction = buildStoryWriterTurnInstruction(
      turnInput({
        concealedEntityIds: ['max'],
        entityLabels: new Map([
          ['anna', 'Анна'],
          ['max', 'Макс'],
        ]),
      }),
    );

    expect(instruction).toContain('present: Анна | Макс (скрыт)');
    expect(instruction).not.toContain('Анна (скрыт)');
  });

  it('renders the concealed-presence block, listing every concealed entity, with an anchor only when known (Скрытое присутствие)', () => {
    const instruction = buildStoryWriterTurnInstruction(
      turnInput({
        sceneView: {
          shared: {
            ...SHARED,
            present: ['anna', 'max', 'sam'],
            positions: [
              { entityId: 'anna', pose: 'спиной у плиты' },
              { entityId: 'sam', pose: 'сидит', anchor: 'за бочками' },
            ],
          },
        },
        concealedEntityIds: ['max', 'sam'],
        entityLabels: new Map([
          ['anna', 'Анна'],
          ['max', 'Макс'],
          ['sam', 'Сэм'],
        ]),
      }),
    );

    // max без записи в positions → без якоря; sam с anchor → «(за бочками)».
    expect(instruction).toContain('Скрыто присутствуют и подслушивают: Макс, Сэм (за бочками).');
    expect(instruction).toContain('Персонажи сцены о них НЕ знают.');
    expect(instruction).toContain('НЕ называй скрытых по имени');
    // Якорь не выдумывается для того, у кого его нет, и пустых скобок нет.
    expect(instruction).not.toContain('Макс (за бочками)');
    expect(instruction).not.toContain('Макс ()');
  });

  it('omits the concealed-presence block when concealedEntityIds is empty or omitted (byte-for-byte)', () => {
    const withEmptyList = buildStoryWriterTurnInstruction(turnInput({ concealedEntityIds: [] }));
    const withoutField = buildStoryWriterTurnInstruction(turnInput());

    expect(withEmptyList).not.toContain('Скрыто присутствуют');
    expect(withoutField).not.toContain('Скрыто присутствуют');
    expect(withEmptyList).toBe(withoutField);
  });

  it('renders the «Раскрывают себя» block with labels when revealedEntityIds is non-empty', () => {
    const instruction = buildStoryWriterTurnInstruction(
      turnInput({
        revealedEntityIds: ['max'],
        entityLabels: new Map([
          ['anna', 'Анна'],
          ['max', 'Макс'],
        ]),
      }),
    );

    expect(instruction).toContain('Раскрывают себя в этот ход: Макс —');
    expect(instruction).toContain('до сих пор этот персонаж скрыто присутствовал в сцене (подслушивал)');
    expect(instruction).toContain('момент обнаружения');
  });

  it('names multiple revealed characters in the order given', () => {
    const instruction = buildStoryWriterTurnInstruction(
      turnInput({
        revealedEntityIds: ['max', 'sam'],
        entityLabels: new Map([
          ['max', 'Макс'],
          ['sam', 'Сэм'],
        ]),
      }),
    );

    expect(instruction).toContain('Раскрывают себя в этот ход: Макс, Сэм —');
  });

  it('omits the «Раскрывают себя» block when revealedEntityIds is empty or omitted (byte-for-byte)', () => {
    const withEmptyList = buildStoryWriterTurnInstruction(turnInput({ revealedEntityIds: [] }));
    const withoutField = buildStoryWriterTurnInstruction(turnInput());

    expect(withEmptyList).not.toContain('Раскрывают себя');
    expect(withoutField).not.toContain('Раскрывают себя');
    expect(withEmptyList).toBe(withoutField);
  });

  it('byte-for-byte: omitting concealedEntityIds/revealedEntityIds entirely reproduces the exact prior-style prompt', () => {
    const withUndefinedFields = buildStoryWriterTurnInstruction(
      turnInput({ concealedEntityIds: undefined, revealedEntityIds: undefined }),
    );
    const withoutFieldsAtAll = buildStoryWriterTurnInstruction(turnInput());

    expect(withUndefinedFields).toEqual(withoutFieldsAtAll);
    expect(withUndefinedFields).not.toContain('Скрыто присутствуют');
    expect(withUndefinedFields).not.toContain('Раскрывают себя');

    // Сверка со «снапшотом» прежнего промпта целиком (базовый turnInput()) — ловит случайно
    // добавленную пустую строку/заголовок, которую точечные toContain-проверки выше не заметят.
    const expected = [
      'Ты пишешь прозу следующего бита интерактивной истории. Пиши только прозу — без списков, JSON и служебных пометок.',
      'Источник истины — актуальное состояние сцены ниже. Не сбрасывай уже установленное (локация, предметы, позы, расположение): оно сохраняется между ходами.',
      'positions и conditions — жёсткие физические ограничения. Не давай персонажу действий, несовместимых с его позой/расположением/состоянием (например: тот, кто стоит спиной, не «смотрит на» собеседника без явного поворота; связанный/удерживаемый не двигается свободно). Если поза меняется — сначала опиши само движение.',
      'В сцене физически присутствуют ТОЛЬКО персонажи из present. Не давай реплик, действий, взглядов или внутренних состояний тем, кого нет в present — даже если они фигурировали в предыдущем фрагменте прозы или в памяти: считай, что они ушли или находятся вне сцены. Не возвращай их в кадр по своей инициативе.',
      'Не выдумывай скрытые мотивации или факты сверх данного. Реакции НПС бери только из их публичных выходов ниже — у тебя нет доступа к их приватным мыслям.',
      'Ни один персонаж не обращается к самому себе и не отвечает на собственную реплику: реплики, взгляды и реакции всегда направлены на ДРУГИХ участников. Каждую реплику приписывай ровно тому персонажу, чей это публичный выход.',
      'Не давай каждому присутствующему персонажу действие или реплику каждый ход; часть может оставаться на фоне. Избегай дословного повтора недавних жестов.',
      'Промолчавшие в этот ход НПС (список ниже) НЕ исчезли — они по-прежнему в сцене. Можешь отметить их присутствие лёгким штрихом (жест, взгляд, продолжение прежнего занятия) или оставить на фоне, но НЕ придумывай им реплик и не делай молчащего центром. Молчание — часть сцены, а не «персонажа тут нет». Если промолчавший помечен «(к нему обратились)» — покажи его молчание как заметный бит (пауза, отведённый взгляд, уклонение): это осмысленный отказ ответить, а не игнор. Помеченный «(фон)» — дай короткий НЕВЕРБАЛЬНЫЙ штрих (кивок, усмешка, переглядывание), без реплик и без новых фактов.',
      'OOC — авторская директива на ход: учитывай направление, но не превращай её в реплику или действие персонажа.',
      '',
      'Состояние сцены:',
      'location: Кухня',
      'timeBlock: утро',
      'present: anna | max',
      'objective: none',
      'currentThread: кто оставил записку',
      'tone: напряжённый',
      'tempo: steady',
      'objectStates: дверь: приоткрыта',
      'positions: anna: спиной у плиты',
      'conditions: none',
      'openQuestions: кто оставил записку?',
      'recentBeats (это уже случилось — не переоткрывай): none',
      '',
      'Действие игрока: я вхожу на кухню',
      'OOC-директива: мягче',
      '',
      'Публичные выходы НПС в этот ход (только это видно снаружи):',
      '- anna: действие: отводит взгляд; реплика: Доброе утро.',
      '',
      'Присутствуют, но промолчали в этот ход (в кадре, реплик им не придумывай):',
      'none',
      '',
      'Релевантная память (top-k):',
      '[mem:1] Анна боится Макса',
      '',
      'Предыдущий фрагмент прозы (только для манеры, не копируй):',
      'Утро было тихим.',
    ].join('\n');

    expect(withoutFieldsAtAll).toBe(expected);
  });
});
