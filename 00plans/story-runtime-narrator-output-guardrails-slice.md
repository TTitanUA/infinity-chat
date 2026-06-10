# Story Runtime Narrator Output Guardrails Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox
> (`- [ ]`) syntax for tracking.

**Goal:** Make obvious non-story narrator provider outputs fail as recoverable Story runtime errors instead of
being saved as completed narrator prose.

**Architecture:** Keep guardrail classification pure and Story-owned in `src/main/story`. Add an opt-in
completed-content validator hook to the shared provider conversation runner so Story can reject bad narrator
output before `completed` is emitted, without changing Chat behavior. Wire the hook only from
`createStoryNarratorResponse`, store the failed assistant message as `status='error'`, keep the raw provider
text as diagnostic content, and avoid memory extraction or subjective proposal extraction after guardrail
failure.

**Tech Stack:** TypeScript, Vitest, Story runtime service tests, shared conversation runner, Markdown docs.

---

## Task 1: Pure Narrator Output Guardrail Classifier

**Files:**

- Create: `src/main/story/story-runtime-narrator-output-guardrails.ts`
- Create: `tests/main/story/story-runtime-narrator-output-guardrails.test.ts`

- [x] **Step 1: Write RED classifier tests**

Create `tests/main/story/story-runtime-narrator-output-guardrails.test.ts` with direct tests for
`validateStoryNarratorOutput`.

Expected classifier contract:

```ts
type StoryNarratorOutputGuardrailResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly reason:
        | 'empty'
        | 'json-object'
        | 'fenced-code'
        | 'inline-choices'
        | 'debug-metadata';
      readonly message: string;
    };
```

Test cases:

````ts
expect(validateStoryNarratorOutput('Анна ставит чашку на стол.')).toEqual({ ok: true });
expect(validateStoryNarratorOutput('  \n\t  ')).toMatchObject({ ok: false, reason: 'empty' });
expect(validateStoryNarratorOutput('{"choices":[{"label":"..."}]}')).toMatchObject({
  ok: false,
  reason: 'json-object',
});
expect(validateStoryNarratorOutput('```json\n{"sceneState":{}}\n```')).toMatchObject({
  ok: false,
  reason: 'fenced-code',
});
expect(validateStoryNarratorOutput('Choices:\n1. Постучать')).toMatchObject({
  ok: false,
  reason: 'inline-choices',
});
expect(validateStoryNarratorOutput('scene-state/debug metadata: {...}')).toMatchObject({
  ok: false,
  reason: 'debug-metadata',
});
expect(validateStoryNarratorOutput('Она вспоминает выбор: постучать или уйти.')).toEqual({
  ok: true,
});
````

The guardrail should stay conservative. Do not reject ordinary prose merely because it contains words like
`выбор`, `вариант`, `json`, or `debug` inside a normal sentence. Reject only obvious protocol-shaped output:
empty text, top-level JSON/fenced code, `choices:` list headers, or explicit `scene-state/debug metadata`
markers.

Run:

```text
npm exec -- vitest run tests/main/story/story-runtime-narrator-output-guardrails.test.ts
```

Expected: FAIL because the module does not exist yet.

- [x] **Step 2: Implement classifier**

Create `src/main/story/story-runtime-narrator-output-guardrails.ts`:

````ts
export type StoryNarratorOutputGuardrailReason =
  | 'empty'
  | 'json-object'
  | 'fenced-code'
  | 'inline-choices'
  | 'debug-metadata';

export type StoryNarratorOutputGuardrailResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly reason: StoryNarratorOutputGuardrailReason;
      readonly message: string;
    };

