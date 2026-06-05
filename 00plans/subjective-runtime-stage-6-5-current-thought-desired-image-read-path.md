# Subjective Runtime Stage 6.5 Current Thought And Desired Image Read Path Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Make personal NPC agents explicitly read applied `currentThought` and `desiredImage` subjective
state as first-class private context for the next turn.

**Architecture:** Keep the existing `story_subjective_states` storage and Stage 2 per-holder read path.
Refine the formatter into a stable, sectioned prompt block so `currentThought` is clearly self-only and
`desiredImage` is clearly image-management toward a present audience/target. Update the character-agent
system prompt to explain how to use these sections without leaking private thoughts into public prose. No
new IPC, migration, write path, auto-apply, UI surface, or `drive` kind is added.

**Tech Stack:** TypeScript, existing Postgres repository rows, existing `StorySubjectiveValue` schema,
`runStoryCharacterAgents`, Vitest.

---

## Context

Earlier subjective runtime stages already do the hard plumbing:

- Stage 2 loads `storySubjective.listStatesForHolders` and feeds each personal agent only its own rows;
- Stage 5 lets the user apply pending proposals into durable scene-scoped subjective state;
- Stages 6.1-6.3 create `currentThought` and `desiredImage` proposals from NPC/player self-report signals;
- Stage 6.4 gives the user a scene-level review inbox so these proposals can actually be applied.

The current read path formats every accepted row the same way:

```text
- currentThought [active-thought, confidence 0.82, polarity +0.4, band +1]: ...
- desiredImage toward Max (CH_MAX_1) [mask, confidence ...]: ...
```

That is technically present, but not strong enough for the mental model:

- `currentThought` should read as the holder's current private thought, not a generic overlay;
- `desiredImage` should read as conscious image-management: what the holder is trying to make the target
  audience believe/read;
- personal agents need prompt rules that these are private cues for intent, visible behavior, speech,
  `imageIntent`, and future `psycheSignals`, not literal narrator prose.

## Files

- Modify: `src/main/story/story-subjective-context.ts`
- Modify: `src/main/story/story-character-agent-runner.ts`
- Test: `tests/main/story/story-subjective-context.test.ts`
- Test: `tests/main/story/story-character-agent-runner.test.ts`
- Docs: `00docs/ai-interactive-story-psyche-v1.md`
- Wiki: `00wiki/ai-interactive-story.md`

## Prompt Contract

The formatted block must keep the existing header and empty fallback:

```text
Subjective context for this character:
none
```

When rows exist, it should group them predictably:

```text
Subjective context for this character:
Current private thought:
- [active-thought, confidence 0.82, polarity +0.4, band +1]: needs to keep the conversation gentle
  evidence: from prior turn
Desired image / image management:
- toward Max (CH_MAX_1) [mask, confidence 0.7, polarity 0]: wants Max to read her as calm, not relieved
  evidence: kept her voice level
Other subjective overlays:
- sentiment toward Max (CH_MAX_1) [trust, confidence 0.68, polarity +0.4]: trusts Max a little more
```

Rules:

- `currentThought` rows are shown only when target is `null` or self;
- `desiredImage` rows are shown only when their target/audience is present in the scene;
- other directed rows keep the existing present-target filtering;
- rows with invalid `value_json` remain omitted;
- output still strips raw/private/provider-shaped fields via `StorySubjectiveValue`;
- trace/debug remains count-only and redacted.

## Task 1: Sectioned Subjective Context Formatter

- [ ] **Step 1: Write RED formatter tests**

Update `tests/main/story/story-subjective-context.test.ts` with cases that assert:

- `currentThought` appears under `Current private thought`;
- `desiredImage` appears under `Desired image / image management`;
- ordinary `sentiment`/`belief`/`phantom` rows appear under `Other subjective overlays`;
- absent-target `desiredImage` is omitted while self `currentThought` remains;
- raw extra keys in `value_json.details` or extra top-level `value_json` keys do not appear in any section;
- empty output remains exactly `Subjective context for this character:\nnone`.

Run:

