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
  publicPersona: 'Сдержанная, наблюдательная.',
  privateNotes: 'Анна тайно отравила деда прошлой зимой.',
  goals: ['не выдать тайну'],
  boundaries: [],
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

  it('redacts private-notes fragments that leak into public fields', async () => {
    const adapter = adapterReturning(
      JSON.stringify({ action: null, line: 'Я не отравила деда!', visibleEmotion: null }),
    );

    const outcome = await runStoryNpcAgent(baseInput(adapter));

    expect(outcome.public.line).not.toContain('отравила');
    expect(outcome.public.line).toContain('[redacted]');
  });

  it('degrades to background after three unparseable attempts without throwing', async () => {
    const adapter = adapterReturning('nope', 'still nope', 'nada', 'never');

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

  it('retries once then succeeds', async () => {
    const adapter = adapterReturning('not json', JSON.stringify({ line: 'Привет.' }));

    const outcome = await runStoryNpcAgent(baseInput(adapter));

    expect(outcome.status).toBe('ok');
    expect(outcome.public.line).toBe('Привет.');
    expect(adapter.completeChat).toHaveBeenCalledTimes(2);
  });
});
