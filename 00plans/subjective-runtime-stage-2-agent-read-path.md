# Subjective Runtime Stage 2 Agent Read Path Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Feed each AI-personal actor only its own subjective state when building personal agent prompts.

**Architecture:** Add a formatting/read adapter around the Stage 1 repository and thread it into `runStoryCharacterAgents`. The writer/composer path remains unchanged.

**Tech Stack:** TypeScript, Zod, Vitest, existing provider adapter contract.

---

## File Structure

- Create `src/main/story/story-subjective-context.ts` for runtime formatting and privacy filtering.
- Modify `src/main/story/story-character-agent-runner.ts` to select actors and include subjective context.
- Modify `src/main/services/story-runtime-service.ts` only to pass repository data or dependencies if needed.
- Add tests under `tests/main/story/story-subjective-context.test.ts` and extend `tests/main/story/story-character-agent-runner.test.ts`.

## Task 1: Subjective Context Formatter

**Files:**

- Create `src/main/story/story-subjective-context.ts`
- Test `tests/main/story/story-subjective-context.test.ts`

- [ ] **Step 1: Write failing tests**

Test:

- rows for holder A include targets present in the scene;
- rows for holder B are not included in holder A block;
- rows targeting absent entities are omitted unless kind is `currentThought`;
- empty result formats as `none`;
- output never includes raw `value_json` keys not exposed by shared schema.

Run:

```bash
npm test -- tests/main/story/story-subjective-context.test.ts
```

Expected: FAIL because formatter does not exist.

- [ ] **Step 2: Implement formatter**

Export:

```ts
buildStorySubjectiveContextByHolder(input): Map<string, string>
formatStorySubjectiveContextBlock(input): string
```

Use entity ref labels where available and fall back to ids only at fail-fast runtime boundaries already used by story entity refs.

- [ ] **Step 3: Verify focused tests**

Run:

```bash
npm test -- tests/main/story/story-subjective-context.test.ts
```

Expected: PASS.

## Task 2: Actor Selection In Character Agent Runner

**Files:**

- Modify `src/main/story/story-character-agent-runner.ts`
- Extend `tests/main/story/story-character-agent-runner.test.ts`

- [ ] **Step 1: Write failing tests**

Test:

- when `sceneSetup.actors` has two `ai-personal` actors, runner calls enabled configs for those actors even if legacy `npcAgents` is empty;
- legacy `npcAgents` still works for scenes without actor data;
- player-controlled actor is not sent to personal AI;
- selected ids preserve actor order.

Run:

```bash
npm test -- tests/main/story/story-character-agent-runner.test.ts
```

Expected: FAIL on actor-only scene.

- [ ] **Step 2: Implement actor-first selection**

Use `readStoryAgenticActors(sceneSetup)` from `story-agentic-runtime.ts` or a shared helper. Selection rule:

```text
if actors contains any ai-personal controller:
  selected = ai-personal actor entity ids in actor order
else:
  selected = enabled legacy npcAgents
```

Keep legacy behavior for non-agentic scenes.

- [ ] **Step 3: Verify focused tests**

Run:

```bash
npm test -- tests/main/story/story-character-agent-runner.test.ts
```

Expected: PASS.

## Task 3: Prompt Integration

**Files:**

- Modify `src/main/story/story-character-agent-runner.ts`
- Extend `tests/main/story/story-character-agent-runner.test.ts`

- [ ] **Step 1: Write failing privacy tests**

Test using a fake provider adapter that captures messages:

- agent A prompt contains A's subjective context block;
- agent A prompt does not contain B's sentiment/phantom rows;
- prompt writes `Subjective context for this character: none` when no rows exist.

Run:

```bash
npm test -- tests/main/story/story-character-agent-runner.test.ts
```

Expected: FAIL because prompt has no subjective block.

- [ ] **Step 2: Thread repository data into prompts**

Load states before agent loop:

```text
holders = selectedAgentIds
targets = scene participant/actor ids
states = repositories.storySubjective.listStatesForHolders(...)
blocks = buildStorySubjectiveContextByHolder(...)
```

Add to `buildAgentMessages` system content after `agent.boundaries`.

- [ ] **Step 3: Add sanitized debug marker**

Extend run trace with a redacted boolean/count only, for example:

```json
{ "redacted": true, "responseLength": 123, "subjectiveContextItems": 3 }
```

Do not store the raw prompt.

## Task 4: Stage Verification And Commit

- [ ] Run:

```bash
npm run typecheck
npm run lint
npm test -- tests/main/story/story-subjective-context.test.ts tests/main/story/story-character-agent-runner.test.ts
npm run build
```

- [ ] Commit:

```bash
git add src/main/story/story-subjective-context.ts src/main/story/story-character-agent-runner.ts src/main/services/story-runtime-service.ts tests/main/story/story-subjective-context.test.ts tests/main/story/story-character-agent-runner.test.ts
git commit -m "Feed subjective context to story character agents"
```

- [ ] Add or update KB entry with anchors for read-path and privacy tests.

## Acceptance

- AI-personal actor scenes no longer depend on legacy `npcAgents`.
- Personal agents see only their own subjective rows.
- Prompt/debug boundaries do not leak private notes or other holders' state.