```powershell
npm test -- tests/main/story/story-subjective-context.test.ts
```

Expected: fail before implementation because the section headings do not exist.

- [ ] **Step 2: Implement sectioned formatting**

Modify `src/main/story/story-subjective-context.ts`:

- keep public exports `buildStorySubjectiveContextByHolder` and `formatStorySubjectiveContextBlock`;
- replace the single `lines` list with three buckets:
  - `currentThought`;
  - `desiredImage`;
  - `other`;
- keep current target filtering through `isSubjectiveRowPresent`;
- format `currentThought` without `toward ...`;
- format `desiredImage` with `toward <target>` and the same attributes;
- keep evidence formatting unchanged.

- [ ] **Step 3: Verify formatter tests**

Run:

```powershell
npm test -- tests/main/story/story-subjective-context.test.ts
```

Expected: pass.

## Task 2: Personal Agent Prompt Semantics

- [ ] **Step 1: Write RED runner prompt tests**

Update `tests/main/story/story-character-agent-runner.test.ts` so a captured personal-agent system prompt
with applied `currentThought`, `desiredImage`, and `sentiment` rows proves:

- the sectioned subjective block is present;
- prompt rules mention current thoughts as private intent cues;
- prompt rules mention desired image as image-management that may shape `imageIntent`, public behavior, and
  `psycheSignals`;
- the raw subjective block is not persisted in character-agent run trace;
- trace remains `{ redacted: true, responseLength, subjectiveContextItems }` for successful runs.

Run:

```powershell
npm test -- tests/main/story/story-character-agent-runner.test.ts
```

Expected: fail before prompt guidance changes.

- [ ] **Step 2: Update character-agent system prompt**

Modify `src/main/story/story-character-agent-runner.ts` system prompt:

- add concise rules near the existing subjective context block:
  - `currentThought` is this character's private current thought and should inform intent, not be exposed
    literally unless the character chooses a visible/speech expression;
  - `desiredImage` is conscious image-management toward the target/audience and may shape `imageIntent`,
    public behavior, and new psyche signals;
  - never reveal private subjective context or private notes directly in public fields.
- keep hidden agent calls on `completeChat`.
- keep trace redacted/count-only.

- [ ] **Step 3: Verify runner tests**

Run:

```powershell
npm test -- tests/main/story/story-character-agent-runner.test.ts
```

Expected: pass.

## Task 3: Docs, Verification, KB, Commit

- [ ] **Step 1: Update docs/wiki**

Update:

- `00docs/ai-interactive-story-psyche-v1.md`: add Stage 6.5 semantics and remove current-thought read path
  from backlog;
- `00wiki/ai-interactive-story.md`: mention that applied current thoughts and desired images feed the private
  character-agent read path.

- [ ] **Step 2: Run targeted verification**

Run:

```powershell
npm test -- tests/main/story/story-subjective-context.test.ts tests/main/story/story-character-agent-runner.test.ts
npm run typecheck
npm run lint
npm run test
npm run build
git diff --check
```

- [ ] **Step 3: Update KB**

Remember with `project_id="infinity-chat"`:

- Stage 6.5 keeps existing storage and IPC;
- `story-subjective-context` now groups `currentThought`, `desiredImage`, and other overlays;
- personal-agent prompts explain current thoughts and desired image as private read-path cues;
- trace remains redacted and count-only;
- no migration, auto-apply, UI, or `drive` kind was added.

- [ ] **Step 4: Commit**

Commit implementation separately from the plan commit:

```powershell
git add src tests 00docs 00wiki 00plans
git commit -m "Add current thought and desired image read path"
```

## Acceptance

- Applied `currentThought` state is visible to its holder as private current thought context.
- Applied `desiredImage` state is visible to its holder as image-management context for present targets.
- Personal-agent prompts state how those sections should affect intent/public behavior without leaking private
  context literally.
- Other subjective overlays still appear and keep existing filtering.
- Empty context still formats as `none`.
- Trace/debug does not persist raw subjective prompt text.
- No migration, IPC, auto-apply, batch action, UI surface, or `drive` kind is added.
