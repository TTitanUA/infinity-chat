# Subjective Runtime Stage 6 Psyche Self-Report Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Add structured NPC psyche self-report signals so subjective proposals can be grounded in the
holder's own internal update instead of inferred from free-form `feeling` text.

**Architecture:** Extend `StoryCharacterAgentIntent` with bounded `psycheSignals` that mirror existing
subjective kinds and are sanitized before persistence/debug. The subjective extractor receives these
signals as higher-authority holder self-reports, but proposals still go through the existing pending
review/apply loop. No new database table, migration, IPC channel, or auto-apply path is introduced.

**Tech Stack:** TypeScript, Zod shared schemas, provider `completeChat` hidden passes, existing
Postgres repositories, Vitest.

---

## Context

Stage 5 closed the manual proposal loop. Stage 6.1 improves proposal quality by importing the
`simple-story` self-report rule: a personal NPC agent can explicitly say which subjective axis changed,
who the target is, and how confident it is. This avoids parsing free `feeling` for attribution.

Do not add `drive` in this stage. `drive` is planned, but current storage kinds are already enough for
the first win: `sentiment`, `belief`, `phantom`, `desiredImage`, `currentThought`.

## Files

- Modify: `src/shared/story-character-agents.ts`
  - Add `storyCharacterAgentPsycheSignalSchema`.
  - Add `psycheSignals` to `storyCharacterAgentIntentSchema`.
- Modify: `src/main/story/story-character-agent-runner.ts`
  - Parse generated `psycheSignals`.
  - Prompt the NPC agent to emit bounded self-report signals.
  - Redact private fragments inside all signal text/list fields.
- Modify: `src/main/story/story-subjective-proposal-extractor.ts`
  - Include sanitized `psycheSignals` in `Character agent sanitized intents JSON`.
  - Tell the extractor to treat signals as holder self-reports and avoid duplicate guesses.
- Test: `tests/shared/story-character-agents.test.ts`
- Test: `tests/main/story/story-character-agent-runner.test.ts`
- Test: `tests/main/story/story-subjective-proposal-extractor.test.ts`
- Test: `tests/main/services/story-runtime-service.test.ts`
- Docs: `00docs/ai-interactive-story-psyche-v1.md`

## Signal Contract

Implement this shape in `src/shared/story-character-agents.ts`:

```ts
export const storyCharacterAgentPsycheSignalSchema = z
  .object({
    targetEntityId: storyIdSchema.nullable().default(null),
    kind: z.enum(['sentiment', 'belief', 'phantom', 'desiredImage', 'currentThought']),
    stateKey: trimmedStringSchema.min(1).max(160).default('default'),
    summary: trimmedStringSchema.min(1).max(500),
    evidence: uniqueTrimmedListSchema(5, 300),
    confidence: z.number().min(0).max(1).default(0.65),
    polarity: z.number().min(-1).max(1).default(0),
    band: z.number().int().min(-3).max(3).nullable().default(null),
    rationale: trimmedStringSchema.max(1000).default(''),
  })
  .strict();
```

Then add:

```ts
psycheSignals: z.array(storyCharacterAgentPsycheSignalSchema).max(8).default([]),
```

to `storyCharacterAgentIntentSchema`.

## Task 1: Shared Contract

- [ ] **Step 1: Write RED shared schema tests**

Create `tests/shared/story-character-agents.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { storyCharacterAgentIntentSchema } from '@shared/story-character-agents';

describe('story character agent shared schemas', () => {
  it('parses bounded psyche self-report signals', () => {
    const parsed = storyCharacterAgentIntentSchema.parse({
      entityId: 'actor-max',
      displayName: 'Max',
      intent: 'Max keeps his mask stable.',
      publicIntent: 'Max looks calm.',
      psycheSignals: [
        {
          targetEntityId: 'actor-hero',
          kind: 'sentiment',
          stateKey: 'warmth',
          summary: 'Max becomes a little less hostile toward Hero.',
          evidence: ['Hero returned the key instead of pocketing it.'],
          confidence: 0.72,
          polarity: 0.3,
          band: 1,
          rationale: 'This is Max reporting his own shift, not narrator inference.',
        },
      ],
    });

    expect(parsed.psycheSignals).toEqual([
      expect.objectContaining({
        targetEntityId: 'actor-hero',
        kind: 'sentiment',
        stateKey: 'warmth',
        summary: 'Max becomes a little less hostile toward Hero.',
        confidence: 0.72,
      }),
    ]);
  });

  it('rejects unbounded psyche signal payloads', () => {
    expect(
      storyCharacterAgentIntentSchema.safeParse({
        entityId: 'actor-max',
        displayName: 'Max',
        psycheSignals: [
          {
            targetEntityId: 'actor-hero',
            kind: 'drive',
            summary: 'Drive is not a Stage 6.1 persisted kind.',
          },
        ],
      }).success,
    ).toBe(false);
  });
});
```

