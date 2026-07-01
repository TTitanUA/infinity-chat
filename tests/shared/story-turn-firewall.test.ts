import { describe, expect, it } from 'vitest';
import type {
  StorySceneMemory,
  StorySceneSharedMemory,
  StoryScenePrivateMemory,
} from '@shared/story-scene-memory';
import type { StorySubjectiveState } from '@shared/story-subjective';
import {
  selectNonSensitivePrivateMemory,
  selectStoryDedicatedNpcSceneView,
  selectStoryPlannerSceneView,
  selectStorySharedNpcSceneView,
  selectStoryWriterSceneView,
  toStoryNpcPublicOutput,
  toStoryPublicPlayerStimulus,
} from '@shared/story-turn-firewall';

const PRIVATE_SENTINEL = 'ПРИВАТ-СЕКРЕТ';

describe('player public stimulus (firewall)', () => {
  it('drops the private (Я:) self-report and keeps visible action + OOC', () => {
    const stimulus = toStoryPublicPlayerStimulus({
      rawInput: 'я улыбаюсь (Я: на самом деле боюсь) (OOC: ускорь сцену)',
      playerAction: 'я улыбаюсь',
      playerSelfReport: 'на самом деле боюсь',
      oocDirective: 'ускорь сцену',
      privateAsides: [],
    });

    expect(stimulus).toEqual({ visibleAction: 'я улыбаюсь', oocDirective: 'ускорь сцену' });
    expect(JSON.stringify(stimulus)).not.toContain('боюсь');
  });
});

describe('npc public output projection (firewall)', () => {
  it('emits strictly entityId/action/line/visibleEmotion and normalizes blanks to null', () => {
    const output = toStoryNpcPublicOutput({
      entityId: 'anna',
      action: '   ',
      line: 'Я тебя помню.',
      visibleEmotion: null,
    });

    expect(output).toEqual({
      entityId: 'anna',
      action: null,
      line: 'Я тебя помню.',
      visibleEmotion: null,
    });
    expect(Object.keys(output).sort()).toEqual(['action', 'entityId', 'line', 'visibleEmotion']);
  });
});

describe('non-sensitive private projection (shared npc call)', () => {
  it('keeps perception + relationships, strips deep psyche and goals', () => {
    const stripped = selectNonSensitivePrivateMemory(privateMemory('anna'));

    expect(stripped.perceptionLog.length).toBeGreaterThan(0);
    expect(stripped.relationshipDeltas.length).toBeGreaterThan(0);
    expect(stripped.psyche).toEqual([]);
    expect(stripped.goals).toEqual([]);
    expect(JSON.stringify(stripped)).not.toContain(PRIVATE_SENTINEL);
  });
});

describe('scene-memory slices keep the firewall', () => {
  const memory = sceneMemory();

  it('writer view exposes only the shared layer and never private content', () => {
    const view = selectStoryWriterSceneView(memory.shared);

    expect(view).toEqual({ shared: memory.shared });
    expect(JSON.stringify(view)).not.toContain(PRIVATE_SENTINEL);
  });

  it('planner view exposes only open questions + recent beats, no private', () => {
    const view = selectStoryPlannerSceneView(memory.shared);

    expect(view.openQuestions.every((question) => question.status === 'open')).toBe(true);
    expect(view.present).toEqual(['anna', 'max']);
    expect(JSON.stringify(view)).not.toContain(PRIVATE_SENTINEL);
  });

  it('dedicated npc view carries the full private layer (isolated)', () => {
    const view = selectStoryDedicatedNpcSceneView(memory, 'anna');

    expect(view).not.toBeNull();
    expect(view?.self.psyche.length).toBeGreaterThan(0);
    // Live scene goals are private to the holder and reach only the dedicated (isolated) view.
    expect(view?.self.goals.length).toBeGreaterThan(0);
    expect(JSON.stringify(view)).toContain(PRIVATE_SENTINEL);
  });

  it('shared npc view strips the deep private of the NPC itself', () => {
    const view = selectStorySharedNpcSceneView(memory, 'anna');

    expect(view).not.toBeNull();
    expect(view?.self.psyche).toEqual([]);
    expect(JSON.stringify(view)).not.toContain(PRIVATE_SENTINEL);
  });

  it('returns null for an entity without a private layer', () => {
    expect(selectStoryDedicatedNpcSceneView(memory, 'ghost')).toBeNull();
    expect(selectStorySharedNpcSceneView(memory, 'ghost')).toBeNull();
  });
});

function sceneMemory(): StorySceneMemory {
  return {
    shared: sharedMemory(),
    private: { anna: privateMemory('anna') },
  };
}

function sharedMemory(): StorySceneSharedMemory {
  return {
    location: 'Кухня',
    timeBlock: 'утро',
    present: ['anna', 'max'],
    currentThread: 'кто оставил записку',
    tone: 'тёплый',
    tempo: 'размеренный',
    objectStates: [{ id: 'door', label: 'дверь', state: 'закрыта' }],
    positions: [{ entityId: 'anna', pose: 'у плиты' }],
    openQuestions: [
      { id: 'note', text: 'кто оставил записку?', status: 'open' },
      { id: 'past', text: 'почему расстались?', status: 'resolved' },
    ],
    beats: [{ id: 'b1', text: 'Анна вошла на кухню', turnIndex: 0 }],
  };
}

function privateMemory(entityId: string): StoryScenePrivateMemory {
  return {
    entityId,
    perceptionLog: [{ turnIndex: 0, text: 'Макс выглядит уставшим' }],
    psyche: [subjectiveState(entityId)],
    goals: [`${PRIVATE_SENTINEL}: вернуть доверие Макса`],
    relationshipDeltas: ['теплее к Максу на 1'],
  };
}

function subjectiveState(holderEntityId: string): StorySubjectiveState {
  return {
    id: `${holderEntityId}-thought`,
    projectId: 'project-1',
    sessionId: 'session-1',
    holderEntityId,
    targetEntityId: 'max',
    kind: 'currentThought',
    stateKey: 'default',
    value: {
      summary: `${PRIVATE_SENTINEL}: я всё ещё его люблю`,
      evidence: [],
      confidence: 0.7,
      polarity: 0.5,
      band: null,
      details: {},
    },
    sourceMessageId: null,
    source: 'extractor',
    createdAt: '2026-06-17T08:00:00.000Z',
    updatedAt: '2026-06-17T08:00:00.000Z',
  };
}
