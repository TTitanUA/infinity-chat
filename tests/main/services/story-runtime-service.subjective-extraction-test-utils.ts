import { expect, vi } from 'vitest';
import type { ProviderAdapter } from '@main/providers/types';
import { currentDefaultParticipantId } from './story-runtime-service.test-harness';

type SubjectiveExtractionCreatedIds = {
  maxId: string;
  observerId: string;
};

export function createSubjectiveExtractionProviderHarness(): {
  callOrder: string[];
  completeChat: ReturnType<typeof vi.fn>;
  createdIds: SubjectiveExtractionCreatedIds;
  fakeAdapter: ProviderAdapter;
  streamChat: ReturnType<typeof vi.fn>;
} {
  const callOrder: string[] = [];
  const createdIds: SubjectiveExtractionCreatedIds = {
    maxId: '',
    observerId: '',
  };
  const completeChat = vi.fn(async (input) => {
    const text = JSON.stringify(input.messages);

    if (text.includes('запрос планировщика интерактивной сцены')) {
      callOrder.push('planner');
      return {
        content: JSON.stringify({
          beat: 'Max tests whether the hero is calm.',
          focusActors: ['CH_MAX_1'],
          constraints: ['Keep OOC out of visible dialogue.'],
          tone: 'quiet tension',
          orderHints: ['hero then max'],
        }),
        finishReason: 'stop',
      };
    }

    if (text.includes('запрос намерения агента персонажа')) {
      callOrder.push('agent');
      return {
        content: JSON.stringify({
          intent: 'hide his nerves',
          line: 'You are late.',
          feeling: 'nervous but controlled',
          noticed: 'the hero smiles too calmly',
          imageIntent: {
            audience: 'Nora',
            targetEntityId: createdIds.observerId,
            about: 'self',
            aboutEntityId: null,
            desiredShift: 'appear indifferent to Nora',
            method: 'short answer',
          },
          psycheSignals: [
            {
              targetEntityId: currentDefaultParticipantId,
              kind: 'sentiment',
              stateKey: 'toward-hero',
              summary: 'Max is less hostile toward the hero but hides it.',
              evidence: ['The hero smiled calmly instead of escalating.'],
              confidence: 0.82,
              polarity: 0.4,
              band: 1,
              rationale: 'Self-report from Max.',
            },
            {
              targetEntityId: currentDefaultParticipantId,
              kind: 'currentThought',
              stateKey: 'mask-loop',
              summary: 'Max thinks the hero may notice his nerves.',
              evidence: ['The hero smiles too calmly.'],
              confidence: 0.69,
              polarity: -0.1,
              band: null,
              rationale: 'Max self-reports a private current thought.',
            },
          ],
        }),
        finishReason: 'stop',
      };
    }

    if (text.includes('запрос компоновщика интерактивной сцены')) {
      callOrder.push('composer');
      return {
        content: JSON.stringify({
          eventSummary: 'The hero smiles, and Max hides his nerves behind a short answer.',
          orderedEvents: ['hero smiles', 'max answers shortly'],
          characterBeats: [
            {
              actor: 'Max',
              outcome: 'hides his nerves',
              line: 'You are late.',
              visibleEmotion: 'controlled calm',
            },
          ],
          writerInstructions: ['Render only observable behavior.'],
          unresolvedConflicts: [],
        }),
        finishReason: 'stop',
      };
    }

    if (text.includes('story player self-report proposal extraction request')) {
      callOrder.push('player-self-report');
      expect(text).toContain(currentDefaultParticipantId);
      expect(text).toContain('I do not show Max that I trust him more.');

      return {
        content: JSON.stringify({
          proposals: [
            {
              holderEntityId: currentDefaultParticipantId,
              targetEntityId: createdIds.maxId,
              kind: 'sentiment',
              stateKey: 'toward-max',
              proposedValue: {
                summary: 'The hero trusts Max more but keeps it hidden.',
                evidence: ['The player self-report says trust is growing but not shown.'],
                confidence: 0.78,
                polarity: 0.45,
                band: 1,
                details: {},
              },
              rationale: 'Direct player-character self-report.',
            },
            {
              holderEntityId: currentDefaultParticipantId,
              targetEntityId: createdIds.maxId,
              kind: 'currentThought',
              stateKey: 'private-mask',
              proposedValue: {
                summary: 'The hero thinks she must keep her growing trust hidden.',
                evidence: ['The player self-report says the trust is not shown.'],
                confidence: 0.76,
                polarity: 0.2,
                band: null,
                details: {},
              },
              rationale: 'Direct player-character current thought.',
            },
          ],
        }),
        finishReason: 'stop',
      };
    }

    if (text.includes('subjective state proposals only')) {
      callOrder.push('subjective');
      expect(text).toContain('nervous but controlled');
      expect(text).toContain('imageIntent');
      expect(text).toContain('psycheSignals');
      expect(text).toContain('Self-report from Max.');
      expect(text).toContain('playerSelfReport');
      expect(text).toContain('I do not show Max that I trust him more.');
      expect(text).toContain('Visible writer prose.');
      expect(text).not.toContain('PRIVATE_MAX_SECRET');

      return {
        content: JSON.stringify({
          proposals: [
            {
              holderEntityId: currentDefaultParticipantId,
              targetEntityId: createdIds.maxId,
              kind: 'sentiment',
              stateKey: 'toward-max',
              proposedValue: {
                summary: 'Extractor duplicate of the player self-report should be ignored.',
                evidence: ['The player self-report already covers this exact key.'],
                confidence: 0.7,
                polarity: 0.3,
                band: 1,
                details: { source: 'agentic-extractor-test' },
              },
              rationale: 'Duplicate of manual self-report.',
            },
            {
              holderEntityId: createdIds.maxId,
              targetEntityId: currentDefaultParticipantId,
              kind: 'sentiment',
              stateKey: 'toward-hero',
              proposedValue: {
                summary: 'Max is wary of the hero after her calm smile.',
                evidence: ['Max answers shortly while hiding his nerves.'],
                confidence: 0.82,
                polarity: -0.25,
                band: -1,
                details: { source: 'agentic-extractor-test' },
              },
              rationale: 'The agent feeling, image intent, composer frame, and final prose agree.',
            },
            {
              holderEntityId: createdIds.maxId,
              targetEntityId: createdIds.observerId,
              kind: 'desiredImage',
              stateKey: 'default',
              proposedValue: {
                summary: 'Extractor duplicate of image intent should be ignored.',
                evidence: ['The image intent already covers this exact key.'],
                confidence: 0.7,
                polarity: 0,
                band: null,
                details: { source: 'agentic-extractor-test' },
              },
              rationale: 'Duplicate of deterministic image intent.',
            },
            {
              holderEntityId: createdIds.observerId,
              targetEntityId: createdIds.maxId,
              kind: 'phantom',
              stateKey: `image:${createdIds.maxId}`,
              proposedValue: {
                summary: 'Extractor duplicate of image poise should be ignored.',
                evidence: ['The visible image attempt already covers this exact key.'],
                confidence: 0.7,
                polarity: 0,
                band: null,
                details: { source: 'agentic-extractor-test' },
              },
              rationale: 'Duplicate of deterministic image poise.',
            },
            {
              holderEntityId: createdIds.observerId,
              targetEntityId: createdIds.maxId,
              kind: 'belief',
              stateKey: 'low-confidence-max',
              proposedValue: {
                summary: 'The observer briefly suspects Max is deflecting from the real issue.',
                evidence: ['Visible writer prose shows Max answering shortly.'],
                confidence: 0.45,
                polarity: -0.1,
                band: null,
                details: { source: 'agentic-extractor-test' },
              },
              rationale: 'Low-confidence extractor-only draft.',
            },
            {
              holderEntityId: createdIds.observerId,
              targetEntityId: createdIds.maxId,
              kind: 'currentThought',
              stateKey: 'observer-focus',
              proposedValue: {
                summary: 'The observer wonders why Max sounds so clipped.',
                evidence: ['Visible writer prose shows Max answering shortly.'],
                confidence: 0.66,
                polarity: 0.1,
                band: null,
                details: {
                  source: 'agentic-extractor-test',
                  currentThoughtLifecycle: 'refocused',
                  lifecycleReason: 'SECRET_LIFECYCLE_REASON',
                },
              },
              rationale: 'The extractor infers a separate current thought from the final prose.',
            },
          ],
        }),
        finishReason: 'stop',
      };
    }

    if (text.includes('scene-state continuity extraction pass')) {
      callOrder.push('mechanics');
      return {
        content:
          '{"version":1,"stats":[],"flags":[],"debug":{"mechanicsUsed":["none"],"rationale":"No mechanics change."}}',
        finishReason: 'stop',
      };
    }

    throw new Error(`Unexpected hidden story completeChat request: ${text}`);
  });
  const streamChat = vi.fn(async function* () {
    callOrder.push('writer');
    yield { type: 'delta', delta: 'Visible writer prose.' };
    yield { type: 'completed', finishReason: 'stop' };
  });
  const fakeAdapter: ProviderAdapter = {
    kind: 'mock',
    listModels: async () => [],
    completeChat,
    streamChat,
  };

  return {
    callOrder,
    completeChat,
    createdIds,
    fakeAdapter,
    streamChat,
  };
}