Run:

```powershell
npm test -- tests/shared/story-character-agents.test.ts
```

Expected: fail because `psycheSignals` is stripped or unavailable.

- [ ] **Step 2: Implement shared schemas**

Modify `src/shared/story-character-agents.ts` using the exact signal contract above.

- [ ] **Step 3: Run shared schema tests**

Run:

```powershell
npm test -- tests/shared/story-character-agents.test.ts
```

Expected: pass.

## Task 2: Character Agent Prompt, Parse, And Redaction

- [ ] **Step 1: Write RED runner tests**

In `tests/main/story/story-character-agent-runner.test.ts`, add a test near
`uses non-streaming completions for hidden personal NPC agent passes`.

Provider response:

```ts
return {
  content: JSON.stringify({
    intent: 'Max keeps the relaxed mask while reassessing Hero.',
    publicIntent: 'Max tries to stay calm.',
    speech: 'Fine. You remembered.',
    visibleEmotion: 'controlled relief',
    psycheSignals: [
      {
        targetEntityId: 'actor-player',
        kind: 'sentiment',
        stateKey: 'warmth',
        summary: 'Max warms toward Hero after the returned key.',
        evidence: ['Hero returned the key.'],
        confidence: 0.78,
        polarity: 0.5,
        band: 1,
        rationale: 'This is Max reporting his own reaction.',
      },
      {
        targetEntityId: 'actor-player',
        kind: 'desiredImage',
        stateKey: 'mask',
        summary: 'Max wants Hero to see him as calm, not relieved.',
        evidence: ['Max keeps his relaxed mask.'],
        confidence: 0.7,
        polarity: 0,
        band: null,
        rationale: 'Image management is intentional.',
      },
    ],
  }),
  finishReason: 'stop',
};
```

Expect:

```ts
expect(result.intents[0]?.psycheSignals).toEqual([
  expect.objectContaining({ kind: 'sentiment', targetEntityId: 'actor-player' }),
  expect.objectContaining({ kind: 'desiredImage', stateKey: 'mask' }),
]);
expect(createRun).toHaveBeenCalledWith(
  expect.objectContaining({
    sanitizedIntent: expect.objectContaining({
      psycheSignals: expect.arrayContaining([
        expect.objectContaining({ summary: 'Max warms toward Hero after the returned key.' }),
      ]),
    }),
  }),
);
```

Add a redaction assertion using private notes phrase from `agent.private_notes`; if the provider puts that
phrase into signal `summary`, `evidence`, or `rationale`, the stored/debug signal must contain
`[redacted]` instead.

Run:

```powershell
npm test -- tests/main/story/story-character-agent-runner.test.ts
```

Expected: fail because runner does not parse or redact `psycheSignals`.

- [ ] **Step 2: Update generated intent schema and prompt**

Modify `src/main/story/story-character-agent-runner.ts`:

```ts
const generatedIntentSchema = z.object({
  // existing fields
  psycheSignals: z.array(storyCharacterAgentPsycheSignalSchema.strip()).max(8).default([]),
});
```

Import `storyCharacterAgentPsycheSignalSchema` from `@shared/story-character-agents`.

Update the system/user prompt JSON shape:

```text
Use psycheSignals for noticeable internal changes only. Each signal is this character's private
self-report. Do not use it for final prose. targetEntityId must be a known scene entity id or null.
Allowed psyche signal kinds: sentiment, belief, phantom, desiredImage, currentThought.
```

JSON shape line should include:

```json
"psycheSignals":[{"targetEntityId":null,"kind":"currentThought","stateKey":"default","summary":"...","evidence":[],"confidence":0.65,"polarity":0,"band":null,"rationale":""}]
```

- [ ] **Step 3: Redact signal fields**

Extend `redactIntentPrivateFragments`:

```ts
psycheSignals: intent.psycheSignals.map((signal) => ({
  ...signal,
  summary: redactText(signal.summary, fragments),
  evidence: signal.evidence.map((entry) => redactText(entry, fragments)),
  rationale: redactText(signal.rationale, fragments),
})),
```

Do not redact `targetEntityId`, `kind`, `stateKey`, numeric fields, or `band`.

- [ ] **Step 4: Run runner tests**

Run:

```powershell
npm test -- tests/main/story/story-character-agent-runner.test.ts
```

Expected: pass.

## Task 3: Subjective Extractor Handoff

- [ ] **Step 1: Write RED extractor tests**

