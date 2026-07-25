// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { createPostgresKysely } from '@main/db/postgres';
import { postgresMigrations } from '@main/db/postgres-migrations';
import { runPostgresMigrations } from '@main/db/postgres-migration-runner';
import { createRepositories } from '@main/db/repositories';
import type { StorySubjectiveValue } from '@shared/story-subjective';
import {
  STORY_CURRENT_THOUGHT_STATE_KEY,
  STORY_DRIVE_STATE_KEY,
} from '@shared/story-subjective-identity';
import { createPostgresTestDb } from './postgres-test-db';

describe('story subjective repository', () => {
  it('upserts state by identity and lists only requested holders in a session', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session, anna, ben, player, assistantMessage } =
        await createStoryFixture(repos);
      const otherSession = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Other Scene',
      });

      const inserted = await repos.storySubjective.upsertState({
        projectId: project.id,
        sessionId: session.id,
        holderEntityId: anna.id,
        targetEntityId: player.id,
        kind: 'sentiment',
        stateKey: 'toward-player',
        value: subjectiveValue({
          summary: 'Anna is cautiously warm toward the player.',
          band: 1,
        }),
        sourceMessageId: assistantMessage.id,
      });
      const updated = await repos.storySubjective.upsertState({
        projectId: project.id,
        sessionId: session.id,
        holderEntityId: anna.id,
        targetEntityId: player.id,
        kind: 'sentiment',
        stateKey: 'toward-player',
        value: subjectiveValue({
          summary: 'Anna trusts the player more after the exchange.',
          confidence: 0.75,
          band: 2,
        }),
        sourceMessageId: assistantMessage.id,
      });
      await repos.storySubjective.upsertState({
        projectId: project.id,
        sessionId: session.id,
        holderEntityId: ben.id,
        targetEntityId: player.id,
        kind: 'sentiment',
        stateKey: 'toward-player',
        value: subjectiveValue({ summary: 'Ben remains unsure.' }),
      });
      // Volatile psyche stays scoped to its own session, so a currentThought written in
      // another session must not surface in this session's list.
      await repos.storySubjective.upsertState({
        projectId: project.id,
        sessionId: otherSession.id,
        holderEntityId: anna.id,
        targetEntityId: null,
        kind: 'currentThought',
        stateKey: 'surface',
        value: subjectiveValue({ summary: 'Anna feels differently elsewhere.' }),
      });

      const listed = await repos.storySubjective.listStatesForHolders({
        projectId: project.id,
        sessionId: session.id,
        holderEntityIds: [anna.id],
      });

      expect(updated.id).toBe(inserted.id);
      expect(updated.value_json).toMatchObject({
        summary: 'Anna trusts the player more after the exchange.',
        confidence: 0.75,
        band: 2,
      });
      expect(listed).toEqual([
        expect.objectContaining({
          id: inserted.id,
          project_id: project.id,
          session_id: session.id,
          scope: 'project',
          holder_entity_id: anna.id,
          target_entity_id: player.id,
          kind: 'sentiment',
          state_key: 'toward-player',
        }),
      ]);
    } finally {
      await cleanup();
    }
  });

  it('deletes a specific durable belief by identity (GM hide), leaving siblings intact', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session, anna, player } = await createStoryFixture(repos);

      await repos.storySubjective.upsertState({
        projectId: project.id,
        sessionId: session.id,
        holderEntityId: anna.id,
        targetEntityId: player.id,
        kind: 'belief',
        stateKey: 'reveal:age',
        value: subjectiveValue({ summary: 'Игроку 30 лет' }),
      });
      await repos.storySubjective.upsertState({
        projectId: project.id,
        sessionId: session.id,
        holderEntityId: anna.id,
        targetEntityId: player.id,
        kind: 'belief',
        stateKey: 'reveal:role',
        value: subjectiveValue({ summary: 'Игрок — шпион' }),
      });

      await repos.storySubjective.deleteState({
        projectId: project.id,
        holderEntityId: anna.id,
        targetEntityId: player.id,
        kind: 'belief',
        stateKey: 'reveal:age',
      });

      const beliefKeys = (
        await repos.storySubjective.listStatesForHolders({
          projectId: project.id,
          sessionId: session.id,
          holderEntityIds: [anna.id],
        })
      )
        .filter((row) => row.kind === 'belief')
        .map((row) => row.state_key);

      expect(beliefKeys).toContain('reveal:role');
      expect(beliefKeys).not.toContain('reveal:age');
    } finally {
      await cleanup();
    }
  });

  it('reads, whole-value updates, and deletes a durable state by its primary key (Ф-perspectives-crud)', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session, anna, player } = await createStoryFixture(repos);

      const inserted = await repos.storySubjective.upsertState({
        projectId: project.id,
        sessionId: session.id,
        holderEntityId: anna.id,
        targetEntityId: player.id,
        kind: 'sentiment',
        stateKey: 'baseline',
        value: subjectiveValue({ summary: 'Anna is wary of the player.', band: -1 }),
      });

      await expect(
        repos.storySubjective.getStateById({ projectId: project.id, stateId: inserted.id }),
      ).resolves.toMatchObject({
        id: inserted.id,
        holder_entity_id: anna.id,
        target_entity_id: player.id,
        kind: 'sentiment',
        state_key: 'baseline',
      });

      // Unknown id (and a real id under the WRONG project) both resolve to null — the by-id lookup
      // is the only address, so a project-scoped miss must not leak a row from another project.
      await expect(
        repos.storySubjective.getStateById({ projectId: project.id, stateId: 'no-such-state' }),
      ).resolves.toBeNull();
      const otherProject = await repos.projects.createProject({
        title: 'Other Story',
        type: 'interactive-story',
        tags: [],
      });
      await expect(
        repos.storySubjective.getStateById({ projectId: otherProject.id, stateId: inserted.id }),
      ).resolves.toBeNull();

      const updated = await repos.storySubjective.updateStateValueById({
        projectId: project.id,
        stateId: inserted.id,
        value: subjectiveValue({ summary: 'Anna warms up to the player.', band: 2, confidence: 0.9 }),
        source: 'manual',
      });

      // The whole value_json is replaced AND the denormalized confidence/evidence_json columns stay
      // consistent with it — the same invariant the upsert write path keeps (ТЗ раздел 1).
      expect(updated.value_json).toMatchObject({ summary: 'Anna warms up to the player.', band: 2 });
      expect(updated.confidence).toBe(0.9);
      expect(updated.evidence_json).toEqual(['The holder volunteered a private detail.']);
      expect(updated.source).toBe('manual');

      await repos.storySubjective.deleteStateById({ projectId: project.id, stateId: inserted.id });

      await expect(
        repos.storySubjective.getStateById({ projectId: project.id, stateId: inserted.id }),
      ).resolves.toBeNull();
    } finally {
      await cleanup();
    }
  });

  it('keeps durable perspective at project scope across sessions, volatile psyche per session', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session, anna, player } = await createStoryFixture(repos);
      const laterSession = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Later Scene',
      });

      // Durable sentiment in session 1, then "again" in session 2 — converges to one project row.
      const first = await repos.storySubjective.upsertState({
        projectId: project.id,
        sessionId: session.id,
        holderEntityId: anna.id,
        targetEntityId: player.id,
        kind: 'sentiment',
        stateKey: 'toward-player',
        value: subjectiveValue({ summary: 'Anna is wary of the player.' }),
      });
      const converged = await repos.storySubjective.upsertState({
        projectId: project.id,
        sessionId: laterSession.id,
        holderEntityId: anna.id,
        targetEntityId: player.id,
        kind: 'sentiment',
        stateKey: 'toward-player',
        value: subjectiveValue({ summary: 'Anna has come to trust the player.' }),
      });

      // Volatile currentThought: a distinct ephemeral row per session.
      await repos.storySubjective.upsertState({
        projectId: project.id,
        sessionId: session.id,
        holderEntityId: anna.id,
        targetEntityId: null,
        kind: 'currentThought',
        stateKey: 'surface',
        value: subjectiveValue({ summary: 'First-session surface thought.' }),
      });
      await repos.storySubjective.upsertState({
        projectId: project.id,
        sessionId: laterSession.id,
        holderEntityId: anna.id,
        targetEntityId: null,
        kind: 'currentThought',
        stateKey: 'surface',
        value: subjectiveValue({ summary: 'Later-session surface thought.' }),
      });

      // Same durable row, updated in place; provenance session refreshed to the later session.
      expect(converged.id).toBe(first.id);
      expect(converged.scope).toBe('project');
      expect(converged.session_id).toBe(laterSession.id);
      expect(converged.value_json).toMatchObject({ summary: 'Anna has come to trust the player.' });

      const fromLater = await repos.storySubjective.listStatesForHolders({
        projectId: project.id,
        sessionId: laterSession.id,
        holderEntityIds: [anna.id],
      });
      const fromFirst = await repos.storySubjective.listStatesForHolders({
        projectId: project.id,
        sessionId: session.id,
        holderEntityIds: [anna.id],
      });

      // The durable opinion is visible from BOTH sessions (one converged row).
      const durableFromLater = fromLater.filter((row) => row.kind === 'sentiment');
      const durableFromFirst = fromFirst.filter((row) => row.kind === 'sentiment');

      expect(durableFromLater).toHaveLength(1);
      expect(durableFromFirst).toHaveLength(1);
      expect(durableFromLater[0]?.value_json).toMatchObject({
        summary: 'Anna has come to trust the player.',
      });
      expect(durableFromFirst[0]?.id).toBe(first.id);

      // Volatile thoughts are isolated: each session sees only its own.
      const thoughtsFromLater = fromLater.filter((row) => row.kind === 'currentThought');
      const thoughtsFromFirst = fromFirst.filter((row) => row.kind === 'currentThought');

      expect(thoughtsFromLater).toHaveLength(1);
      expect(thoughtsFromLater[0]?.scope).toBe('session');
      expect(thoughtsFromLater[0]?.value_json).toMatchObject({
        summary: 'Later-session surface thought.',
      });
      expect(thoughtsFromFirst).toHaveLength(1);
      expect(thoughtsFromFirst[0]?.value_json).toMatchObject({
        summary: 'First-session surface thought.',
      });
    } finally {
      await cleanup();
    }
  });

  it('creates pending proposals, lists pending by session, and resolves them', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session, anna, player, userMessage, assistantMessage } =
        await createStoryFixture(repos);
      const sameProjectOtherSession = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Same Project Other Scene',
      });
      const otherProject = await repos.projects.createProject({
        title: 'Other Story',
        type: 'interactive-story',
        tags: [],
      });
      const otherSession = await repos.sessions.createSession({
        projectId: otherProject.id,
        title: 'Other Scene',
      });
      const otherHolder = await repos.storyCodex.createEntity({
        projectId: otherProject.id,
        kindId: 'character',
        label: 'Mira',
      });
      await repos.storySubjective.createProposal({
        projectId: otherProject.id,
        sessionId: otherSession.id,
        holderEntityId: otherHolder.id,
        targetEntityId: null,
        kind: 'currentThought',
        stateKey: 'surface',
        proposedValue: subjectiveValue({ summary: 'Mira is distracted.' }),
      });

      const proposal = await repos.storySubjective.createProposal({
        projectId: project.id,
        sessionId: session.id,
        holderEntityId: anna.id,
        targetEntityId: player.id,
        kind: 'belief',
        stateKey: 'player-keeps-promises',
        proposedValue: subjectiveValue({
          summary: 'Anna believes the player may keep promises.',
          evidence: ['The player kept the promise in the final narration.'],
          confidence: 0.82,
          polarity: 0.5,
        }),
        source: 'extractor',
        turnRunId: 'turn-run-subjective-1',
        userMessageId: userMessage.id,
        assistantMessageId: assistantMessage.id,
        rationale: 'The assistant narration highlighted a kept promise.',
      });
      const pendingBeforeResolve = await repos.storySubjective.listPendingProposals({
        projectId: project.id,
        sessionId: session.id,
      });

      expect(proposal).toMatchObject({
        project_id: project.id,
        session_id: session.id,
        holder_entity_id: anna.id,
        target_entity_id: player.id,
        kind: 'belief',
        state_key: 'player-keeps-promises',
        status: 'pending',
        confidence: 0.82,
        evidence_json: ['The player kept the promise in the final narration.'],
        source: 'extractor',
        turn_run_id: 'turn-run-subjective-1',
        user_message_id: userMessage.id,
        assistant_message_id: assistantMessage.id,
        proposed_value_json: {
          summary: 'Anna believes the player may keep promises.',
          confidence: 0.82,
          polarity: 0.5,
        },
        resolved_at: null,
      });
      expect(pendingBeforeResolve.map((row) => row.id)).toEqual([proposal.id]);

      await expect(
        repos.storySubjective.resolveProposal({
          projectId: project.id,
          sessionId: sameProjectOtherSession.id,
          proposalId: proposal.id,
          status: 'approved',
        }),
      ).rejects.toThrow();
      await expect(
        repos.storySubjective.resolveProposal({
          projectId: project.id,
          sessionId: session.id,
          proposalId: proposal.id,
          status: 'pending' as never,
        }),
      ).rejects.toThrow(/terminal status/i);

      const resolved = await repos.storySubjective.resolveProposal({
        projectId: project.id,
        sessionId: session.id,
        proposalId: proposal.id,
        status: 'approved',
      });
      const pendingAfterResolve = await repos.storySubjective.listPendingProposals({
        projectId: project.id,
        sessionId: session.id,
      });

      expect(resolved.status).toBe('approved');
      expect(resolved.resolved_at).toBeTruthy();
      expect(pendingAfterResolve).toEqual([]);
      await expect(
        repos.storySubjective.resolveProposal({
          projectId: project.id,
          sessionId: session.id,
          proposalId: proposal.id,
          status: 'rejected',
        }),
      ).rejects.toThrow();
    } finally {
      await cleanup();
    }
  });

  it('atomically creates proposals and updates assistant metadata', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session, anna, player, assistantMessage } = await createStoryFixture(repos);
      const otherProject = await repos.projects.createProject({
        title: 'Other Story',
        type: 'interactive-story',
        tags: [],
      });
      const otherHolder = await repos.storyCodex.createEntity({
        projectId: otherProject.id,
        kindId: 'character',
        label: 'Other Holder',
      });

      await expect(
        repos.storySubjective.createProposalsForAssistantMessage({
          projectId: project.id,
          sessionId: session.id,
          assistantMessageId: assistantMessage.id,
          proposals: [
            {
              holderEntityId: anna.id,
              targetEntityId: player.id,
              kind: 'belief',
              stateKey: 'valid-first',
              proposedValue: subjectiveValue({ summary: 'Anna trusts the player.' }),
            },
            {
              holderEntityId: otherHolder.id,
              targetEntityId: null,
              kind: 'currentThought',
              stateKey: 'cross-project-holder',
              proposedValue: subjectiveValue({ summary: 'This row must fail scope validation.' }),
            },
          ],
          buildAssistantMetadata: (proposals) => ({
            story: {
              subjectiveProposals: {
                status: 'ok',
                items: proposals.map((proposal) => ({ id: proposal.id })),
              },
            },
          }),
        }),
      ).rejects.toThrow();

      await expect(
        repos.storySubjective.listPendingProposals({
          projectId: project.id,
          sessionId: session.id,
        }),
      ).resolves.toEqual([]);
      await expect(repos.messages.getMessage(assistantMessage.id)).resolves.toMatchObject({
        metadata_json: {},
      });
    } finally {
      await cleanup();
    }
  });

  it('applies a pending proposal into state and patches only its assistant metadata item', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session, anna, player, assistantMessage } = await createStoryFixture(repos);
      const { proposals } = await repos.storySubjective.createProposalsForAssistantMessage({
        projectId: project.id,
        sessionId: session.id,
        assistantMessageId: assistantMessage.id,
        proposals: [
          {
            holderEntityId: anna.id,
            targetEntityId: player.id,
            kind: 'belief',
            stateKey: 'player-keeps-promises',
            proposedValue: subjectiveValue({
              summary: 'Anna believes the player keeps promises.',
              confidence: 0.84,
              evidence: ['The player kept the promise.'],
            }),
            source: 'extractor',
          },
        ],
        buildAssistantMetadata: (createdProposals) => ({
          story: {
            scene: { mood: 'quiet' },
            subjectiveProposals: {
              status: 'ok',
              items: [
                ...createdProposals.map((proposal) => ({
                  id: proposal.id,
                  status: proposal.status,
                  label: 'candidate',
                })),
                { id: 'unrelated-proposal', status: 'pending', label: 'other' },
              ],
            },
          },
          retained: true,
        }),
      });
      const [proposal] = proposals;

      const applied = await repos.storySubjective.applyProposalAndUpdateAssistantMetadata({
        projectId: project.id,
        sessionId: session.id,
        proposalId: proposal.id,
      });
      const states = await repos.storySubjective.listStatesForHolders({
        projectId: project.id,
        sessionId: session.id,
        holderEntityIds: [anna.id],
      });
      const pendingAfterApply = await repos.storySubjective.listPendingProposals({
        projectId: project.id,
        sessionId: session.id,
      });
      const patchedAssistantMessage = await repos.messages.getMessage(assistantMessage.id);

      expect(applied.status).toBe('applied');
      expect(applied.resolved_at).toBeTruthy();
      expect(states).toHaveLength(1);
      expect(states[0]).toMatchObject({
        project_id: project.id,
        session_id: session.id,
        holder_entity_id: anna.id,
        target_entity_id: player.id,
        kind: 'belief',
        state_key: 'player-keeps-promises',
        source_message_id: assistantMessage.id,
        source: 'extractor',
        confidence: 0.84,
        evidence_json: ['The player kept the promise.'],
        value_json: {
          summary: 'Anna believes the player keeps promises.',
          confidence: 0.84,
        },
      });
      expect(pendingAfterApply).toEqual([]);
      expect(patchedAssistantMessage?.metadata_json).toMatchObject({
        story: {
          scene: { mood: 'quiet' },
          subjectiveProposals: {
            status: 'ok',
            items: [
              { id: proposal.id, status: 'applied', label: 'candidate' },
              { id: 'unrelated-proposal', status: 'pending', label: 'other' },
            ],
          },
        },
        retained: true,
      });
      await expect(
        repos.storySubjective.applyProposalAndUpdateAssistantMetadata({
          projectId: project.id,
          sessionId: session.id,
          proposalId: proposal.id,
        }),
      ).rejects.toThrow();
    } finally {
      await cleanup();
    }
  });

  it('creates and applies self/default drive proposals', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session, anna, assistantMessage } = await createStoryFixture(repos);
      const { proposals } = await repos.storySubjective.createProposalsForAssistantMessage({
        projectId: project.id,
        sessionId: session.id,
        assistantMessageId: assistantMessage.id,
        proposals: [
          {
            holderEntityId: anna.id,
            targetEntityId: null,
            kind: 'drive',
            stateKey: 'default',
            proposedValue: subjectiveValue({
              summary: 'Anna wants to keep the negotiation under control.',
              confidence: 0.76,
              evidence: ['Anna redirects every direct question.'],
            }),
            source: 'extractor',
            rationale: 'Private persistent motivation.',
          },
        ],
        buildAssistantMetadata: (createdProposals) => ({
          story: {
            subjectiveProposals: {
              status: 'ok',
              items: createdProposals.map((proposal) => ({
                id: proposal.id,
                status: proposal.status,
              })),
            },
          },
        }),
      });
      const [proposal] = proposals;

      const applied = await repos.storySubjective.applyProposalAndUpdateAssistantMetadata({
        projectId: project.id,
        sessionId: session.id,
        proposalId: proposal.id,
      });
      const states = await repos.storySubjective.listStatesForHolders({
        projectId: project.id,
        sessionId: session.id,
        holderEntityIds: [anna.id],
      });

      expect(proposal).toMatchObject({
        target_entity_id: null,
        kind: 'drive',
        state_key: 'default',
        status: 'pending',
      });
      expect(applied.status).toBe('applied');
      expect(states).toEqual([
        expect.objectContaining({
          holder_entity_id: anna.id,
          target_entity_id: null,
          kind: 'drive',
          state_key: 'default',
          value_json: expect.objectContaining({
            summary: 'Anna wants to keep the negotiation under control.',
          }),
        }),
      ]);
    } finally {
      await cleanup();
    }
  });

  it('rollbackAppliedStatesForMessages restores the pre-apply value of an existing state', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session, anna, player, userMessage, assistantMessage } =
        await createStoryFixture(repos);

      // Прежнее durable-значение (до хода): его и должен вернуть откат.
      const before = await repos.storySubjective.upsertState({
        projectId: project.id,
        sessionId: session.id,
        holderEntityId: anna.id,
        targetEntityId: player.id,
        kind: 'sentiment',
        stateKey: 'toward-player',
        value: subjectiveValue({ summary: 'Anna is wary of the player.', band: -1 }),
      });
      const proposal = await repos.storySubjective.createProposal({
        projectId: project.id,
        sessionId: session.id,
        holderEntityId: anna.id,
        targetEntityId: player.id,
        kind: 'sentiment',
        stateKey: 'toward-player',
        proposedValue: subjectiveValue({ summary: 'Anna suddenly adores the player.', band: 3 }),
        source: 'extractor',
        userMessageId: userMessage.id,
        assistantMessageId: assistantMessage.id,
      });

      await repos.storySubjective.applyProposalAndUpdateAssistantMetadata({
        projectId: project.id,
        sessionId: session.id,
        proposalId: proposal.id,
      });

      const mutated = await repos.storySubjective.listStatesForHolders({
        projectId: project.id,
        sessionId: session.id,
        holderEntityIds: [anna.id],
      });

      expect(mutated[0]?.value_json).toMatchObject({ summary: 'Anna suddenly adores the player.' });

      const rolledBack = await repos.storySubjective.rollbackAppliedStatesForMessages({
        sessionId: session.id,
        assistantMessageIds: [assistantMessage.id],
      });
      const restored = await repos.storySubjective.listStatesForHolders({
        projectId: project.id,
        sessionId: session.id,
        holderEntityIds: [anna.id],
      });

      expect(rolledBack).toBe(1);
      expect(restored).toHaveLength(1);
      expect(restored[0]).toMatchObject({
        id: before.id,
        value_json: expect.objectContaining({ summary: 'Anna is wary of the player.', band: -1 }),
      });

      // Журнал вычитан: повторный откат — no-op.
      expect(
        await repos.storySubjective.rollbackAppliedStatesForMessages({
          sessionId: session.id,
          assistantMessageIds: [assistantMessage.id],
        }),
      ).toBe(0);
    } finally {
      await cleanup();
    }
  });

  it('rollbackAppliedStatesForMessages leaves a state alone when a later writer overwrote it (last-writer guard)', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session, anna, player, userMessage, assistantMessage } =
        await createStoryFixture(repos);
      // Второй ход той же сессии — более поздний писатель той же identity.
      const laterAssistant = await repos.messages.appendMessage({
        projectId: project.id,
        sessionId: session.id,
        role: 'assistant',
        content: 'Later turn.',
      });
      const firstProposal = await repos.storySubjective.createProposal({
        projectId: project.id,
        sessionId: session.id,
        holderEntityId: anna.id,
        targetEntityId: player.id,
        kind: 'sentiment',
        stateKey: 'toward-player',
        proposedValue: subjectiveValue({ summary: 'First turn value.', band: 1 }),
        source: 'extractor',
        userMessageId: userMessage.id,
        assistantMessageId: assistantMessage.id,
      });
      const laterProposal = await repos.storySubjective.createProposal({
        projectId: project.id,
        sessionId: session.id,
        holderEntityId: anna.id,
        targetEntityId: player.id,
        kind: 'sentiment',
        stateKey: 'toward-player',
        proposedValue: subjectiveValue({ summary: 'Later turn value.', band: 2 }),
        source: 'extractor',
        userMessageId: userMessage.id,
        assistantMessageId: laterAssistant.id,
      });

      await repos.storySubjective.applyProposalAndUpdateAssistantMetadata({
        projectId: project.id,
        sessionId: session.id,
        proposalId: firstProposal.id,
      });
      await repos.storySubjective.applyProposalAndUpdateAssistantMetadata({
        projectId: project.id,
        sessionId: session.id,
        proposalId: laterProposal.id,
      });

      // Откатываем ПЕРВЫЙ ход: текущее значение написано ПОЗДНИМ (не выкидываемым) — не трогаем.
      const rolledBack = await repos.storySubjective.rollbackAppliedStatesForMessages({
        sessionId: session.id,
        assistantMessageIds: [assistantMessage.id],
      });
      const states = await repos.storySubjective.listStatesForHolders({
        projectId: project.id,
        sessionId: session.id,
        holderEntityIds: [anna.id],
      });

      expect(rolledBack).toBe(0);
      expect(states).toHaveLength(1);
      expect(states[0]?.value_json).toMatchObject({ summary: 'Later turn value.' });
    } finally {
      await cleanup();
    }
  });

  it('rollbackAppliedStatesForMessages deletes a state that did not exist before the apply', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session, anna, player, userMessage, assistantMessage } =
        await createStoryFixture(repos);
      const proposal = await repos.storySubjective.createProposal({
        projectId: project.id,
        sessionId: session.id,
        holderEntityId: anna.id,
        targetEntityId: player.id,
        kind: 'belief',
        stateKey: 'player-keeps-promises',
        proposedValue: subjectiveValue({ summary: 'Anna believes the player keeps promises.' }),
        source: 'extractor',
        userMessageId: userMessage.id,
        assistantMessageId: assistantMessage.id,
      });

      await repos.storySubjective.applyProposalAndUpdateAssistantMetadata({
        projectId: project.id,
        sessionId: session.id,
        proposalId: proposal.id,
      });

      expect(
        await repos.storySubjective.listStatesForHolders({
          projectId: project.id,
          sessionId: session.id,
          holderEntityIds: [anna.id],
        }),
      ).toHaveLength(1);

      const rolledBack = await repos.storySubjective.rollbackAppliedStatesForMessages({
        sessionId: session.id,
        assistantMessageIds: [assistantMessage.id],
      });

      expect(rolledBack).toBe(1);
      expect(
        await repos.storySubjective.listStatesForHolders({
          projectId: project.id,
          sessionId: session.id,
          holderEntityIds: [anna.id],
        }),
      ).toEqual([]);
    } finally {
      await cleanup();
    }
  });

  it('normalizes self/default identities before direct state and proposal writes', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session, anna, ben, player } = await createStoryFixture(repos);

      const insertedThought = await repos.storySubjective.upsertState({
        projectId: project.id,
        sessionId: session.id,
        holderEntityId: anna.id,
        targetEntityId: player.id,
        kind: 'currentThought',
        stateKey: 'surface-focus',
        value: subjectiveValue({ summary: 'Anna watches the player for a tell.' }),
      });
      const updatedThought = await repos.storySubjective.upsertState({
        projectId: project.id,
        sessionId: session.id,
        holderEntityId: anna.id,
        targetEntityId: ben.id,
        kind: 'currentThought',
        stateKey: 'late-focus',
        value: subjectiveValue({ summary: 'Anna decides to wait before answering.' }),
      });
      const driveProposal = await repos.storySubjective.createProposal({
        projectId: project.id,
        sessionId: session.id,
        holderEntityId: anna.id,
        targetEntityId: player.id,
        kind: 'drive',
        stateKey: 'control-mask',
        proposedValue: subjectiveValue({ summary: 'Anna wants control of the room.' }),
      });

      expect(updatedThought.id).toBe(insertedThought.id);
      expect(updatedThought).toMatchObject({
        holder_entity_id: anna.id,
        target_entity_id: null,
        kind: 'currentThought',
        state_key: STORY_CURRENT_THOUGHT_STATE_KEY,
        value_json: expect.objectContaining({
          summary: 'Anna decides to wait before answering.',
        }),
      });
      expect(driveProposal).toMatchObject({
        holder_entity_id: anna.id,
        target_entity_id: null,
        kind: 'drive',
        state_key: STORY_DRIVE_STATE_KEY,
      });
    } finally {
      await cleanup();
    }
  });

  it('rejects invalid directed identities before direct state and proposal writes', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session, anna } = await createStoryFixture(repos);

      await expect(
        repos.storySubjective.upsertState({
          projectId: project.id,
          sessionId: session.id,
          holderEntityId: anna.id,
          targetEntityId: null,
          kind: 'sentiment',
          stateKey: 'toward-nobody',
          value: subjectiveValue({ summary: 'This directed row has no target.' }),
        }),
      ).rejects.toThrow(/requires a target/i);
      await expect(
        repos.storySubjective.createProposal({
          projectId: project.id,
          sessionId: session.id,
          holderEntityId: anna.id,
          targetEntityId: anna.id,
          kind: 'phantom',
          stateKey: 'self-phantom',
          proposedValue: subjectiveValue({ summary: 'This directed proposal targets self.' }),
        }),
      ).rejects.toThrow(/cannot target its holder/i);
      await expect(
        repos.storySubjective.listPendingProposals({
          projectId: project.id,
          sessionId: session.id,
        }),
      ).resolves.toEqual([]);
      await expect(
        repos.storySubjective.listStatesForHolders({
          projectId: project.id,
          sessionId: session.id,
          holderEntityIds: [anna.id],
        }),
      ).resolves.toEqual([]);

      const selfBelief = await repos.storySubjective.upsertState({
        projectId: project.id,
        sessionId: session.id,
        holderEntityId: anna.id,
        targetEntityId: anna.id,
        kind: 'belief',
        stateKey: 'self-image',
        value: subjectiveValue({ summary: 'Anna believes she can stay composed.' }),
      });

      expect(selfBelief).toMatchObject({
        holder_entity_id: anna.id,
        target_entity_id: anna.id,
        kind: 'belief',
        state_key: 'self-image',
      });
    } finally {
      await cleanup();
    }
  });

  it('applies self/default proposal identities into canonical state', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session, anna, player, assistantMessage } = await createStoryFixture(repos);
      const { proposals } = await repos.storySubjective.createProposalsForAssistantMessage({
        projectId: project.id,
        sessionId: session.id,
        assistantMessageId: assistantMessage.id,
        proposals: [
          {
            holderEntityId: anna.id,
            targetEntityId: player.id,
            kind: 'currentThought',
            stateKey: 'surface-focus',
            proposedValue: subjectiveValue({
              summary: 'Anna keeps watching for a change in tone.',
              confidence: 0.78,
            }),
            source: 'extractor',
          },
        ],
        buildAssistantMetadata: (createdProposals) => ({
          story: {
            subjectiveProposals: {
              status: 'ok',
              items: createdProposals.map((proposal) => ({
                id: proposal.id,
                status: proposal.status,
              })),
            },
          },
        }),
      });
      const [proposal] = proposals;

      expect(proposal).toMatchObject({
        target_entity_id: null,
        kind: 'currentThought',
        state_key: STORY_CURRENT_THOUGHT_STATE_KEY,
      });

      await repos.storySubjective.applyProposalAndUpdateAssistantMetadata({
        projectId: project.id,
        sessionId: session.id,
        proposalId: proposal.id,
      });

      await expect(
        repos.storySubjective.listStatesForHolders({
          projectId: project.id,
          sessionId: session.id,
          holderEntityIds: [anna.id],
        }),
      ).resolves.toEqual([
        expect.objectContaining({
          holder_entity_id: anna.id,
          target_entity_id: null,
          kind: 'currentThought',
          state_key: STORY_CURRENT_THOUGHT_STATE_KEY,
          value_json: expect.objectContaining({
            summary: 'Anna keeps watching for a change in tone.',
          }),
        }),
      ]);
    } finally {
      await cleanup();
    }
  });

  it('approves or rejects pending proposals without creating state and patches assistant metadata', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session, anna, player, assistantMessage } = await createStoryFixture(repos);
      const otherSession = await repos.sessions.createSession({
        projectId: project.id,
        title: 'Other Scene',
      });
      const { proposals } = await repos.storySubjective.createProposalsForAssistantMessage({
        projectId: project.id,
        sessionId: session.id,
        assistantMessageId: assistantMessage.id,
        proposals: [
          {
            holderEntityId: anna.id,
            targetEntityId: player.id,
            kind: 'sentiment',
            stateKey: 'toward-player',
            proposedValue: subjectiveValue({ summary: 'Anna warms to the player.' }),
          },
          {
            holderEntityId: anna.id,
            targetEntityId: null,
            kind: 'currentThought',
            stateKey: 'surface',
            proposedValue: subjectiveValue({ summary: 'Anna wonders what happens next.' }),
          },
        ],
        buildAssistantMetadata: (createdProposals) => ({
          story: {
            subjectiveProposals: {
              status: 'ok',
              items: createdProposals.map((proposal) => ({
                id: proposal.id,
                status: proposal.status,
                rationale: proposal.rationale,
              })),
            },
            keep: { untouched: true },
          },
        }),
      });
      const [approvedProposal, rejectedProposal] = proposals;

      await expect(
        repos.storySubjective.resolveProposalAndUpdateAssistantMetadata({
          projectId: project.id,
          sessionId: otherSession.id,
          proposalId: approvedProposal.id,
          status: 'approved',
        }),
      ).rejects.toThrow();

      const approved = await repos.storySubjective.resolveProposalAndUpdateAssistantMetadata({
        projectId: project.id,
        sessionId: session.id,
        proposalId: approvedProposal.id,
        status: 'approved',
      });
      const rejected = await repos.storySubjective.resolveProposalAndUpdateAssistantMetadata({
        projectId: project.id,
        sessionId: session.id,
        proposalId: rejectedProposal.id,
        status: 'rejected',
      });
      const states = await repos.storySubjective.listStatesForHolders({
        projectId: project.id,
        sessionId: session.id,
        holderEntityIds: [anna.id],
      });
      const pendingAfterResolve = await repos.storySubjective.listPendingProposals({
        projectId: project.id,
        sessionId: session.id,
      });
      const patchedAssistantMessage = await repos.messages.getMessage(assistantMessage.id);

      expect(approved.status).toBe('approved');
      expect(rejected.status).toBe('rejected');
      expect(states).toEqual([]);
      expect(pendingAfterResolve).toEqual([]);
      expect(patchedAssistantMessage?.metadata_json).toMatchObject({
        story: {
          subjectiveProposals: {
            status: 'ok',
            items: [
              { id: approvedProposal.id, status: 'approved' },
              { id: rejectedProposal.id, status: 'rejected' },
            ],
          },
          keep: { untouched: true },
        },
      });
      await expect(
        repos.storySubjective.resolveProposalAndUpdateAssistantMetadata({
          projectId: project.id,
          sessionId: session.id,
          proposalId: rejectedProposal.id,
          status: 'approved',
        }),
      ).rejects.toThrow();
      await expect(
        repos.storySubjective.resolveProposalAndUpdateAssistantMetadata({
          projectId: project.id,
          sessionId: session.id,
          proposalId: approvedProposal.id,
          status: 'pending' as never,
        }),
      ).rejects.toThrow(/terminal status/i);
    } finally {
      await cleanup();
    }
  });

  it('validates subjective values before writing state or proposals', async () => {
    const { cleanup, repos } = await createMigratedRepositories();

    try {
      const { project, session, anna } = await createStoryFixture(repos);

      await expect(
        repos.storySubjective.upsertState({
          projectId: project.id,
          sessionId: session.id,
          holderEntityId: anna.id,
          kind: 'currentThought',
          stateKey: 'surface',
          value: {
            ...subjectiveValue(),
            confidence: 1.4,
          },
        }),
      ).rejects.toThrow();

      await expect(
        repos.storySubjective.createProposal({
          projectId: project.id,
          sessionId: session.id,
          holderEntityId: anna.id,
          kind: 'currentThought',
          stateKey: 'surface',
          proposedValue: {
            ...subjectiveValue(),
            summary: '   ',
          },
        }),
      ).rejects.toThrow();

      await expect(
        repos.storySubjective.createProposal({
          projectId: project.id,
          sessionId: session.id,
          holderEntityId: anna.id,
          kind: 'currentThought',
          stateKey: 'raw-details',
          proposedValue: {
            ...subjectiveValue(),
            details: {
              rawPrompt: 'SECRET_SUBJECTIVE_RAW_PROMPT',
            },
          },
        }),
      ).rejects.toThrow();
    } finally {
      await cleanup();
    }
  });
});

