# Story Project Hub UI Slice Extraction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move Story Project Hub local dialogs, inspectors and sidebars out of `StoryProjectHub.tsx`.

**Architecture:** Keep Story Hub orchestration, React Flow renderers, IPC calls, extraction pipeline mutations and persistence in `StoryProjectHub.tsx`. Add a small UI barrel with focused files for extraction dialogs and sidebars/dialogs; exported state/prop types are the temporary UI contract until the next orchestration extraction.

**Tech Stack:** React, TypeScript, Vitest, Testing Library, existing Story Hub map model and shared UI components.

---

### Task 1: Story Hub UI Barrel And Components

**Files:**

- Create: `tests/app/story-project-hub-ui.test.tsx`
- Create: `src/features/story/story-project-hub-ui.ts`
- Create: `src/features/story/story-project-hub-relation-display.ts`
- Create: `src/features/story/story-project-hub-extraction-dialogs.tsx`
- Create: `src/features/story/story-project-hub-sidebars.tsx`
- Modify: `src/features/story/StoryProjectHub.tsx`
- Modify: `00docs/domain-architecture-and-test-scope.md`
- Modify: `00plans/domain-architecture-test-scope-foundation.md`

- [x] **Step 1: Write the failing smoke/render test**

Add `tests/app/story-project-hub-ui.test.tsx` that imports from `@features/story/story-project-hub-ui` and verifies:

- `StoryReadinessAuditDialog` renders done-state audit lines and close action;
- `StoryRelationsToolsSidebar` renders relation tool buttons and active relation display;
- `createRelationDeleteTarget` returns the same title/details contract used by the delete dialog;
- `CharacterExtractionDialog` renders candidate selection labels and fires selection callback.

The expected RED failure is a missing `@features/story/story-project-hub-ui` module.

- [x] **Step 2: Run test to verify RED**

Run:

```powershell
npm test -- tests/app/story-project-hub-ui.test.tsx
```

Expected: FAIL because the UI barrel does not exist.

- [x] **Step 3: Extract UI modules**

Create `src/features/story/story-project-hub-ui.ts` as a barrel that exports the public UI components, relation
display helper contract and types.

Create `src/features/story/story-project-hub-relation-display.ts` with:

- `createRelationDeleteTarget`;
- `RelationDeleteTarget`;
- relation display title/details helpers shared by relation sidebars.

Create `src/features/story/story-project-hub-extraction-dialogs.tsx` with:

- `CharacterExtractionDialog`;
- generic `ExtractionDialog`;
- exported types `CharacterExtractionProfile`, `CharacterExtractionPipelineState`.

Create `src/features/story/story-project-hub-sidebars.tsx` with:

- `StoryNodeInspector`;
- `StoryRelationsToolsSidebar`;
- `DeleteHubRelationDialog`;
- `StoryReadinessAuditDialog`;
- `StoryLayerToolsSidebar`;
- `createRelationDeleteTarget`;
- relation display helpers kept private except for `createRelationDeleteTarget`;
- exported types `StoryLayerActionStatus`, `RelationDeleteTarget`, `RelationExtractionProfile`,
  `RelationExtractionPipelineState`, `ReadinessAuditState`, `StoryHubLayer`, `StoryLayerSidebarMode`.

Use `styles` from `./StoryProjectHub.module.css`, existing shared UI components, Lucide icons and existing Story Hub model/tool types. Keep React Flow renderers (`StoryFlowGroupFrame`, `StoryFlowNodeCard`, `StoryFlowEdgeLine`) in `StoryProjectHub.tsx` for this stage.

- [x] **Step 4: Wire StoryProjectHub**

Modify `StoryProjectHub.tsx` to import moved components/types/helpers from `./story-project-hub-ui`. Remove the local component/type/helper definitions that were moved. Keep:

- `storyHubLayers`;
- `storyFlowNodeTypes` and `storyFlowEdgeTypes`;
- React Flow renderers;
- all handler functions and extraction orchestration;
- `createLowPrecisionRuntimeSettings`, `createCreativeRuntimeSettings`, session lookup helpers and JSON helpers.

- [x] **Step 5: Update architecture backlog**

Update `00docs/domain-architecture-and-test-scope.md` and `00plans/domain-architecture-test-scope-foundation.md` to mention:

- current `StoryProjectHub.tsx` line count after the UI extraction;
- completed Story Hub UI dialog/sidebar slice;
- next recommended Hub stage: generic non-relation layer extraction orchestration.

- [x] **Step 6: Run focused verification**

Run:

```powershell
npm test -- tests/app/story-project-hub-ui.test.tsx
npm test -- tests/app/project-screen.test.tsx
npm run test:story:ui
npm run typecheck
```

Expected: focused UI smoke test, project screen test, Story UI lane and typecheck pass.

- [x] **Step 7: Run full Story verification**

Run:

```powershell
npm run test:story
npm run lint
npm run build
npm run audit:story-files
npm exec prettier -- --check src/features/story/story-project-hub-ui.ts src/features/story/story-project-hub-extraction-dialogs.tsx src/features/story/story-project-hub-sidebars.tsx tests/app/story-project-hub-ui.test.tsx src/features/story/StoryProjectHub.tsx 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md 00plans/story-project-hub-ui-slice-extraction.md
git diff --check
```

Expected: all commands exit 0. `audit:story-files` may still report existing large Story files, but the command must exit 0.

- [x] **Step 8: Persist ownership**

Save a KB entry describing Story Hub UI slice ownership.

Final commit command:

```powershell
git add 00plans/story-project-hub-ui-slice-extraction.md 00docs/domain-architecture-and-test-scope.md 00plans/domain-architecture-test-scope-foundation.md src/features/story/story-project-hub-ui.ts src/features/story/story-project-hub-relation-display.ts src/features/story/story-project-hub-extraction-dialogs.tsx src/features/story/story-project-hub-sidebars.tsx tests/app/story-project-hub-ui.test.tsx src/features/story/StoryProjectHub.tsx
git commit -m "Extract Story hub UI slices"
```