In `tests/main/story/story-subjective-proposal-extractor.test.ts`, add or extend the prompt-capture test:

```ts
const intent = {
  entityId: 'actor-max',
  displayName: 'Max',
  status: 'ok',
  intent: 'Max reassesses Hero.',
  publicIntent: 'Max stays calm.',
  feeling: 'controlled relief PRIVATE_MAX_SECRET',
  noticed: 'Hero returned the key.',
  imageIntent: null,
  psycheSignals: [
    {
      targetEntityId: 'actor-player',
      kind: 'sentiment',
      stateKey: 'warmth',
      summary: 'Max warms toward Hero.',
      evidence: ['Hero returned the key.'],
      confidence: 0.8,
      polarity: 0.5,
      band: 1,
      rationale: 'Self-report from Max.',
    },
  ],
  speech: null,
  action: null,
  visibleEmotion: null,
  publicConstraints: [],
  error: null,
};
```

Expect the extractor user prompt to contain `"psycheSignals"` and the system prompt to contain a rule like
`Treat psycheSignals as holder self-reports`. Also assert the prompt does not contain private notes from
agent config; only sanitized intents should reach this point.

Run:

```powershell
npm test -- tests/main/story/story-subjective-proposal-extractor.test.ts
```

Expected: fail because extractor sanitizer does not include `psycheSignals` and prompt lacks the rule.

- [ ] **Step 2: Include sanitized psycheSignals**

Modify `sanitizeCharacterAgentIntent` in `src/main/story/story-subjective-proposal-extractor.ts`:

```ts
psycheSignals: intent.psycheSignals,
```

Modify system prompt:

```text
Treat characterAgentIntents[].psycheSignals as holder self-reports with higher authority than free
feeling/noticed text. Do not duplicate the same holder/target/kind/stateKey when a signal already covers it.
```

No direct persistence happens here; the provider still returns proposal drafts.

- [ ] **Step 3: Run extractor tests**

Run:

```powershell
npm test -- tests/main/story/story-subjective-proposal-extractor.test.ts
```

Expected: pass.

## Task 4: Runtime Integration Regression

- [ ] **Step 1: Write RED service regression**

In `tests/main/services/story-runtime-service.test.ts`, extend the existing agentic subjective proposal
test so the mocked character-agent call returns `psycheSignals`, and the subjective extractor mock asserts
the captured prompt includes those signals.

Use the existing branch:

```ts
if (text.includes('story character agent intent request')) {
  return {
    content: JSON.stringify({
      intent: 'Max watches the hero carefully.',
      feeling: 'nervous but controlled',
      noticed: 'the hero smiles too calmly',
      imageIntent: { ... },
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
      ],
    }),
    finishReason: 'stop',
  };
}
```

In the `subjective state proposals only` branch:

```ts
expect(text).toContain('psycheSignals');
expect(text).toContain('Self-report from Max.');
```

Run:

```powershell
npm test -- tests/main/services/story-runtime-service.test.ts
```

Expected: fail until Tasks 2-3 are implemented, then pass.

- [ ] **Step 2: Keep existing runtime wiring**

No service production changes should be needed beyond schema/runner/extractor. `createNarratorResponse`
already passes `characterAgentIntents` into the extractor.

- [ ] **Step 3: Run service regression**

Run:

```powershell
npm test -- tests/main/services/story-runtime-service.test.ts
```

Expected: pass.

## Task 5: Verification, KB, Commit

- [ ] **Step 1: Run targeted verification**

Run:

```powershell
npm test -- tests/shared/story-character-agents.test.ts tests/main/story/story-character-agent-runner.test.ts tests/main/story/story-subjective-proposal-extractor.test.ts tests/main/services/story-runtime-service.test.ts
npm run typecheck
npm run lint
npm run build
git diff --check
```

- [ ] **Step 2: Update KB**

Remember with `project_id="infinity-chat"`:

- `psycheSignals` live on `StoryCharacterAgentIntent`;
- they are self-reports, not applied state;
- extractor treats them as more authoritative than free `feeling`;
- no DB migration/IPC changes in Stage 6.1.

- [ ] **Step 3: Commit**

Commit separately:

```powershell
git add src tests 00docs 00plans
git commit -m "Add NPC psyche self-report signals"
```

## Acceptance

- NPC personal agent hidden pass still uses `completeChat`, not streaming.
- `psycheSignals` parse, default, and cap list sizes through shared Zod schemas.
- Private notes cannot leak through `psycheSignals` into run/debug metadata.
- Subjective extractor receives structured self-reports and is instructed not to double-count them.
- Existing subjective proposal review/apply flow remains unchanged.
