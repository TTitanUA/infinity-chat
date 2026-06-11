# Story Character Agent Intent Normalization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Reduce false `Character agent returned an invalid sanitized intent.` failures by normalizing common
LLM shape drift in Story character-agent intent JSON before strict validation.

**Architecture:** Keep the public/shared `storyCharacterAgentIntentSchema` strict. Add a small runner-local
normalization step in `src/main/story/story-character-agent-runner.ts` between JSON extraction and
`generatedIntentSchema.parse`, then keep final strict parsing and private-fragment redaction unchanged. Cover
the behavior in focused runner tests without changing IPC, preload, renderer, database schema, provider
adapters or stored debug privacy boundaries.

**Tech Stack:** TypeScript, Zod, Vitest, Story runtime test lane.

---

## Context

Real local Story generation did not show recurring `narrativeQuality` warnings, so the next observed defect is
from historical narrator metadata: selected personal character agents can fail with the generic safe error
`Character agent returned an invalid sanitized intent.` The failure is produced for `z.ZodError` in
`formatSafeErrorMessage`, after the provider returned JSON but before an ok sanitized intent was stored.

Current runner behavior already accepts raw JSON, fenced JSON, prose-wrapped JSON, unknown generated fields and
legacy aliases like `line -> speech` / `feeling -> visibleEmotion`. It still rejects common LLM shape drift such
as empty strings for nullable entity ids, nullable arrays returned as `null`, or a single string where a string
array is expected.

## File Responsibilities

- `src/main/story/story-character-agent-runner.ts`
  - Owns hidden character-agent prompt construction, provider completion collection, provider JSON extraction,
    runner-local generated intent parsing, final strict sanitized intent parsing, redaction and safe error
    fallback.

- `src/main/story/story-character-agent-intent-normalizer.ts`
  - Owns runner-local provider JSON shape normalization before strict generated intent parsing.
  - Kept separate from `story-character-agent-runner.ts` so `npm run audit:story-files` remains only `ok`.

- `tests/main/story/story-character-agent-runner-intent.test.ts`
  - Owns focused structured NPC intent parsing coverage.

- `tests/main/story/story-character-agent-runner-normalization.test.ts`
  - Owns regression coverage for tolerated provider shape drift and guards for malformed structured containers.
  - Kept separate from `story-character-agent-runner-intent.test.ts` so `npm run audit:story-files` remains
    only `ok`.

## Task 1: Character-Agent Intent Shape Normalization

**Files:**

- Create: `src/main/story/story-character-agent-intent-normalizer.ts`
- Create: `tests/main/story/story-character-agent-runner-normalization.test.ts`
- Modify: `src/main/story/story-character-agent-runner.ts`

- [ ] **Step 1: Add failing regression test for empty nullable ids**

Add a test in `story-character-agent-runner-normalization.test.ts` showing that model output with
`imageIntent.targetEntityId: ""`, `imageIntent.aboutEntityId: ""`, and
`psycheSignals[0].targetEntityId: ""` is accepted as an ok intent with those ids normalized to `null`.

Use existing helpers: `createRunMock`, `agent`, `project`, `session`, `userMessage`, `recentMessages`,
`sceneSetup`, `state`, and `storyEntityRefs`.

- [ ] **Step 2: Run the focused test and confirm it fails**

Run:

```powershell
npm test -- tests/main/story/story-character-agent-runner-intent.test.ts -t "normalizes empty nullable ids"
```

Expected: fail with the current `Character agent returned an invalid sanitized intent.` behavior.

- [ ] **Step 3: Add runner-local normalization helpers**

In `story-character-agent-runner.ts`, add private helpers that:

- return the input unchanged unless it is an object;
- leave non-object `imageIntent` values unchanged so strict parsing still rejects malformed containers, and
  normalize empty `targetEntityId` / `aboutEntityId` strings to `null` for object `imageIntent` values;
- normalize omitted or `null` `psycheSignals` to `[]`, but leave other non-array values unchanged so strict
  parsing still rejects malformed containers;
- normalize each `psycheSignals[].targetEntityId` empty string to `null`;
- convert string `psycheSignals[].evidence` to a one-item array;
- convert numeric string `confidence`, `polarity`, and `band` values to numbers only when finite;
- normalize `publicConstraints` to `[]` when `null`, and to a one-item array when it is a non-empty string.

Do not alter `storyCharacterAgentIntentSchema`, do not use `.passthrough()`, and do not store raw provider text.
Do not coerce malformed structured containers such as string `imageIntent` or object `psycheSignals`; those
must continue to fail strict validation.

- [ ] **Step 4: Wire normalization before `generatedIntentSchema.parse`**

Change `parseAgentIntent` so it parses:

```ts
const generated = generatedIntentSchema.parse(normalizeGeneratedCharacterAgentIntentJson(json));
```

Keep the existing final `storyCharacterAgentIntentSchema.parse(...)` and `redactIntentPrivateFragments(...)`.

- [ ] **Step 5: Run focused test and confirm it passes**

Run:

```powershell
npm test -- tests/main/story/story-character-agent-runner-normalization.test.ts -t "normalizes empty nullable ids"
```

Expected: pass.

- [ ] **Step 6: Add guard test for truly invalid signals**

Add a focused test showing `psycheSignals: [{ kind: "mood", summary: "bad" }]` still records an error run,
does not add an ok intent to `result.intents`, and stores safe error message
`Character agent returned an invalid sanitized intent.`

Also add a malformed-container guard for string `imageIntent` and object `psycheSignals` so only nullable
drift is tolerated.

- [ ] **Step 7: Run full focused runner test file**

Run:

```powershell
npm test -- tests/main/story/story-character-agent-runner-intent.test.ts tests/main/story/story-character-agent-runner-normalization.test.ts
```

Expected: all tests in both files pass.

## Task 2: Runtime Integration Guard

**Files:**

- Modify: `tests/main/services/story-runtime-service.agentic.test.ts`

- [ ] **Step 1: Add agentic pipeline regression**

In the existing `runs selected character agents before narrator and redacts private context from narrator metadata`
test, adjust one fake character-agent provider response to include tolerated shape drift:

- `imageIntent.targetEntityId: ""`
- `imageIntent.aboutEntityId: ""`
- `publicConstraints` as a string

Assert the stored run remains `status: "ok"`, normalized nullable ids are `null`, private fragments remain
redacted, and `privateReasoning` still does not reach narrator metadata.

- [ ] **Step 2: Run integration test file**

Run:

```powershell
npm test -- tests/main/services/story-runtime-service.agentic.test.ts
```

Expected: all tests in the file pass.

## Verification

After implementation:

- [ ] `npm test -- tests/main/story/story-character-agent-runner-intent.test.ts tests/main/story/story-character-agent-runner-normalization.test.ts`
- [ ] `npm test -- tests/main/services/story-runtime-service.agentic.test.ts`
- [ ] `npm run audit:story-files`
- [ ] `npm run typecheck`
- [ ] `npm run lint`
- [ ] `npm run test:story`
- [ ] `npm run build`
- [ ] `git diff --check`

## Non-Goals

- No new IPC/preload/renderer behavior.
- No migration or repository contract changes.
- No raw provider response persistence.
- No broad relaxation of shared strict schemas.
- No new hard guardrail that blocks narrator output.