export function validateStoryNarratorOutput(content: string): StoryNarratorOutputGuardrailResult {
  const trimmed = content.trim();

  if (trimmed.length === 0) {
    return rejected('empty', 'Нарратор вернул пустой ответ.');
  }

  if (/^```/.test(trimmed)) {
    return rejected('fenced-code', 'Нарратор вернул служебный блок вместо прозы сцены.');
  }

  if (/^[{[]/.test(trimmed)) {
    return rejected('json-object', 'Нарратор вернул JSON вместо прозы сцены.');
  }

  if (/^(choices|варианты\s+действи[яй]|варианты)\s*:/i.test(trimmed)) {
    return rejected('inline-choices', 'Нарратор вернул варианты действий внутри прозы.');
  }

  if (/(scene-state\/debug metadata|scene-state|debug metadata)/i.test(trimmed)) {
    return rejected('debug-metadata', 'Нарратор вернул служебные debug/state данные вместо прозы.');
  }

  return { ok: true };
}

function rejected(
  reason: StoryNarratorOutputGuardrailReason,
  message: string,
): StoryNarratorOutputGuardrailResult {
  return { ok: false, reason, message };
}
````

Adjust regexes if needed to keep the tests conservative and readable.

- [x] **Step 3: Run GREEN classifier tests**

Run:

```text
npm exec -- vitest run tests/main/story/story-runtime-narrator-output-guardrails.test.ts
```

Expected: PASS.

## Task 2: Opt-In Provider Runner Validation Hook

**Files:**

- Modify: `src/main/runtime/conversation-runner.ts`
- Create or modify: `tests/main/runtime/conversation-runner.test.ts`

- [x] **Step 1: Find or create runner test file**

If `tests/main/runtime/conversation-runner.test.ts` exists, append the new coverage there. If it does not
exist, create it with focused in-memory mocks for `runProviderConversation`.

- [x] **Step 2: Write RED runner validation test**

Add a test proving the new validator runs after streaming but before completion persistence/event emission.

Expected test intent:

```ts
it('marks the assistant message as error when completed-content validation fails', async () => {
  const updateMessage = vi.fn(async (input) => messageRow({ ...input, status: input.status }));
  const emit = vi.fn();

  await expect(
    runProviderConversation({
      repositories: { messages: { updateMessage } },
      adapter: streamAdapter('{"choices":[]}'),
      runId: 'run-1',
      userMessage: messageRow({ id: 'user-1', role: 'user', content: 'Я стучу.' }),
      assistantMessage: messageRow({ id: 'assistant-1', role: 'assistant', status: 'streaming' }),
      providerInput: providerInput(),
      tokenizerRuntime: tokenizerRuntime(),
      tokenizerProfile: { kind: 'estimated' },
      emit,
      validateCompletedContent: () => ({
        code: 'unavailable',
        message: 'Нарратор вернул JSON вместо прозы сцены.',
      }),
    }),
  ).rejects.toMatchObject({ message: 'Нарратор вернул JSON вместо прозы сцены.' });

  expect(updateMessage).toHaveBeenCalledWith(
    expect.objectContaining({
      id: 'assistant-1',
      content: '{"choices":[]}',
      status: 'error',
      metadata: expect.objectContaining({
        runId: 'run-1',
        error: expect.objectContaining({
          code: 'unavailable',
          message: 'Нарратор вернул JSON вместо прозы сцены.',
        }),
      }),
    }),
  );
  expect(emit.mock.calls.map(([event]) => event.type)).toEqual(['started', 'delta', 'failed']);
});
```

The test should also prove the legacy path still completes when no validator is supplied:

```ts
expect(emit.mock.calls.map(([event]) => event.type)).toEqual(['started', 'delta', 'completed']);
```

Run:

```text
npm exec -- vitest run tests/main/runtime/conversation-runner.test.ts
```

Expected: FAIL because `validateCompletedContent` does not exist yet.

- [x] **Step 3: Implement optional validator hook**

In `src/main/runtime/conversation-runner.ts` add:

```ts
type CompletedContentValidationError = {
  readonly code: UserFacingErrorCode;
  readonly message: string;
  readonly fieldErrors?: readonly { readonly path: string; readonly message: string }[];
};

class ConversationContentValidationError extends Error {
  readonly userFacing: CompletedContentValidationError;

  constructor(userFacing: CompletedContentValidationError) {
    super(userFacing.message);
    this.name = 'ConversationContentValidationError';
    this.userFacing = userFacing;
  }
}
```

Extend `RunProviderConversationInput`:

```ts
readonly validateCompletedContent?: (
  content: string,
) => CompletedContentValidationError | null | undefined;
```

After provider streaming finishes and before token counting/update-as-complete:

```ts
const validationError = input.validateCompletedContent?.(content);

if (validationError !== undefined && validationError !== null) {
  throw new ConversationContentValidationError(validationError);
}
```

Update `conversationErrorToStreamError` so this error maps to its `userFacing` message instead of the generic
provider failure. Existing ProviderError behavior must stay unchanged.

- [x] **Step 4: Run GREEN runner tests**

Run:

```text
npm exec -- vitest run tests/main/runtime/conversation-runner.test.ts
```

Expected: PASS.

## Task 3: Story Narrator Guardrail Integration

**Files:**

- Modify: `src/main/story/story-runtime-narrator-response.ts`
- Modify: `tests/main/story/story-runtime-narrator-response.test.ts`
- Optionally modify: `tests/main/services/story-runtime-service.turn-memory.test.ts`

- [x] **Step 1: Write RED Story narrator integration tests**

Add tests to `tests/main/story/story-runtime-narrator-response.test.ts` for at least:

1. whitespace-only narrator output;
2. top-level choices JSON or fenced JSON output;
3. inline choices/debug metadata output.

Each test should call `createStoryNarratorResponse` with a fake streaming adapter and assert:

- the promise rejects with the guardrail message;
- the assistant message is saved with `status: 'error'`;
- `metadata.error.message` matches the guardrail message;
- emitted event types are `['started', 'delta', 'failed']` for non-empty bad output and `['started', 'failed']`
  for whitespace-only output;
- no `story.subjectiveProposals.status='skipped'` metadata is added after guardrail failure.

Expected assertion shape:

```ts
await expect(createStoryNarratorResponse(...)).rejects.toThrow(
  'Нарратор вернул JSON вместо прозы сцены.',
);

const messages = await fixture.backend.services.messages.listRecent({
  sessionId: project.defaultSession.id,
  limit: 10,
});
const assistant = messages.find((message) => message.role === 'assistant');

expect(assistant).toMatchObject({
  status: 'error',
  metadata: {
    error: {
      code: 'unavailable',
      message: 'Нарратор вернул JSON вместо прозы сцены.',
    },
    story: {
      mode: 'interactive-story',
      turnKind: 'narrator',
    },
  },
});
expect(assistant?.metadata.story.subjectiveProposals).toBeUndefined();
```

Run:

```text
npm exec -- vitest run tests/main/story/story-runtime-narrator-response.test.ts
```

Expected: FAIL because Story does not pass the validator yet.

- [x] **Step 2: Wire guardrail into Story narrator response**

In `src/main/story/story-runtime-narrator-response.ts`, import `validateStoryNarratorOutput` and pass
`validateCompletedContent` into `runProviderConversation`:

```ts
validateCompletedContent: (content) => {
  const validation = validateStoryNarratorOutput(content);

  if (validation.ok) {
    return null;
  }

  return {
    code: 'unavailable',
    message: validation.message,
  };
},
```

Do not alter Chat runtime, choice generation, agentic hidden JSON calls, character-agent hidden JSON calls or
subjective extraction prompts.

- [x] **Step 3: Prove memory extraction is skipped**

If the narrator-response tests do not already cover this, add a focused test in
`tests/main/services/story-runtime-service.turn-memory.test.ts` using a `memoryExtractionPolicy` mock and a
bad narrator response. Assert `afterAssistantCompletion` is not called.

Run:

```text
npm exec -- vitest run tests/main/story/story-runtime-narrator-response.test.ts tests/main/services/story-runtime-service.turn-memory.test.ts
```

Expected: PASS.

## Task 4: Documentation, Plan History And KB

**Files:**

- Modify: `00wiki/ai-interactive-story.md`
- Modify: `00plans/ai-interactive-story-rework-plan.md`
- Modify: `00plans/ai-interactive-story-rework-completed-slices.md`
- Modify: `00plans/story-runtime-narrator-output-guardrails-slice.md`

- [x] **Step 1: Update wiki runtime wording**

Extend the runtime narration paragraph with:

```text
Если provider возвращает пустой ответ, служебный JSON/code block, inline choices или debug/state metadata вместо прозы, narrator turn помечается как failed/error, а память и subjective extraction для такого ответа не запускаются.
```

- [x] **Step 2: Record implementation history**

Append a completed Stage J entry to `00plans/ai-interactive-story-rework-completed-slices.md` after the
runtime narrative quality first slice. Mention:

- pure narrator output guardrail classifier;
- opt-in runner validation hook;
- Story narrator integration before completed events;
- no Chat behavior, IPC, UI, provider routing, canon or memory persistence changes except skipping post-turn
  jobs for rejected output.

Update `00plans/ai-interactive-story-rework-plan.md` so this guardrail slice is complete and the next
recommended Stage J slice can focus on softer narrative quality signals or response retry UX.

- [x] **Step 3: Save KB note**

Use `kb_remember` with `project_id="infinity-chat"` after implementation. Record:

```text
Story narrator output guardrails live in story-runtime-narrator-output-guardrails.ts and are wired through
the optional runProviderConversation validateCompletedContent hook only from story-runtime-narrator-response.ts.
Bad narrator output is saved as an error assistant message and should not trigger memory extraction or
subjective proposal extraction.
```

## Task 5: Final Verification And Commit

**Files:**

- All files changed by Tasks 1-4.

- [x] **Step 1: Run focused tests**

Run:

```text
npm exec -- vitest run tests/main/story/story-runtime-narrator-output-guardrails.test.ts tests/main/runtime/conversation-runner.test.ts tests/main/story/story-runtime-narrator-response.test.ts tests/main/services/story-runtime-service.turn-memory.test.ts
```

Expected: PASS.

- [x] **Step 2: Run final gates**

Run:

```text
npm run test:story:runtime
npm exec -- prettier --check 00plans/story-runtime-narrator-output-guardrails-slice.md 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md 00wiki/ai-interactive-story.md src/main/runtime/conversation-runner.ts src/main/story/story-runtime-narrator-response.ts src/main/story/story-runtime-narrator-output-guardrails.ts tests/main/runtime/conversation-runner.test.ts tests/main/story/story-runtime-narrator-output-guardrails.test.ts tests/main/story/story-runtime-narrator-response.test.ts tests/main/services/story-runtime-service.turn-memory.test.ts --ignore-unknown
git diff --check
npm run audit:story-files
npm run typecheck
npm run lint
npm run test:story
npm run build
```

Expected: all commands PASS and `npm run audit:story-files` reports only `ok`.

- [x] **Step 3: Commit implementation**

Commit after verification:

```text
git add 00plans/story-runtime-narrator-output-guardrails-slice.md 00plans/ai-interactive-story-rework-plan.md 00plans/ai-interactive-story-rework-completed-slices.md 00wiki/ai-interactive-story.md src/main/runtime/conversation-runner.ts src/main/story/story-runtime-narrator-response.ts src/main/story/story-runtime-narrator-output-guardrails.ts tests/main/runtime/conversation-runner.test.ts tests/main/story/story-runtime-narrator-output-guardrails.test.ts tests/main/story/story-runtime-narrator-response.test.ts tests/main/services/story-runtime-service.turn-memory.test.ts
git commit -m "Guard Story narrator provider output"
```

## Subagent Split

- Worker A: Task 1 pure classifier and tests.
- Worker B: Task 2 optional runner validation hook and runner tests.
- Worker C: Task 3 Story narrator integration tests and wiring.
- Main agent: Task 4 docs/KB, final verification, final review and commit.