async function createMigratedRepositories() {
  const fixture = await createPostgresTestDb();
  const db = createPostgresKysely(fixture.pool);
  await runPostgresMigrations(fixture.pool, postgresMigrations);

  return {
    repos: createRepositories(db),
    cleanup: async () => {
      await db.destroy();
      await fixture.cleanup();
    },
  };
}

async function createStoryFixture(repos: ReturnType<typeof createRepositories>) {
  const project = await repos.projects.createProject({
    title: 'Subjective Story',
    type: 'interactive-story',
    tags: [],
  });
  const session = await repos.sessions.createSession({
    projectId: project.id,
    title: 'Kitchen',
  });
  const anna = await repos.storyCodex.createEntity({
    projectId: project.id,
    kindId: 'character',
    label: 'Anna',
  });
  const ben = await repos.storyCodex.createEntity({
    projectId: project.id,
    kindId: 'character',
    label: 'Ben',
  });
  const player = await repos.storyCodex.createEntity({
    projectId: project.id,
    kindId: 'character',
    label: 'Player',
  });
  const assistantMessage = await repos.messages.appendMessage({
    projectId: project.id,
    sessionId: session.id,
    role: 'assistant',
    content: 'Anna notices the promise was kept.',
  });
  const userMessage = await repos.messages.appendMessage({
    projectId: project.id,
    sessionId: session.id,
    role: 'user',
    content: 'I keep the promise.',
  });

  return { project, session, anna, ben, player, userMessage, assistantMessage };
}

function subjectiveValue(overrides: Partial<StorySubjectiveValue> = {}): StorySubjectiveValue {
  return {
    summary: 'Trust is forming.',
    evidence: ['The holder volunteered a private detail.'],
    confidence: 0.6,
    polarity: 0.4,
    band: null,
    details: {
      cue: 'softened tone',
    },
    ...overrides,
  };
}
