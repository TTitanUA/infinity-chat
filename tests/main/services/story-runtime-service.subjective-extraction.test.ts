// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createStoryRepositories } from '@main/story/story-repositories';
import {
  createBackendFixture,
  createMockStoryProject,
  currentDefaultParticipantId,
  readStorySubjectiveProposalsMetadata,
  readySceneSettings,
  setStorySettings,
  subjectiveValue,
} from './story-runtime-service.test-harness';
import { createSubjectiveExtractionProviderHarness } from './story-runtime-service.subjective-extraction-test-utils';

describe('story runtime service subjective extraction', () => {
  it('persists pending subjective proposals after an agentic narrator turn', async () => {
    const { callOrder, completeChat, createdIds, fakeAdapter, streamChat } =
      createSubjectiveExtractionProviderHarness();
    const fixture = await createBackendFixture({ get: () => fakeAdapter });

    try {
      const project = await createMockStoryProject(fixture.backend);
      const storyRepos = createStoryRepositories(fixture.backend.db);
      const max = await storyRepos.entities.create({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Max',
        summary: 'A guarded neighbor.',
      });
      const observer = await storyRepos.entities.create({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Nora',
        summary: 'A quiet neighbor watching from the stairs.',
      });
      createdIds.maxId = max.id;
      createdIds.observerId = observer.id;
      const priorDesiredImageState = await fixture.backend.repositories.storySubjective.upsertState(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          holderEntityId: max.id,
          targetEntityId: observer.id,
          kind: 'desiredImage',
          stateKey: 'default',
          value: subjectiveValue({
            summary: 'Max wants to appear indifferent to Nora.',
            evidence: ['A prior reviewed image intent.'],
            confidence: 0.71,
            polarity: 0,
            band: null,
            details: { source: 'test-prior-desired-image' },
          }),
          source: 'agent',
        },
      );

      await fixture.backend.services.storyCharacterAgents.updateCharacterAgent({
        projectId: project.project.id,
        entityId: max.id,
        config: {
          enabled: true,
          displayName: 'Max',
          publicPersona: 'Guarded and sharp.',
          privateNotes: 'PRIVATE_MAX_SECRET waited for the hero.',
          goals: ['hide that he waited'],
          boundaries: ['do not confess directly'],
        },
      });
      const sceneSetup = readySceneSettings().sceneSetup!;
      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...sceneSetup,
            participants: [currentDefaultParticipantId, max.id, observer.id],
            actors: [
              {
                entityId: currentDefaultParticipantId,
                controller: 'player',
                roleLabel: 'Hero',
                instructions: 'Player controls Hero.',
              },
              {
                entityId: max.id,
                controller: 'ai-personal',
                roleLabel: 'Max',
                instructions: '',
              },
            ],
            npcAgents: [],
          },
        }),
      );

      const result = await fixture.backend.services.storyRuntime.sendTurn(
        {
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          content:
            'I smile at Max. (Я: I do not show Max that I trust him more.) (OOC: Keep it tense.)',
        },
        vi.fn(),
      );
      const pending = await fixture.backend.repositories.storySubjective.listPendingProposals({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });
      const states = await fixture.backend.repositories.storySubjective.listStatesForHolders({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        holderEntityIds: [max.id],
      });

      expect(callOrder).toEqual([
        'planner',
        'agent',
        'composer',
        'writer',
        'player-self-report',
        'subjective',
      ]);
      expect(streamChat).toHaveBeenCalledTimes(1);
      // planner, agent, composer, player-self-report, subjective, scene-continuity.
      expect(completeChat).toHaveBeenCalledTimes(6);
      const manualProposal = pending.find(
        (proposal) => proposal.source === 'manual' && proposal.kind === 'sentiment',
      );
      const manualThoughtProposal = pending.find(
        (proposal) =>
          proposal.source === 'manual' &&
          proposal.kind === 'currentThought' &&
          proposal.holder_entity_id === currentDefaultParticipantId,
      );
      const signalProposal = pending.find(
        (proposal) => proposal.source === 'agent' && proposal.kind === 'sentiment',
      );
      const signalThoughtProposal = pending.find(
        (proposal) =>
          proposal.source === 'agent' &&
          proposal.kind === 'currentThought' &&
          proposal.holder_entity_id === max.id,
      );
      const imageIntentProposal = pending.find(
        (proposal) => proposal.source === 'agent' && proposal.kind === 'desiredImage',
      );
      const imagePoiseProposal = pending.find(
        (proposal) => proposal.source === 'system' && proposal.kind === 'phantom',
      );
      const extractorProposal = pending.find(
        (proposal) => proposal.source === 'extractor' && proposal.kind === 'currentThought',
      );

      expect(pending).toHaveLength(7);
      expect(manualProposal).toMatchObject({
        project_id: project.project.id,
        session_id: project.defaultSession.id,
        holder_entity_id: currentDefaultParticipantId,
        target_entity_id: max.id,
        kind: 'sentiment',
        state_key: 'toward-max',
        source: 'manual',
        status: 'pending',
        turn_run_id: result.runId,
        user_message_id: result.userMessage.id,
        assistant_message_id: result.assistantMessage.id,
        proposed_value_json: expect.objectContaining({
          summary: 'The hero trusts Max more but keeps it hidden.',
          confidence: 0.78,
          details: { source: 'playerSelfReport' },
        }),
        rationale: 'Direct player-character self-report.',
      });
      expect(manualThoughtProposal).toMatchObject({
        project_id: project.project.id,
        session_id: project.defaultSession.id,
        holder_entity_id: currentDefaultParticipantId,
        target_entity_id: null,
        kind: 'currentThought',
        state_key: 'default',
        source: 'manual',
        status: 'pending',
        turn_run_id: result.runId,
        user_message_id: result.userMessage.id,
        assistant_message_id: result.assistantMessage.id,
        proposed_value_json: expect.objectContaining({
          summary: 'The hero thinks she must keep her growing trust hidden.',
          confidence: 0.76,
          details: { source: 'playerSelfReport' },
        }),
        rationale: 'Direct player-character current thought.',
      });
      expect(signalProposal).toMatchObject({
        project_id: project.project.id,
        session_id: project.defaultSession.id,
        holder_entity_id: max.id,
        target_entity_id: currentDefaultParticipantId,
        kind: 'sentiment',
        state_key: 'toward-hero',
        source: 'agent',
        status: 'pending',
        turn_run_id: result.runId,
        user_message_id: result.userMessage.id,
        assistant_message_id: result.assistantMessage.id,
        proposed_value_json: expect.objectContaining({
          summary: 'Max is less hostile toward the hero but hides it.',
          confidence: 0.82,
          details: { source: 'psycheSignal' },
        }),
        rationale: 'Self-report from Max.',
      });
      expect(signalThoughtProposal).toMatchObject({
        project_id: project.project.id,
        session_id: project.defaultSession.id,
        holder_entity_id: max.id,
        target_entity_id: null,
        kind: 'currentThought',
        state_key: 'default',
        source: 'agent',
        status: 'pending',
        turn_run_id: result.runId,
        user_message_id: result.userMessage.id,
        assistant_message_id: result.assistantMessage.id,
        proposed_value_json: expect.objectContaining({
          summary: 'Max thinks the hero may notice his nerves.',
          confidence: 0.69,
          details: { source: 'psycheSignal' },
        }),
        rationale: 'Max self-reports a private current thought.',
      });
      expect(imageIntentProposal).toMatchObject({
        project_id: project.project.id,
        session_id: project.defaultSession.id,
        holder_entity_id: max.id,
        target_entity_id: observer.id,
        kind: 'desiredImage',
        state_key: 'default',
        source: 'agent',
        status: 'pending',
        turn_run_id: result.runId,
        user_message_id: result.userMessage.id,
        assistant_message_id: result.assistantMessage.id,
        proposed_value_json: expect.objectContaining({
          summary: 'appear indifferent to Nora',
          evidence: ['short answer'],
          confidence: 0.65,
          polarity: 0,
          band: null,
          details: {
            source: 'imageIntent',
            audience: 'Nora',
            about: 'self',
            method: 'short answer',
            aboutEntityId: null,
          },
        }),
        rationale: 'Намерение образа NPC направлено на присутствующую в сцене сущность.',
      });
      expect(imagePoiseProposal).toMatchObject({
        project_id: project.project.id,
        session_id: project.defaultSession.id,
        holder_entity_id: observer.id,
        target_entity_id: max.id,
        kind: 'phantom',
        state_key: `image:${max.id}`,
        source: 'system',
        status: 'pending',
        turn_run_id: result.runId,
        user_message_id: result.userMessage.id,
        assistant_message_id: result.assistantMessage.id,
        proposed_value_json: expect.objectContaining({
          summary: 'Nora (CH_NORA_1) может воспринимать Max (CH_MAX_1) как appear indifferent to Nora',
          evidence: ['short answer'],
          confidence: 0.64,
          polarity: 0,
          band: null,
          details: {
            source: 'imagePoise',
            attemptHolderEntityId: max.id,
            evidenceSignals: {
              method: true,
              publicSurfaceCount: 3,
              priorDesiredImageMatch: true,
              existingAudiencePhantom: 'none',
            },
          },
        }),
        rationale: 'Видимая работа с образом может изменить фантом аудитории.',
      });
      expect(extractorProposal).toMatchObject({
        project_id: project.project.id,
        session_id: project.defaultSession.id,
        holder_entity_id: observer.id,
        target_entity_id: null,
        kind: 'currentThought',
        state_key: 'default',
        source: 'extractor',
        status: 'pending',
        turn_run_id: result.runId,
        user_message_id: result.userMessage.id,
        assistant_message_id: result.assistantMessage.id,
        proposed_value_json: expect.objectContaining({
          summary: 'The observer wonders why Max sounds so clipped.',
          confidence: 0.66,
          details: {
            source: 'agentic-extractor-test',
            currentThoughtLifecycle: 'refocused',
            lifecycleReason: 'SECRET_LIFECYCLE_REASON',
          },
        }),
        rationale: 'The extractor infers a separate current thought from the final prose.',
      });
      expect(
        pending.some(
          (proposal) => proposal.source === 'extractor' && proposal.state_key === 'toward-hero',
        ),
      ).toBe(false);
      expect(
        pending.some(
          (proposal) => proposal.source === 'extractor' && proposal.state_key === 'toward-max',
        ),
      ).toBe(false);
      expect(
        pending.some(
          (proposal) =>
            proposal.source === 'extractor' &&
            proposal.kind === 'belief' &&
            proposal.state_key === 'low-confidence-max',
        ),
      ).toBe(false);
      expect(
        pending.some(
          (proposal) =>
            proposal.source === 'extractor' &&
            proposal.kind === 'desiredImage' &&
            proposal.state_key === 'default',
        ),
      ).toBe(false);
      expect(
        pending.some(
          (proposal) =>
            proposal.source === 'extractor' &&
            proposal.kind === 'phantom' &&
            proposal.state_key === `image:${max.id}`,
        ),
      ).toBe(false);
      expect(states).toEqual([priorDesiredImageState]);
      expect(readStorySubjectiveProposalsMetadata(result.assistantMessage)).toMatchObject({
        status: 'ok',
        quality: {
          input: 8,
          kept: 7,
          suppressed: { confidence: 1, weak: 0, cap: 0 },
          bySource: { manual: 2, agent: 3, extractor: 2, system: 1 },
          byKind: { sentiment: 2, currentThought: 3, desiredImage: 1, phantom: 1, belief: 1 },
        },
        items: [
          {
            id: manualProposal?.id,
            holderEntityId: currentDefaultParticipantId,
            targetEntityId: max.id,
            kind: 'sentiment',
            stateKey: 'toward-max',
            summary: 'The hero trusts Max more but keeps it hidden.',
            confidence: 0.78,
            source: 'manual',
            rationale: 'Direct player-character self-report.',
            status: 'pending',
          },
          {
            id: manualThoughtProposal?.id,
            holderEntityId: currentDefaultParticipantId,
            targetEntityId: null,
            kind: 'currentThought',
            stateKey: 'default',
            summary: 'The hero thinks she must keep her growing trust hidden.',
            confidence: 0.76,
            source: 'manual',
            rationale: 'Direct player-character current thought.',
            status: 'pending',
          },
          {
            id: signalProposal?.id,
            holderEntityId: max.id,
            targetEntityId: currentDefaultParticipantId,
            kind: 'sentiment',
            stateKey: 'toward-hero',
            summary: 'Max is less hostile toward the hero but hides it.',
            confidence: 0.82,
            source: 'agent',
            rationale: 'Self-report from Max.',
            status: 'pending',
          },
          {
            id: signalThoughtProposal?.id,
            holderEntityId: max.id,
            targetEntityId: null,
            kind: 'currentThought',
            stateKey: 'default',
            summary: 'Max thinks the hero may notice his nerves.',
            confidence: 0.69,
            source: 'agent',
            rationale: 'Max self-reports a private current thought.',
            status: 'pending',
          },
          {
            id: imageIntentProposal?.id,
            holderEntityId: max.id,
            targetEntityId: observer.id,
            kind: 'desiredImage',
            stateKey: 'default',
            summary: 'appear indifferent to Nora',
            confidence: 0.65,
            source: 'agent',
            rationale: 'Намерение образа NPC направлено на присутствующую в сцене сущность.',
            status: 'pending',
          },
          {
            id: imagePoiseProposal?.id,
            holderEntityId: observer.id,
            targetEntityId: max.id,
            kind: 'phantom',
            stateKey: `image:${max.id}`,
            summary: 'Nora (CH_NORA_1) может воспринимать Max (CH_MAX_1) как appear indifferent to Nora',
            confidence: 0.64,
            source: 'system',
            rationale: 'Видимая работа с образом может изменить фантом аудитории.',
            status: 'pending',
          },
          {
            id: extractorProposal?.id,
            holderEntityId: observer.id,
            targetEntityId: null,
            kind: 'currentThought',
            stateKey: 'default',
            summary: 'The observer wonders why Max sounds so clipped.',
            confidence: 0.66,
            source: 'extractor',
            currentThoughtLifecycle: 'refocused',
            rationale: 'The extractor infers a separate current thought from the final prose.',
            status: 'pending',
          },
        ],
      });
      expect(JSON.stringify(result.assistantMessage.metadata)).not.toContain(
        'SECRET_LIFECYCLE_REASON',
      );
      expect(JSON.stringify(result.assistantMessage.metadata)).not.toContain('lifecycleReason');
    } finally {
      await fixture.cleanup();
    }
  });
});
