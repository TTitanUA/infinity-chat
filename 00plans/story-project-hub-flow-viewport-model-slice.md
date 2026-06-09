# Story Project Hub Flow Viewport Model Slice Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split Story Hub flow viewport and group-size helpers out of `story-project-hub-flow-layout-model.ts` while preserving current map-model compatibility exports.

**Architecture:** Keep `story-project-hub-flow-layout-model.ts` as the public compatibility entrypoint for Story Hub flow layout imports. Move the React-free layer focus viewport calculation, group-node size extraction, numeric CSS-size fallback and canvas-number rounding into a small `story-project-hub-flow-viewport-model.ts` module. The new module must stay UI/window-free and import only types from the compatibility model.

**Tech Stack:** React Flow type aliases, TypeScript, Vitest Story UI lane.

---

## Task 1: Flow Viewport Helper Extraction

**Files:**

- Create: `src/features/story/story-project-hub-flow-viewport-model.ts`
- Create: `tests/app/story-project-hub-flow-viewport-model.test.ts`
- Modify: `src/features/story/story-project-hub-flow-layout-model.ts`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Write the failing focused test**

```ts
import {
  createStoryLayerFocusViewport,
  getStoryFlowGroupNodeSize,
  roundStoryCanvasNumber,
} from '@features/story/story-project-hub-flow-viewport-model';
```

- [x] **Step 2: Run RED**

Run: `npm test -- tests/app/story-project-hub-flow-viewport-model.test.ts`
Expected: FAIL because `story-project-hub-flow-viewport-model.ts` does not exist yet.

- [x] **Step 3: Extract viewport helpers**

Move `createStoryLayerFocusViewport`, `clampStoryLayerFocusZoom`, `getStoryFlowGroupNodeSize`, `getNumericCssSize` and `roundStoryCanvasNumber` from `story-project-hub-flow-layout-model.ts` into `story-project-hub-flow-viewport-model.ts`.

- [x] **Step 4: Preserve compatibility exports**

`story-project-hub-flow-layout-model.ts` should import internal helpers from the new module, re-export `createStoryLayerFocusViewport`, and keep all existing public imports from `story-project-hub-map-model.ts`, `StoryProjectHub.tsx` and tests working.

- [x] **Step 5: Run focused GREEN**

Run:

```text
npm test -- tests/app/story-project-hub-flow-viewport-model.test.ts tests/app/story-project-hub-flow-layout-model.test.ts tests/app/story-project-hub-map-model.test.ts
```

Expected: PASS.

- [x] **Step 6: Run slice verification**

Run:

```text
npm run test:story:ui
npm run audit:story-files
```

Expected: PASS, with `story-project-hub-flow-layout-model.ts` below the warning threshold and no new warning for the extracted viewport module.

- [x] **Step 7: Update docs, KB, and commit**

Update Story hotspot ownership notes, remember the new module boundary in KB with `project_id="infinity-chat"`, run final Story gates, then commit the slice.
