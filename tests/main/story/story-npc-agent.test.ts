// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import type { ProviderAdapter, ProviderChatCompletionResult } from '@main/providers/types';
import {
  runStoryNpcAgent,
  type StoryNpcAgentPersona,
} from '@main/story/story-npc-agent';
import type { StoryNpcSceneView, StoryPublicPlayerStimulus } from '@shared/story-turn-firewall';
import type { StoryScenePrivateMemory, StorySceneSharedMemory } from '@shared/story-scene-memory';

const PERSONA: StoryNpcAgentPersona = {
  entityId: 'anna',
  displayName: 'Анна',
  initiative: 'med',
  voice: 'natural',
  boundaries: [],
  privateRedactionText: 'Анна тайно отравила деда прошлой зимой.',
};

const SHARED: StorySceneSharedMemory = {
  location: 'Кухня',
  timeBlock: 'утро',
  present: ['anna', 'max'],
  currentThread: null,
  tone: null,
  tempo: null,
  objectStates: [],
  positions: [],
  openQuestions: [],
  beats: [],
};

const SELF: StoryScenePrivateMemory = {
  entityId: 'anna',
  perceptionLog: [],
  psyche: [],
  goals: [],
  relationshipDeltas: [],
};

const SCENE_VIEW: StoryNpcSceneView = { shared: SHARED, self: SELF };
const STIMULUS: StoryPublicPlayerStimulus = { visibleAction: 'смотрю на Анну', oocDirective: '' };

function adapterReturning(...contents: string[]): ProviderAdapter {
  const queue = [...contents];
  const completeChat = vi.fn(
    async (): Promise<ProviderChatCompletionResult> => ({
      content: queue.shift() ?? 'junk',
      finishReason: 'stop',
    }),
  );

  return { kind: 'mock', listModels: vi.fn(), completeChat, streamChat: vi.fn() } as never;
}

function baseInput(adapter: ProviderAdapter) {
  return {
    adapter,
    providerId: 'p',
    model: 'm',
    settings: {},
    persona: PERSONA,
    sceneView: SCENE_VIEW,
    subjectiveContextBlock: 'Субъективный контекст персонажа:\nnone',
    topK: [],
    ancestorPublicOutputs: [],
    stimulus: STIMULUS,
    beatHint: null,
    initiative: false,
    recentTranscript: '',
  };
}

