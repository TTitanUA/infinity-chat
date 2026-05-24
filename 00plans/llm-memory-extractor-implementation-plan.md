# LLM Memory Extractor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace production memory extraction by substring markers with a model-based extractor in the `memory.extract` worker, while keeping the old marker extractor only as a fallback.

**Architecture:** The worker resolves the same runtime chat model selection used by chat, sends recent complete user/assistant messages to a dedicated extraction prompt, validates the model's JSON response, and persists pending candidates. The extractor is isolated in `src/main/memory/llm-memory-candidate-extractor.ts`; `memory-extraction-worker.ts` remains responsible for job claiming, message loading, strictness filtering, and persistence.

**Tech Stack:** TypeScript, Vitest, existing `ProviderAdapterRegistry.streamChat`, Zod validation, Postgres repositories and background jobs.

---

## File Map

- Create `src/main/memory/llm-memory-candidate-extractor.ts`: prompt construction, streamed provider call, JSON repair/extraction, Zod validation, mapping to `CreateMemoryCandidateInput`.
- Modify `src/main/memory/memory-extraction-worker.ts`: resolve project/session/model, call LLM extractor first, fallback to marker extractors only when the LLM extractor is absent, fails, or returns no candidates.
- Modify `src/main/services/index.ts`: wire `createLlmMemoryCandidateExtractor({ adapterRegistry: providerAdapters })` into the extraction runner.
- Modify `tests/main/memory/memory-extraction-worker.test.ts`: prove worker persists candidates returned by injected async LLM extractor.
- Add `tests/main/memory/llm-memory-candidate-extractor.test.ts`: prove provider calls receive extraction prompt and model JSON becomes pending candidate inputs.

## Tasks

### Task 1: Worker Contract

- [ ] Add an async extractor type to `memory-extraction-worker.ts`:
  - input: recent messages, project/session scope, provider row, chat model row;
  - output: `Promise<readonly CreateMemoryCandidateInput[]>`.
- [ ] Write a failing worker test where a fake async extractor returns:
  - `content: "сегодня 24.05.2026"`;
  - `type: "fact"`;
  - `sourceMessageId` pointing at the user's natural-language message.
- [ ] Verify the test fails because `llmExtractor` is not supported yet.
- [ ] Implement minimal worker support:
  - load project and session from job scope;
  - resolve runtime chat model via `resolveRuntimeChatModel`;
  - call `llmExtractor.extract(...)`;
  - fallback to current `extractMemoryCandidatesFromMessages(...)` when no LLM candidates are produced.

### Task 2: LLM Extractor Module

- [ ] Add `llm-memory-candidate-extractor.test.ts` with a fake provider adapter that streams a JSON response:
  ```json
  {
    "candidates": [
      {
        "sourceMessageId": "message-user",
        "type": "fact",
        "content": "сегодня 24.05.2026",
        "confidence": 0.91
      }
    ]
  }
  ```
- [ ] Verify the test fails because the module does not exist.
- [ ] Implement `createLlmMemoryCandidateExtractor`:
  - build a system message requiring JSON only;
  - pass recent complete user/assistant messages as compact JSON;
  - collect streamed deltas;
  - parse fenced or plain JSON;
  - validate candidates with Zod;
  - drop candidates with unknown `sourceMessageId`;
  - map valid candidates to project-scoped pending candidate inputs with metadata `{ extractor: "llm-memory-v1", providerId, modelId, providerModelId }`.

### Task 3: Runtime Wiring

- [ ] Wire the extractor in `src/main/services/index.ts` using the existing provider adapter registry.
- [ ] Keep the marker extractor as fallback so mock-provider smoke tests and explicit `Запомни:` markers still work.
- [ ] Run targeted verification:
  - `npm test -- tests/main/memory/llm-memory-candidate-extractor.test.ts tests/main/memory/memory-extraction-worker.test.ts tests/main/memory/memory-candidate-extractor.test.ts`
  - `npm run typecheck`
  - `npm run lint`

### Task 4: Final Verification

- [ ] Run `npm test` if targeted checks pass.
- [ ] Run `npm run build`.
- [ ] Confirm the previous regex-based natural-language marker patch is not present.

