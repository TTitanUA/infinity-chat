// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  applyStorySubjectiveProposal,
  listPendingStorySubjectiveProposals,
} from '@main/story/story-runtime-subjective-proposals';
import {
  createBackendFixture,
  createMockStoryProject,
  currentDefaultParticipantId,
  readySceneSettings,
  setStorySettings,
  subjectiveValue,
} from '../services/story-runtime-service.test-harness';

describe('story runtime subjective proposal use cases', () => {
  it('applies pending proposals and lists remaining proposals with safe apply hints', async () => {
    const fixture = await createBackendFixture();

    try {
      const project = await createMockStoryProject(fixture.backend);
      const playerId = currentDefaultParticipantId;
      const max = await fixture.backend.repositories.storyCodex.createEntity({
        projectId: project.project.id,
        kindId: 'character',
        label: 'Max',
        summary: 'A guarded neighbor.',
      });

      await setStorySettings(
        fixture.backend,
        project.defaultSession.id,
        readySceneSettings({
          sceneSetup: {
            ...readySceneSettings().sceneSetup!,
            participants: [playerId, max.id],
          },
        }),
      );

      const assistantMessage = await fixture.backend.repositories.messages.appendMessage({
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        role: 'assistant',
        content: 'Max quietly revises his image of the player.',
      });
      const { proposals } =
        await fixture.backend.repositories.storySubjective.createProposalsForAssistantMessage({
          projectId: project.project.id,
          sessionId: project.defaultSession.id,
          assistantMessageId: assistantMessage.id,
          proposals: [
            {
              holderEntityId: max.id,
              targetEntityId: playerId,
              kind: 'belief',
              stateKey: 'hero-keeps-promises',
              proposedValue: subjectiveValue({
                summary: 'Max believes the hero keeps promises.',
                confidence: 0.84,
                details: { cue: 'returned key' },
              }),
              source: 'extractor',
              rationale: 'The narrated action confirms the promise.',
            },
            {
              holderEntityId: max.id,
              targetEntityId: playerId,
              kind: 'sentiment',
              stateKey: 'toward-hero',
              proposedValue: subjectiveValue({
                summary: 'Max feels warmer toward the hero.',
                confidence: 0.67,
              }),
              source: 'agent',
              rationale: 'A warmer subjective read.',
            },
            {
              holderEntityId: max.id,
              targetEntityId: playerId,
              kind: 'belief',
              stateKey: 'hero-keeps-promises',
              proposedValue: subjectiveValue({
                summary: 'Max thinks the old promise still matters.',
                confidence: 0.64,
                details: { cue: 'new glance' },
              }),
              source: 'agent',
              rationale: 'A later pending read of the same private slot.',
            },
          ],
          buildAssistantMetadata: (createdProposals) => ({
            story: {
              subjectiveProposals: {
                status: 'ok',
                items: createdProposals.map((proposal) => ({
                  id: proposal.id,
                  holderEntityId: proposal.holder_entity_id,
                  targetEntityId: proposal.target_entity_id,
                  kind: proposal.kind,
                  stateKey: proposal.state_key,
                  summary:
                    proposal.kind === 'belief'
                      ? 'Max believes the hero keeps promises.'
                      : 'Max feels warmer toward the hero.',
                  confidence: proposal.confidence,
                  rationale: proposal.rationale,
                  status: proposal.status,
                })),
              },
            },
          }),
        });
      const [beliefProposal, sentimentProposal] = proposals;
      const overwriteProposal = proposals[2]!;

      const applied = await applyStorySubjectiveProposal({
        repositories: fixture.backend.repositories,
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
        proposalId: beliefProposal.id,
      });
      const pending = await listPendingStorySubjectiveProposals({
        repositories: fixture.backend.repositories,
        projectId: project.project.id,
        sessionId: project.defaultSession.id,
      });

      expect(applied.assistantMessage?.id).toBe(assistantMessage.id);
      expect(applied.proposal).toMatchObject({
        id: beliefProposal.id,
        holderEntityId: max.id,
        targetEntityId: playerId,
        kind: 'belief',
        stateKey: 'hero-keeps-promises',
        source: 'extractor',
        rationale: 'The narrated action confirms the promise.',
        status: 'applied',
        resolvedAt: expect.any(String),
        proposedValue: expect.objectContaining({
          summary: 'Max believes the hero keeps promises.',
          confidence: 0.84,
          details: { cue: 'returned key' },
        }),
      });
      expect(applied.state).toMatchObject({
        holderEntityId: max.id,
        targetEntityId: playerId,
        kind: 'belief',
        stateKey: 'hero-keeps-promises',
        sourceMessageId: assistantMessage.id,
        source: 'extractor',
        value: expect.objectContaining({
          summary: 'Max believes the hero keeps promises.',
          confidence: 0.84,
          details: { cue: 'returned key' },
        }),
      });
      expect(applied.assistantMessage?.metadata_json).toMatchObject({
        story: {
          subjectiveProposals: {
            status: 'ok',
            items: expect.arrayContaining([
              expect.objectContaining({ id: beliefProposal.id, status: 'applied' }),
              expect.objectContaining({ id: sentimentProposal.id, status: 'pending' }),
            ]),
          },
        },
      });
      expect(pending).toHaveLength(2);
      expect(pending).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: overwriteProposal.id,
            holderEntityId: max.id,
            targetEntityId: playerId,
            kind: 'belief',
            stateKey: 'hero-keeps-promises',
            status: 'pending',
            applyHint: { effect: 'overwrite' },
            proposedValue: expect.objectContaining({
              summary: 'Max thinks the old promise still matters.',
              confidence: 0.64,
              details: { cue: 'new glance' },
            }),
          }),
          expect.objectContaining({
            id: sentimentProposal.id,
            holderEntityId: max.id,
            targetEntityId: playerId,
            kind: 'sentiment',
            stateKey: 'toward-hero',
            status: 'pending',
            applyHint: { effect: 'create' },
            proposedValue: expect.objectContaining({
              summary: 'Max feels warmer toward the hero.',
              confidence: 0.67,
            }),
          }),
        ]),
      );
      expect(JSON.stringify(pending)).not.toContain('Max believes the hero keeps promises');
      expect(JSON.stringify(pending)).not.toContain('returned key');
    } finally {
      await fixture.cleanup();
    }
  });
});