describe('runStoryNpcAgent', () => {
  it('produces a strict public output and a private proposal', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        action: 'отводит взгляд',
        line: 'Доброе утро.',
        visibleEmotion: 'насторожена',
        perception: ['Макс пристально смотрит'],
        psycheSignals: [
          { kind: 'currentThought', stateKey: 'default', summary: 'он что-то подозревает', targetEntityId: null },
        ],
      }),
    );

    const outcome = await runStoryNpcAgent(baseInput(adapter));

    expect(outcome.status).toBe('ok');
    expect(Object.keys(outcome.public).sort()).toEqual([
      'action',
      'entityId',
      'line',
      'visibleEmotion',
    ]);
    expect(outcome.public.line).toBe('Доброе утро.');
    expect(outcome.private.psycheSignals).toHaveLength(1);
    expect(outcome.private.perceptionDeltas).toEqual([{ text: 'Макс пристально смотрит' }]);
  });

  it('feeds objective relation facts into the prompt as a guaranteed (non-rerank) fact block', async () => {
    const adapter = adapterReturning(JSON.stringify({ action: null, line: 'Угу.', visibleEmotion: null }));

    await runStoryNpcAgent({
      ...baseInput(adapter),
      relationFacts: ['Артём → Алина: брат/сестра'],
    });

    const everyMessage = (adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls
      .flatMap((call) => (call[0] as { messages: { content: string }[] }).messages)
      .map((message) => message.content)
      .join('\n');

    expect(everyMessage).toContain('Связи между персонажами');
    expect(everyMessage).toContain('Артём → Алина: брат/сестра');
  });

  it('renders an addressed private aside distinctly from the public visible action', async () => {
    const adapter = adapterReturning(JSON.stringify({ line: 'Поняла.' }));

    await runStoryNpcAgent({
      ...baseInput(adapter),
      playerAside: { mode: 'addressed', text: 'Ольга сказала, что маяк тушили вручную.' },
    });

    const everyMessage = (adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls
      .flatMap((call) => (call[0] as { messages: { content: string }[] }).messages)
      .map((message) => message.content)
      .join('\n');

    expect(everyMessage).toContain('Тебе вполголоса (не слышат другие): Ольга сказала, что маяк тушили вручную.');
  });

  it('renders an observed private aside as the pre-redacted observation sentence, without the private text', async () => {
    const adapter = adapterReturning(JSON.stringify({ line: 'Ты чего шепчешься?' }));

    await runStoryNpcAgent({
      ...baseInput(adapter),
      playerAside: { mode: 'observed', text: 'Игрок вполголоса говорит с Анна — слов не разобрать.' },
    });

    const everyMessage = (adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls
      .flatMap((call) => (call[0] as { messages: { content: string }[] }).messages)
      .map((message) => message.content)
      .join('\n');

    expect(everyMessage).toContain('Игрок вполголоса говорит с Анна — слов не разобрать.');
    expect(everyMessage).not.toContain('Тебе вполголоса');
  });

  it('omits any aside line when playerAside is not provided', async () => {
    const adapter = adapterReturning(JSON.stringify({ line: 'Доброе утро.' }));

    await runStoryNpcAgent(baseInput(adapter));

    const everyMessage = (adapter.completeChat as ReturnType<typeof vi.fn>).mock.calls
      .flatMap((call) => (call[0] as { messages: { content: string }[] }).messages)
      .map((message) => message.content)
      .join('\n');

    expect(everyMessage).not.toContain('вполголоса');
  });

  it('guards against self-addressing: forbids it in the role rules and marks own lines in the recent transcript', async () => {
    let captured: { systemPrompt: string; userPrompt: string; rawResponse: string } | null = null;
    const adapter = adapterReturning(JSON.stringify({ line: 'Привет.' }));

    await runStoryNpcAgent({
      ...baseInput(adapter),
      recentTranscript: 'assistant: Анна вздохнула. «Я подожду», — сказала она.',
      captureTrace: (trace) => {
        captured = trace;
      },
    });

    const trace = captured as { systemPrompt: string; userPrompt: string } | null;

    // Hard rule in the persona instructions: never address or answer yourself.
    expect(trace?.systemPrompt).toContain('Никогда не обращайся к самому себе');
    // Recent transcript is labelled so the NPC reads its own past lines as its own, not a stranger's.
    expect(trace?.userPrompt).toContain('слова и действия Анна здесь — твои собственные');
  });

  it('gates open questions by addressee: hides aboutEntityIds that exclude this NPC, keeps untagged + own', async () => {
    let captured: { userPrompt: string } | null = null;
    const adapter = adapterReturning(JSON.stringify({ line: 'Угу.' }));

    await runStoryNpcAgent({
      ...baseInput(adapter),
      sceneView: {
        shared: {
          ...SHARED,
          openQuestions: [
            { id: 'q-scene', text: 'Кто запер дверь', status: 'open' },
            { id: 'q-max', text: 'Что скрывает Макс', status: 'open', aboutEntityIds: ['max'] },
            { id: 'q-anna', text: 'Боится ли Анна правды', status: 'open', aboutEntityIds: ['anna'] },
            { id: 'q-both', text: 'Доверяют ли они друг другу', status: 'open', aboutEntityIds: ['anna', 'max'] },
          ],
        },
        self: SELF,
      },
      captureTrace: (trace) => {
        captured = trace;
      },
    });

    const userPrompt = (captured as { userPrompt: string } | null)?.userPrompt ?? '';

    // Untagged (scene-wide) + tagged-with-anna + multi-addressee-including-anna survive.
    expect(userPrompt).toContain('Кто запер дверь');
    expect(userPrompt).toContain('Боится ли Анна правды');
    expect(userPrompt).toContain('Доверяют ли они друг другу');
    // Tagged for max only — withheld from Anna's prompt.
    expect(userPrompt).not.toContain('Что скрывает Макс');
  });

  it('Ф5: shows the asker their own dangling question past the aboutEntityIds gate and nudges to return', async () => {
    let captured: { userPrompt: string } | null = null;
    const adapter = adapterReturning(JSON.stringify({ line: 'Угу.' }));

    await runStoryNpcAgent({
      ...baseInput(adapter),
      sceneView: {
        shared: {
          ...SHARED,
          // Задан Анной (persona), но помечен «про Макса» — гейт aboutEntityIds исключил бы её,
          // однако как АВТОР она видит свой вопрос всё равно.
          openQuestions: [
            {
              id: 'q-mine',
              text: 'Куда делись деньги',
              status: 'open',
              aboutEntityIds: ['max'],
              askedByEntityId: 'anna',
            },
          ],
        },
        self: SELF,
      },
      captureTrace: (trace) => {
        captured = trace;
      },
    });

    const userPrompt = (captured as { userPrompt: string } | null)?.userPrompt ?? '';

    expect(userPrompt).toContain('Куда делись деньги');
    expect(userPrompt).toContain('тебе так и не ответили');
  });

  it('redacts private-notes fragments that leak into public fields', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ action: null, line: 'Я не отравила деда!', visibleEmotion: null }),
    );

    const outcome = await runStoryNpcAgent(baseInput(adapter));

    expect(outcome.public.line).not.toContain('отравила');
    expect(outcome.public.line).toContain('[redacted]');
  });

  it('degrades to background after three attempts with no salvageable output', async () => {
    // Broken JSON fragments: no parseable object and not a clean short line (contain "{").
    const adapter = adapterReturning('{broken', '{still broken', '{nope', '{never');

    const outcome = await runStoryNpcAgent(baseInput(adapter));

    expect(outcome.status).toBe('degraded');
    expect(outcome.public).toEqual({
      entityId: 'anna',
      action: null,
      line: null,
      visibleEmotion: null,
    });
    expect(adapter.completeChat).toHaveBeenCalledTimes(3);
  });

  it('parses leniently when nested psycheSignals are malformed', async () => {
    const adapter = adapterReturning(
      JSON.stringify({
        line: 'Доброе утро.',
        psycheSignals: [{ kind: 'happy', mood: 'good' }],
      }),
    );

    const outcome = await runStoryNpcAgent(baseInput(adapter));

    expect(outcome.status).toBe('ok');
    expect(outcome.public.line).toBe('Доброе утро.');
    // Malformed signal (bad kind) dropped, not a hard failure.
    expect(outcome.private.psycheSignals).toEqual([]);
  });

  it('accepts key aliases like speech/emotion', async () => {
    const adapter = adapterReturning(JSON.stringify({ speech: 'Привет.', emotion: 'радость' }));

    const outcome = await runStoryNpcAgent(baseInput(adapter));

    expect(outcome.public.line).toBe('Привет.');
    expect(outcome.public.visibleEmotion).toBe('радость');
  });

  it('salvages a short prose reply when the model ignores JSON', async () => {
    const adapter = adapterReturning('не json', 'тоже не json', 'Я тебя помню.');

    const outcome = await runStoryNpcAgent(baseInput(adapter));

    expect(outcome.status).toBe('ok');
    expect(outcome.public.line).toBe('Я тебя помню.');
    expect(adapter.completeChat).toHaveBeenCalledTimes(3);
  });

  it('builds a clean role-play prompt with names, not raw ids or a field-dump', async () => {
    let captured: { systemPrompt: string; userPrompt: string; rawResponse: string } | null = null;
    const adapter = adapterReturning(JSON.stringify({ line: 'Привет.' }));

    await runStoryNpcAgent({
      ...baseInput(adapter),
      entityLabels: new Map([
        ['anna', 'Анна'],
        ['max', 'Макс'],
      ]),
      ancestorPublicOutputs: [
        { entityId: 'max', action: null, line: 'Ты пришла.', visibleEmotion: null },
      ],
      captureTrace: (trace) => {
        captured = trace;
      },
    });

    const trace = captured as { systemPrompt: string; userPrompt: string } | null;
    const prompt = `${trace?.systemPrompt ?? ''}\n${trace?.userPrompt ?? ''}`;

    expect(trace?.systemPrompt).toContain('Ты — Анна');
    // Осознание сцены (Волна 1): агрегат «Рядом с тобой» — по строке на соседа.
    expect(prompt).toContain('Рядом с тобой:');
    expect(prompt).toContain('- Макс');
    expect(prompt).toContain('Макс: «Ты пришла.»');
    // no machine field-dump
    expect(prompt).not.toContain('persona.entityId');
    expect(prompt).not.toContain('currentThread:');
    expect(prompt).not.toContain('visibleAction:');
    // Raw ids are allowed ONLY in the dedicated targetEntityId roster, never in the narrative.
    const rosterStart = prompt.lastIndexOf('id персонажей рядом');
    const narrative = prompt.slice(0, rosterStart);
    expect(rosterStart).toBeGreaterThanOrEqual(0);
    expect(narrative).not.toContain('anna');
    expect(narrative).not.toContain('max');
    expect(prompt).toContain('- max: Макс');
  });

  it('scene awareness: builds a situational anchor (place link, premise, chronicle, self pose, per-neighbor lines)', async () => {
    let captured: { systemPrompt: string; userPrompt: string } | null = null;
    const adapter = adapterReturning(JSON.stringify({ line: 'Да.' }));

    await runStoryNpcAgent({
      ...baseInput(adapter),
      sceneView: {
        shared: {
          ...SHARED,
          objective: 'Совет решает судьбу маяка.',
          currentThread: 'Спор о ключах от маяка.',
          beats: [
            { id: 'b-0-0', text: 'Старый бит, не должен попасть.' },
            { id: 'b-1-0', text: 'Макс обвинил Анну.' },
            { id: 'b-2-0', text: 'Анна отпёрлась.' },
            { id: 'b-3-0', text: 'Дверь хлопнула.' },
          ],
          sceneChanges: [
            { turnIndex: 2, kind: 'character-left', detail: 'Тимофей покидает сцену.', entityId: 'tim' },
          ],
          positions: [
            { entityId: 'anna', pose: 'сидит у стола' },
            { entityId: 'max', pose: 'стоит у окна' },
            { entityId: 'tim', pose: 'у двери' },
          ],
          conditions: {
            max: [
              { tag: 'ранен', severity: 'тяжёлое', since: 1, visibility: 'observable' },
              { tag: 'затаённая ярость', since: 1 },
            ],
          },
        },
        self: SELF,
      },
      locationEntityLabel: 'Кухня маяка',
      entityLabels: new Map([
        ['anna', 'Анна'],
        ['max', 'Макс'],
        ['tim', 'Тимофей'],
      ]),
      captureTrace: (trace) => {
        captured = trace;
      },
    });

    const userPrompt = (captured as { userPrompt: string } | null)?.userPrompt ?? '';

    // Связка «Место:» ↔ профиль локации-сущности.
    expect(userPrompt).toContain('Описание этого места — в профиле «Кухня маяка» ниже.');
    // Завязка + нить + хроника (только хвост из 3 битов) + структурные изменения.
    expect(userPrompt).toContain('Завязка сцены: Совет решает судьбу маяка.');
    expect(userPrompt).toContain('Сейчас в сцене: Спор о ключах от маяка.');
    expect(userPrompt).toContain('- Макс обвинил Анну.');
    expect(userPrompt).not.toContain('Старый бит, не должен попасть.');
    expect(userPrompt).toContain('Недавно в сцене изменилось: Тимофей покидает сцену.');
    // Своя поза — во втором лице; чужая — в строке соседа; позы НЕ-present не доходят.
    expect(userPrompt).toContain('Ты сейчас: сидит у стола.');
    expect(userPrompt).toContain('- Макс — стоит у окна; заметно: ранен (тяжёлое)');
    expect(userPrompt).not.toContain('у двери');
    // Наблюдаемая физика соседа видна, немаркированная интероцепция — нет (фантом-файрвол).
    expect(userPrompt).not.toContain('затаённая ярость');
  });

  it('scene awareness: renders outfit slots and an explicit absent block', async () => {
    let captured: { systemPrompt: string; userPrompt: string } | null = null;
    const adapter = adapterReturning(JSON.stringify({ line: 'Ага.' }));

    await runStoryNpcAgent({
      ...baseInput(adapter),
      sceneView: {
        shared: {
          ...SHARED,
          positions: [
            { entityId: 'anna', pose: 'сидит', anchor: 'за столом', outfit: 'фартук поверх платья' },
            { entityId: 'max', pose: 'стоит', outfit: 'промокший плащ' },
          ],
        },
        self: SELF,
      },
      absentEntityIds: ['tim'],
      entityLabels: new Map([
        ['anna', 'Анна'],
        ['max', 'Макс'],
        ['tim', 'Тимофей'],
      ]),
      captureTrace: (trace) => {
        captured = trace;
      },
    });

    const userPrompt = (captured as { userPrompt: string } | null)?.userPrompt ?? '';

    // Своё положение: композит стойка+якорь, одежда отдельной строкой во 2-м лице.
    expect(userPrompt).toContain('Ты сейчас: сидит, за столом.');
    expect(userPrompt).toContain('На тебе: фартук поверх платья.');
    // Сосед: композит + одежда в одной строке.
    expect(userPrompt).toContain('- Макс — стоит; одежда: промокший плащ');
    // Явный якорь отсутствия (дыра «НПС говорит с пустотой»).
    expect(userPrompt).toContain(
      'Физически НЕ в сцене: Тимофей — их здесь сейчас нет. Не обращайся к ним и не жди их реакции; говорить или думать О них — можно.',
    );
  });

  it('scene awareness: tells a lone NPC that nobody is around', async () => {
    let captured: { systemPrompt: string; userPrompt: string } | null = null;
    const adapter = adapterReturning(JSON.stringify({ line: 'Хм.' }));

    await runStoryNpcAgent({
      ...baseInput(adapter),
      sceneView: { shared: { ...SHARED, present: ['anna'] }, self: SELF },
      captureTrace: (trace) => {
        captured = trace;
      },
    });

    const userPrompt = (captured as { userPrompt: string } | null)?.userPrompt ?? '';

    expect(userPrompt).toContain('Рядом никого нет — ты в этой сцене сейчас один.');
    expect(userPrompt).not.toContain('Рядом с тобой:');
  });

  it('frames co-present NPC outputs as addressed-now with an instruction to reply directly (№5 symptom 1)', async () => {
    let captured: { systemPrompt: string; userPrompt: string } | null = null;
    const adapter = adapterReturning(JSON.stringify({ line: 'И тебе привет.' }));

    await runStoryNpcAgent({
      ...baseInput(adapter),
      entityLabels: new Map([
        ['anna', 'Анна'],
        ['max', 'Макс'],
      ]),
      ancestorPublicOutputs: [
        { entityId: 'max', action: 'машет рукой', line: 'Привет, Анна!', visibleEmotion: 'радость' },
      ],
      captureTrace: (trace) => {
        captured = trace;
      },
    });

    const userPrompt = (captured as { userPrompt: string } | null)?.userPrompt ?? '';

    // Live, addressed framing — not the old flat "Только что при тебе" background decoration.
    expect(userPrompt).toContain('Прямо сейчас, в этот же момент, при тебе происходит');
    expect(userPrompt).not.toContain('Только что при тебе');
    // Explicit instruction to answer the co-present speaker directly.
    expect(userPrompt).toContain('отзовись напрямую');
    // Attributed bullet with action before the line.
    expect(userPrompt).toContain('- Макс: машет рукой «Привет, Анна!» (радость)');
  });

  it('feeds the persona its own prior perception log back into the prompt', async () => {
    let captured: { systemPrompt: string; userPrompt: string; rawResponse: string } | null = null;
    const adapter = adapterReturning(JSON.stringify({ line: 'Привет.' }));

    await runStoryNpcAgent({
      ...baseInput(adapter),
      sceneView: {
        shared: SHARED,
        self: {
          ...SELF,
          perceptionLog: [
            { turnIndex: 0, text: 'Макс прячет руки в карманы.' },
            { turnIndex: 1, text: 'Дверь приоткрыта.' },
          ],
        },
      },
      captureTrace: (trace) => {
        captured = trace;
      },
    });

    const prompt = (captured as { userPrompt: string } | null)?.userPrompt ?? '';
    expect(prompt).toContain('Что ты сам подмечал в этой сцене раньше:');
    expect(prompt).toContain('- Макс прячет руки в карманы.');
    expect(prompt).toContain('- Дверь приоткрыта.');
  });

  it('phantom firewall: shows only own conditions, never another character internal state', async () => {
    let captured: { systemPrompt: string; userPrompt: string; rawResponse: string } | null = null;
    const adapter = adapterReturning(JSON.stringify({ line: 'Привет.' }));

    await runStoryNpcAgent({
      ...baseInput(adapter),
      entityLabels: new Map([
        ['anna', 'Анна'],
        ['max', 'Макс'],
      ]),
      sceneView: {
        shared: {
          ...SHARED,
          conditions: {
            anna: [{ tag: 'лёгкая рана на руке', since: 1 }],
            max: [{ tag: 'затаённая ярость к Анне', since: 1 }],
          },
        },
        self: SELF,
      },
      captureTrace: (trace) => {
        captured = trace;
      },
    });

    const prompt = (captured as { userPrompt: string } | null)?.userPrompt ?? '';
    // Своё состояние — видит; заголовок личный, не «Состояния персонажей».
    expect(prompt).toContain('Твоё состояние:');
    expect(prompt).toContain('лёгкая рана на руке');
    expect(prompt).not.toContain('Состояния персонажей:');
    // Чужая интероцепция (внутреннее состояние Макса) до агента Анны не доходит — телепатии нет.
    expect(prompt).not.toContain('затаённая ярость к Анне');
  });

  it('renders live scene goals from self.goals in the situational block', async () => {
    let captured: { systemPrompt: string; userPrompt: string; rawResponse: string } | null = null;
    const adapter = adapterReturning(JSON.stringify({ line: 'Привет.' }));

    await runStoryNpcAgent({
      ...baseInput(adapter),
      sceneView: {
        shared: SHARED,
        self: { ...SELF, goals: ['увести игрока в подсобку', 'не дать Максу заговорить'] },
      },
      captureTrace: (trace) => {
        captured = trace;
      },
    });

    const trace = captured as { systemPrompt: string; userPrompt: string } | null;
    // Live scene goals land in the situational (user) block.
    expect(trace?.userPrompt).toContain('Чего ты сейчас добиваешься в этой сцене:');
    expect(trace?.userPrompt).toContain('- увести игрока в подсобку');
    expect(trace?.userPrompt).toContain('- не дать Максу заговорить');
    // Стоящих persona.goals больше нет: авторские цели доезжают до НПС через profileContextBlock
    // (attributes.goals), а не отдельной system-строкой — этот канал здесь не подаётся.
  });

  it('adds a verbosity hint for non-natural voice, and none for natural', async () => {
    async function capturePrompt(voice: StoryNpcAgentPersona['voice']): Promise<string> {
      let captured: { systemPrompt: string; userPrompt: string; rawResponse: string } | null = null;
      const adapter = adapterReturning(JSON.stringify({ line: 'Привет.' }));

      await runStoryNpcAgent({
        ...baseInput(adapter),
        persona: { ...PERSONA, voice },
        captureTrace: (trace) => {
          captured = trace;
        },
      });

      const trace = captured as { systemPrompt: string } | null;

      return trace?.systemPrompt ?? '';
    }

    expect(await capturePrompt('verbose')).toContain('Речь: говори развёрнуто');
    expect(await capturePrompt('terse')).toContain('Речь: говори коротко');
    expect(await capturePrompt('natural')).not.toContain('Речь:');
  });

  it('retries once then succeeds on valid JSON', async () => {
    const adapter = adapterReturning('not json', JSON.stringify({ line: 'Привет.' }));

    const outcome = await runStoryNpcAgent(baseInput(adapter));

    expect(outcome.status).toBe('ok');
    expect(outcome.public.line).toBe('Привет.');
    expect(adapter.completeChat).toHaveBeenCalledTimes(2);
  });

  it('Скрытое присутствие: adds a «Ты СКРЫТ (anchor)» block with the null-action/null-line contract when selfConcealed has an anchor', async () => {
    let captured: { userPrompt: string } | null = null;
    const adapter = adapterReturning(JSON.stringify({ action: null, line: null }));

    await runStoryNpcAgent({
      ...baseInput(adapter),
      selfConcealed: { anchor: 'за бочками' },
      captureTrace: (trace) => {
        captured = trace;
      },
    });

    const userPrompt = (captured as { userPrompt: string } | null)?.userPrompt ?? '';

    expect(userPrompt).toContain('Ты СКРЫТ (за бочками): остальные не знают, что ты здесь.');
    // Контракт раскрытия: остаться скрытым = вернуть null и action, и line.
    expect(userPrompt).toContain('action: null');
    expect(userPrompt).toContain('line: null');
    expect(userPrompt).toContain('noticed');
    expect(userPrompt).toContain('psycheSignals');
  });

  it('Скрытое присутствие: renders «Ты СКРЫТ» without the anchor parenthetical when anchor is null', async () => {
    let captured: { userPrompt: string } | null = null;
    const adapter = adapterReturning(JSON.stringify({ action: null, line: null }));

    await runStoryNpcAgent({
      ...baseInput(adapter),
      selfConcealed: { anchor: null },
      captureTrace: (trace) => {
        captured = trace;
      },
    });

    const userPrompt = (captured as { userPrompt: string } | null)?.userPrompt ?? '';

    expect(userPrompt).toContain('Ты СКРЫТ: остальные не знают, что ты здесь.');
    expect(userPrompt).not.toContain('Ты СКРЫТ (');
  });

  it('Скрытое присутствие: omits the «Ты СКРЫТ» block entirely when selfConcealed is not provided, prompt otherwise unchanged', async () => {
    let capturedWith: { userPrompt: string } | null = null;
    let capturedWithout: { userPrompt: string } | null = null;
    const adapterWith = adapterReturning(JSON.stringify({ line: 'Привет.' }));
    const adapterWithout = adapterReturning(JSON.stringify({ line: 'Привет.' }));

    await runStoryNpcAgent({
      ...baseInput(adapterWith),
      selfConcealed: undefined,
      captureTrace: (trace) => {
        capturedWith = trace;
      },
    });
    await runStoryNpcAgent({
      ...baseInput(adapterWithout),
      captureTrace: (trace) => {
        capturedWithout = trace;
      },
    });

    const withField = (capturedWith as { userPrompt: string } | null)?.userPrompt ?? '';
    const withoutField = (capturedWithout as { userPrompt: string } | null)?.userPrompt ?? '';

    expect(withField).not.toContain('Ты СКРЫТ');
    expect(withoutField).not.toContain('Ты СКРЫТ');
    // undefined-поле и полностью опущенное поле дают байт-в-байт одинаковый промпт.
    expect(withField).toBe(withoutField);
  });
});
