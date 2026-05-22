# Infinity Chat v1.1 Stage 4 Candidate Review Improvements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Follow TDD: write or update the failing test first, run it red, implement, then run it green.

**Goal:** make pending memory candidates safe and ergonomic to review: users can inspect provenance, filter the queue, edit candidate fields before approval, and reject with a reason.

**Architecture:** reuse the existing memory drawer and typed IPC contracts. The backend already accepts edited approve payloads (`content`, `type`, `priority`, `pinned`) and reject reasons, so Stage 4 should avoid adding IPC channels. Tighten candidate metadata mapping in the main service, add renderer-only review helpers, and expand the existing candidate details modal into a review form. Canonical memory still only changes after explicit user approval.

**Tech Stack:** Electron main process, React, TypeScript, typed IPC/Zod, TanStack Query, CSS Modules, shared UI primitives, Vitest, React Testing Library.

---

## Product Decisions

- Work stays in the current branch `v1.1-chat-memory`.
- Do not add a new IPC endpoint unless implementation discovers an actual blocker. Current contracts already support edited approvals and reject reasons.
- Candidate metadata exposed to the renderer is allow-listed. Keep only safe, user-reviewable fields: `extractor`, `marker`, `sourceRole`, and `rejectionReason`.
- Candidate provenance shows:
  - source type label;
  - source message id or source file id when present, otherwise a safe source label;
  - confidence label;
  - extractor name from sanitized metadata;
  - created time.
- Candidate filters are explicit controls for source, type, and confidence, plus text search. Text search also covers safe provenance fields.
- Row-level quick approve still approves unchanged content with default `priority: 0` and `pinned: false`.
- Editing before approval happens in the existing candidate details dialog, not in an inline row editor.
- Reject reason is optional, max 500 characters by the existing IPC schema.
- Pending candidate mutations disable row approve/reject/open actions and modal approve/reject buttons for that candidate.
- The UI must not render raw candidate metadata objects, local paths, storage keys, Qdrant ids, provider settings, tokens, hashes, or extracted normalized content.

## Current Baseline

- `src/shared/ipc/contracts.ts` already allows `memory:approveCandidate` with `content`, `type`, `priority`, and `pinned`.
- `src/shared/ipc/contracts.ts` already allows `memory:rejectCandidate` with optional `reason`.
- `src/main/db/repositories/memory.ts` already updates the candidate to `edited` when content or type changes before approval, inserts a canonical memory item, and stores reject reasons in candidate metadata/events.
- `src/main/services/memory-service.ts` already forwards approve/reject calls and indexes approved memory.
- `src/main/services/mappers.ts` already redacts some candidate metadata, but it is deny-list based and can still expose arbitrary non-denylisted internals such as `provider`.
- `src/features/memory/memory-review-model.ts` already filters candidates by content/type/scope/source/status labels but not explicit source/type/confidence controls or safe extractor/source id provenance.
- `src/features/memory/MemoryReviewDrawer.tsx` has candidate rows, quick approve/reject, and a read-only candidate details dialog.

## File Structure

- Modify: `src/main/services/mappers.ts`
  - Replace deny-list candidate metadata redaction with a narrow allow-list.
- Modify: `tests/main/services/memory-service.test.ts`
  - Cover sanitized candidate metadata and edited approve/reject payload forwarding.
- Modify: `src/features/memory/memory-review-model.ts`
  - Add candidate filter types, safe provenance helpers, extractor helper, and confidence filter labels.
- Modify: `src/features/memory/index.ts`
  - Export new model helpers/types.
- Modify: `tests/app/memory-review-model.test.ts`
  - Cover candidate source/type/confidence filters and provenance helpers.
- Modify: `src/features/memory/MemoryReviewDrawer.tsx`
  - Add candidate filter controls, provenance display, editable review dialog, reject reason form, and pending guards.
- Modify: `src/features/memory/MemoryReviewOverlay.module.css`
  - Add bounded candidate review/provenance/filter styles.
- Modify: `src/shared/i18n/resources.ts`
  - Add Russian labels for candidate filters, provenance, edited approval, and reject reason.
- Modify: `tests/app/memory-review-overlay.test.tsx`
  - Cover the candidate review UX and redaction behavior.
- Modify: `00plans/v1-1-stage-4-candidate-review-improvements-plan.md`
  - Keep checklist and verification notes current during execution.

## Task 1: Candidate Metadata Redaction And Service Contract Coverage

**Files:**

- Modify: `tests/main/services/memory-service.test.ts`
- Modify: `src/main/services/mappers.ts`
- Modify: `00plans/v1-1-stage-4-candidate-review-improvements-plan.md`

- [x] **Step 1: Add failing redaction test**

In `tests/main/services/memory-service.test.ts`, replace or extend the existing candidate metadata redaction test so it proves arbitrary non-allowlisted metadata is removed:

```ts
it('exposes only safe candidate metadata fields in listed candidate DTOs', async () => {
  const { memory, service } = createService();
  vi.mocked(memory.listCandidates).mockResolvedValue([
    memoryCandidate({
      metadata_json: {
        extractor: 'explicit-marker-v0',
        marker: 'Запомни',
        sourceRole: 'user',
        rejectionReason: 'Дубль',
        provider: 'internal-provider',
        apiKey: 'provider-secret',
        extractionKey: 'extractor:message-1:normalized',
        localPath: 'C:\\Users\\xttit\\vault\\secret.txt',
        normalizedContent: 'candidate content',
        qdrantPointId: 'point-1',
        nested: { token: 'nested-secret' },
      },
    }),
  ]);

  const result = await service.listCandidates({
    projectId: 'project-1',
    sessionId: 'session-1',
    status: 'pending',
  });

  expect(result[0]?.metadata).toEqual({
    extractor: 'explicit-marker-v0',
    marker: 'Запомни',
    sourceRole: 'user',
    rejectionReason: 'Дубль',
  });
  expect(JSON.stringify(result)).not.toContain('internal-provider');
  expect(JSON.stringify(result)).not.toContain('provider-secret');
  expect(JSON.stringify(result)).not.toContain('nested-secret');
  expect(JSON.stringify(result)).not.toContain('normalized');
  expect(JSON.stringify(result)).not.toContain('point-1');
});
```

- [x] **Step 2: Add service forwarding regression tests**

Add tests that document the already-supported contract:

```ts
it('approves a candidate with edited review fields', async () => {
  const candidate = memoryCandidate({ status: 'edited' });
  const item = memoryItem({
    id: 'approved-memory',
    content: 'Edited candidate content.',
    pinned: true,
    priority: 6,
    source_message_id: 'message-1',
    type: 'rule',
  });
  const { memory, service } = createService();
  vi.mocked(memory.approveCandidate).mockResolvedValue({
    candidate,
    memoryItem: item,
    events: [memoryEvent({ event_type: 'memory.candidate.approved' }), memoryEvent()],
  });

  await expect(
    service.approveCandidate({
      candidateId: candidate.id,
      content: 'Edited candidate content.',
      type: 'rule',
      priority: 6,
      pinned: true,
    }),
  ).resolves.toMatchObject({
    id: item.id,
    content: 'Edited candidate content.',
    pinned: true,
    priority: 6,
    type: 'rule',
  });

  expect(memory.approveCandidate).toHaveBeenCalledWith({
    candidateId: candidate.id,
    content: 'Edited candidate content.',
    type: 'rule',
    priority: 6,
    pinned: true,
  });
});

it('passes reject reasons to the repository', async () => {
  const rejected = memoryCandidate({
    status: 'rejected',
    metadata_json: { rejectionReason: 'Неактуально' },
  });
  const { memory, service } = createService();
  vi.mocked(memory.rejectCandidate).mockResolvedValue({
    candidate: rejected,
    event: memoryEvent({ event_type: 'memory.candidate.rejected' }),
  });

  await service.rejectCandidate({ candidateId: rejected.id, reason: 'Неактуально' });

  expect(memory.rejectCandidate).toHaveBeenCalledWith({
    candidateId: rejected.id,
    reason: 'Неактуально',
  });
});
```

- [x] **Step 3: Run red service tests**

Run:

```powershell
npm test -- tests/main/services/memory-service.test.ts
```

Expected: FAIL on the new metadata allow-list assertion because `provider` or other arbitrary metadata is still exposed. The approve/reject forwarding tests may already pass; keep them as contract regression coverage.

- [x] **Step 4: Implement allow-list metadata mapping**

In `src/main/services/mappers.ts`, replace deny-list redaction with a safe allow-list:

```ts
const publicMemoryCandidateMetadataKeys = new Set([
  'extractor',
  'marker',
  'rejectionreason',
  'sourcerole',
]);

function redactMemoryCandidateMetadata(value: JsonValue): JsonValue {
  if (!isJsonObject(value)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(value).filter(([key, entry]) => {
      const normalizedKey = key.replace(/[-_]/gu, '').toLocaleLowerCase('en-US');

      return publicMemoryCandidateMetadataKeys.has(normalizedKey) && isPublicMetadataScalar(entry);
    }),
  ) as JsonObject;
}

function isPublicMetadataScalar(value: JsonValue): boolean {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}
```

Keep `JsonObject` and `isJsonObject()` local helpers. Remove the old deny-list helpers if unused.

- [x] **Step 5: Run green service tests**

Run:

```powershell
npm test -- tests/main/services/memory-service.test.ts
```

Expected: PASS.

## Task 2: Candidate Review Model Helpers

**Files:**

- Modify: `tests/app/memory-review-model.test.ts`
- Modify: `src/features/memory/memory-review-model.ts`
- Modify: `src/features/memory/index.ts`
- Modify: `00plans/v1-1-stage-4-candidate-review-improvements-plan.md`

- [x] **Step 1: Add failing model tests for candidate filters**

Update imports from `@features/memory` to include:

```ts
  buildCandidateProvenance,
  describeCandidateConfidenceFilter,
  filterMemoryCandidatesForReview,
  getCandidateExtractorName,
  type CandidateReviewFilters,
```

Add tests:

```ts
it('filters candidates by explicit source, type, confidence, and safe provenance search', () => {
  const candidates = [
    candidate({
      id: 'message-high',
      confidence: 0.91,
      sourceMessageId: 'message-42',
      sourceType: 'message',
      type: 'preference',
      metadata: { extractor: 'explicit-marker-v0' },
    }),
    candidate({
      id: 'file-low',
      confidence: 0.31,
      sourceFileId: 'file-7',
      sourceType: 'file',
      type: 'fact',
      metadata: { extractor: 'file-candidate-v0' },
    }),
    candidate({
      id: 'summary-unknown',
      confidence: null,
      sourceType: 'summary',
      type: 'session-state',
      metadata: {},
    }),
  ];

  const filters: CandidateReviewFilters = {
    confidence: 'high',
    query: 'marker',
    sourceType: 'message',
    type: 'preference',
  };

  expect(filterMemoryCandidatesForReview(candidates, filters).map((item) => item.id)).toEqual([
    'message-high',
  ]);
  expect(
    filterMemoryCandidatesForReview(candidates, {
      confidence: 'low',
      query: 'file-7',
      sourceType: 'all',
      type: 'all',
    }).map((item) => item.id),
  ).toEqual(['file-low']);
  expect(
    filterMemoryCandidatesForReview(candidates, {
      confidence: 'unknown',
      query: '',
      sourceType: 'summary',
      type: 'all',
    }).map((item) => item.id),
  ).toEqual(['summary-unknown']);
});
```

The first query uses `marker` because the Russian source label for message candidates includes `Из сообщения`, while the extractor is `explicit-marker-v0`; this proves safe extractor provenance participates in text search.

- [x] **Step 2: Add failing model tests for provenance helpers**

Add:

```ts
it('builds safe candidate provenance without raw metadata objects', () => {
  const provenance = buildCandidateProvenance(
    candidate({
      confidence: 0.82,
      createdAt: '2026-05-20T08:01:00.000Z',
      sourceMessageId: 'message-42',
      sourceType: 'message',
      metadata: {
        extractor: 'explicit-marker-v0',
        localPath: 'F:\\secret\\notes.md',
        qdrantPointId: 'point-secret',
      },
    }),
  );

  expect(provenance).toEqual({
    confidence: '82%',
    createdAt: '2026-05-20T08:01:00.000Z',
    extractor: 'explicit-marker-v0',
    source: 'Из сообщения',
    sourceRef: 'message-42',
  });
  expect(getCandidateExtractorName(candidate({ metadata: { extractor: 'local-mock-v0' } }))).toBe(
    'local-mock-v0',
  );
  expect(describeCandidateConfidenceFilter('unknown')).toBe('Без оценки');
  expect(JSON.stringify(provenance)).not.toContain('F:\\secret\\notes.md');
  expect(JSON.stringify(provenance)).not.toContain('point-secret');
});
```

- [x] **Step 3: Run red model tests**

Run:

```powershell
npm test -- tests/app/memory-review-model.test.ts
```

Expected: FAIL because `CandidateReviewFilters`, provenance helpers, and explicit confidence/source filtering do not exist yet.

- [x] **Step 4: Implement candidate review helpers**

In `src/features/memory/memory-review-model.ts`, add:

```ts
export type CandidateConfidenceFilter = 'all' | 'high' | 'medium' | 'low' | 'unknown';
export type CandidateSourceFilter = 'all' | MemoryCandidate['sourceType'];
export type CandidateTypeFilter = 'all' | MemoryType;

export type CandidateReviewFilters = {
  readonly confidence: CandidateConfidenceFilter;
  readonly query: string;
  readonly sourceType: CandidateSourceFilter;
  readonly type: CandidateTypeFilter;
};

export type CandidateProvenance = {
  readonly confidence: string | null;
  readonly createdAt: string;
  readonly extractor: string | null;
  readonly source: string;
  readonly sourceRef: string;
};
```

Update `filterMemoryCandidatesForReview()` so it accepts either the existing string query or the new object form:

```ts
export function filterMemoryCandidatesForReview(
  candidates: readonly MemoryCandidate[],
  filtersOrQuery: CandidateReviewFilters | string,
): MemoryCandidate[] {
  const filters =
    typeof filtersOrQuery === 'string'
      ? { confidence: 'all', query: filtersOrQuery, sourceType: 'all', type: 'all' }
      : filtersOrQuery;

  const normalizedQuery = normalizeSearch(filters.query);

  return candidates.filter((candidate) => {
    if (filters.sourceType !== 'all' && candidate.sourceType !== filters.sourceType) {
      return false;
    }

    if (filters.type !== 'all' && candidate.type !== filters.type) {
      return false;
    }

    if (!matchesCandidateConfidenceFilter(candidate.confidence, filters.confidence)) {
      return false;
    }

    if (normalizedQuery.length === 0) {
      return true;
    }

    return normalizeSearch(buildCandidateSearchText(candidate)).includes(normalizedQuery);
  });
}
```

Add private helpers for `matchesCandidateConfidenceFilter()`, `buildCandidateSearchText()`, and safe metadata scalar extraction. Use thresholds:

```ts
high: confidence >= 0.8;
medium: confidence >= 0.5 && confidence < 0.8;
low: confidence < 0.5;
unknown: confidence === null;
```

Add exported helpers:

```ts
export function getCandidateExtractorName(candidate: MemoryCandidate): string | null;
export function buildCandidateProvenance(candidate: MemoryCandidate): CandidateProvenance;
export function describeCandidateConfidenceFilter(filter: CandidateConfidenceFilter): string;
```

`buildCandidateProvenance()` should return `sourceRef` as `sourceMessageId`, `sourceFileId`, or `buildMemorySourceLabel(candidate)` if no id exists.

- [x] **Step 5: Export helpers**

Ensure `src/features/memory/index.ts` exports the new helper functions/types. If the file already exports `*` from `memory-review-model`, confirm no change is needed.

- [x] **Step 6: Run green model tests**

Run:

```powershell
npm test -- tests/app/memory-review-model.test.ts
```

Expected: PASS.

## Task 3: Candidate Review Drawer UX

**Files:**

- Modify: `tests/app/memory-review-overlay.test.tsx`
- Modify: `src/features/memory/MemoryReviewDrawer.tsx`
- Modify: `src/features/memory/MemoryReviewOverlay.module.css`
- Modify: `src/shared/i18n/resources.ts`
- Modify: `00plans/v1-1-stage-4-candidate-review-improvements-plan.md`

- [x] **Step 1: Add failing component tests for filters and provenance**

Add tests proving:

```ts
it('filters candidates by source, type, confidence, and extractor search', async () => {
  installInfinityMock({
    candidates: [
      candidate({
        id: 'message-high',
        content: 'Любит короткие ответы.',
        confidence: 0.91,
        sourceMessageId: 'message-42',
        sourceType: 'message',
        type: 'preference',
        metadata: { extractor: 'explicit-marker-v0' },
      }),
      candidate({
        id: 'file-low',
        content: 'Файл содержит справку по API.',
        confidence: 0.31,
        sourceFileId: 'file-7',
        sourceType: 'file',
        type: 'fact',
        metadata: { extractor: 'file-candidate-v0' },
      }),
    ],
  });
  renderDrawer();

  fireEvent.click(await screen.findByRole('tab', { name: 'Кандидаты' }));
  fireEvent.change(await screen.findByLabelText('Источник кандидата'), {
    target: { value: 'message' },
  });
  fireEvent.change(screen.getByLabelText('Тип кандидата'), {
    target: { value: 'preference' },
  });
  fireEvent.change(screen.getByLabelText('Уверенность кандидата'), {
    target: { value: 'high' },
  });
  fireEvent.change(screen.getByLabelText('Поиск кандидатов'), {
    target: { value: 'marker' },
  });

  expect(await screen.findByText('Любит короткие ответы.')).toBeInTheDocument();
  expect(screen.getByText('message-42')).toBeInTheDocument();
  expect(screen.getByText('explicit-marker-v0')).toBeInTheDocument();
  expect(screen.queryByText('Файл содержит справку по API.')).not.toBeInTheDocument();
});
```

- [x] **Step 2: Add failing component test for edited approval**

Add:

```ts
it('approves an edited candidate from the review dialog', async () => {
  installInfinityMock({
    candidates: [
      candidate({
        id: 'candidate-edit',
        content: 'Черновик кандидата.',
        type: 'fact',
        metadata: { extractor: 'explicit-marker-v0' },
      }),
    ],
  });
  renderDrawer();

  fireEvent.click(await screen.findByRole('tab', { name: 'Кандидаты' }));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Открыть кандидата: Черновик кандидата.' }),
  );

  fireEvent.change(await screen.findByLabelText('Текст кандидата'), {
    target: { value: 'Отредактированная память.' },
  });
  fireEvent.change(screen.getByLabelText('Тип кандидата'), { target: { value: 'rule' } });
  fireEvent.change(screen.getByLabelText('Приоритет кандидата'), { target: { value: '5' } });
  fireEvent.click(screen.getByLabelText('Закрепить после подтверждения'));
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить с правками' }));

  await waitFor(() => {
    expect(window.infinity.memory.approveCandidate).toHaveBeenCalledWith({
      candidateId: 'candidate-edit',
      content: 'Отредактированная память.',
      type: 'rule',
      priority: 5,
      pinned: true,
    });
  });
});
```

- [x] **Step 3: Add failing component test for reject reason and pending guards**

Add:

```ts
it('rejects with a reason and disables conflicting candidate actions while pending', async () => {
  const rejection = createDeferred<MemoryCandidate>();
  installInfinityMock({ candidates: [candidate({ id: 'candidate-reject' })] });
  vi.mocked(window.infinity.memory.rejectCandidate).mockReturnValue(rejection.promise);
  renderDrawer();

  fireEvent.click(await screen.findByRole('tab', { name: 'Кандидаты' }));
  const row = await screen.findByText('Любит структурированные списки.');
  const candidateRow = row.closest('li');
  expect(candidateRow).not.toBeNull();

  fireEvent.click(
    within(candidateRow as HTMLElement).getByRole('button', {
      name: 'Открыть кандидата: Любит структурированные списки.',
    }),
  );
  fireEvent.change(await screen.findByLabelText('Причина отклонения'), {
    target: { value: 'Устарело после уточнения.' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Отклонить с причиной' }));

  await waitFor(() => {
    expect(window.infinity.memory.rejectCandidate).toHaveBeenCalledWith({
      candidateId: 'candidate-reject',
      reason: 'Устарело после уточнения.',
    });
  });
  expect(
    within(candidateRow as HTMLElement).getByRole('button', { name: 'Подтвердить' }),
  ).toBeDisabled();
  expect(
    within(candidateRow as HTMLElement).getByRole('button', { name: 'Отклонить' }),
  ).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Подтвердить с правками' })).toBeDisabled();

  rejection.resolve(candidate({ id: 'candidate-reject', status: 'rejected' }));
});
```

- [x] **Step 4: Add failing component test for metadata redaction**

Extend the existing internal-field test or add:

```ts
it('does not render unsafe candidate metadata in provenance or review dialog', async () => {
  installInfinityMock({
    candidates: [
      candidate({
        content: 'Безопасный кандидат.',
        metadata: {
          extractor: 'explicit-marker-v0',
          provider: 'internal-provider',
          localPath: localPathSentinel,
          qdrantPointId: 'point-secret',
          normalizedContent: 'safe candidate',
        },
      }),
    ],
  });
  renderDrawer();

  fireEvent.click(await screen.findByRole('tab', { name: 'Кандидаты' }));
  expect(await screen.findByText('explicit-marker-v0')).toBeInTheDocument();
  expect(screen.queryByText('internal-provider')).not.toBeInTheDocument();
  expect(screen.queryByText(localPathSentinel)).not.toBeInTheDocument();
  expect(screen.queryByText('point-secret')).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Открыть кандидата: Безопасный кандидат.' }));
  expect(
    await screen.findByRole('dialog', { name: 'Проверка кандидата памяти' }),
  ).toBeInTheDocument();
  expect(screen.queryByText('internal-provider')).not.toBeInTheDocument();
  expect(screen.queryByText(localPathSentinel)).not.toBeInTheDocument();
  expect(screen.queryByText('point-secret')).not.toBeInTheDocument();
});
```

- [x] **Step 5: Run red component tests**

Run:

```powershell
npm test -- tests/app/memory-review-overlay.test.tsx
```

Expected: FAIL because candidate filter controls, editable review dialog, reject reason UI, and provenance rendering are not implemented yet.

- [x] **Step 6: Implement candidate filter state and controls**

In `MemoryReviewDrawer.tsx`:

- import `buildCandidateProvenance`, `describeCandidateConfidenceFilter`, `getCandidateExtractorName`, and candidate filter types;
- add state:

```ts
const [candidateSourceFilter, setCandidateSourceFilter] = useState<CandidateSourceFilter>('all');
const [candidateTypeFilter, setCandidateTypeFilter] = useState<CandidateTypeFilter>('all');
const [candidateConfidenceFilter, setCandidateConfidenceFilter] =
  useState<CandidateConfidenceFilter>('all');
```

- derive candidates with the object form:

```ts
const candidates = useMemo(
  () =>
    filterMemoryCandidatesForReview(candidatesQuery.data ?? [], {
      confidence: candidateConfidenceFilter,
      query: debouncedCandidateQuery,
      sourceType: candidateSourceFilter,
      type: candidateTypeFilter,
    }),
  [
    candidateConfidenceFilter,
    candidateSourceFilter,
    candidateTypeFilter,
    candidatesQuery.data,
    debouncedCandidateQuery,
  ],
);
```

- pass filter values/handlers into `CandidateList`.
- render three select controls below the candidate search:

```tsx
<label className={styles.field}>
  <span>{t('memory.candidates.filters.source')}</span>
  <select aria-label={t('memory.candidates.filters.source')} ... />
</label>
```

Use menu labels from i18n and existing model labels.

- [x] **Step 7: Implement provenance row rendering**

In `CandidateList`, compute:

```ts
const provenance = buildCandidateProvenance(candidate);
const extractor = getCandidateExtractorName(candidate);
```

Render safe provenance only:

```tsx
<span className={styles.meta}>
  <span>{describeMemoryScope(candidate.scopeType)}</span>
  <span>{describeMemoryType(candidate.type)}</span>
  <span>{provenance.source}</span>
  <span>{provenance.sourceRef}</span>
  {provenance.confidence === null ? null : (
    <span>{t('memory.confidence', { value: provenance.confidence })}</span>
  )}
  {extractor === null ? null : <span>{extractor}</span>}
</span>
```

Set the candidate row open button `disabled={isCandidatePending}` so pending mutations block opening the review dialog.

- [x] **Step 8: Replace read-only details dialog with review form**

Rename `CandidateDetailsDialog` to `CandidateReviewDialog` and give it props:

```ts
readonly candidate: MemoryCandidate;
readonly isPending: boolean;
readonly onApprove: (input: {
  readonly candidateId: string;
  readonly content: string;
  readonly pinned: boolean;
  readonly priority: number;
  readonly type: MemoryType;
}) => void;
readonly onReject: (input: { readonly candidateId: string; readonly reason?: string }) => void;
```

Inside the dialog, use local draft state:

```ts
const [content, setContent] = useState(candidate.content);
const [type, setType] = useState<MemoryType>(candidate.type);
const [priority, setPriority] = useState('0');
const [pinned, setPinned] = useState(false);
const [rejectReason, setRejectReason] = useState('');
```

Approval handler:

```ts
const trimmedContent = content.trim();
if (trimmedContent.length === 0 || isPending) {
  return;
}
onApprove({
  candidateId: candidate.id,
  content: trimmedContent,
  pinned,
  priority: toPriority(priority),
  type,
});
```

Reject handler:

```ts
const reason = rejectReason.trim();
onReject({
  candidateId: candidate.id,
  ...(reason.length > 0 ? { reason } : {}),
});
```

Disable text/type/priority/pinned/reason fields while `isPending` is true.

- [x] **Step 9: Wire mutations to close the review dialog**

Update `approveMutation` and `rejectMutation` `onSuccess` handlers to:

```ts
setSelectedCandidate((current) =>
  current !== null && current.id === input.candidateId ? null : current,
);
```

Keep the existing query invalidation and pending-id cleanup.

- [x] **Step 10: Add styles and labels**

In `MemoryReviewOverlay.module.css`, add focused styles:

```css
.candidateFilters {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.provenanceGrid {
  display: grid;
  min-width: 0;
  gap: 8px;
}

.provenanceItem {
  display: grid;
  min-width: 0;
  gap: 3px;
  border-radius: var(--radius-sm);
  padding: 8px;
  background: var(--color-surface-muted);
}

.provenanceItem span:first-child {
  color: var(--color-text-muted);
  font-size: 12px;
}

.provenanceItem span:last-child {
  overflow-wrap: anywhere;
  color: var(--color-text);
  font-size: 13px;
}
```

In the existing mobile media query:

```css
.candidateFilters {
  grid-template-columns: minmax(0, 1fr);
}
```

In `src/shared/i18n/resources.ts`, add labels under `memory`:

```ts
candidates: {
  filters: {
    source: 'Источник кандидата',
    type: 'Тип кандидата',
    confidence: 'Уверенность кандидата',
    allSources: 'Все источники',
    allTypes: 'Все типы',
  },
  reviewTitle: 'Проверка кандидата памяти',
  content: 'Текст кандидата',
  priority: 'Приоритет кандидата',
  pinOnApprove: 'Закрепить после подтверждения',
  rejectReason: 'Причина отклонения',
  approveEdited: 'Подтвердить с правками',
  rejectWithReason: 'Отклонить с причиной',
  provenance: {
    title: 'Происхождение',
    source: 'Источник',
    sourceRef: 'Ссылка источника',
    confidence: 'Уверенность',
    extractor: 'Extractor',
    createdAt: 'Создан',
    unknown: 'Нет данных',
  },
},
```

If a `memory.candidates` object already exists, merge into it instead of replacing siblings.

- [x] **Step 11: Run green component tests**

Run:

```powershell
npm test -- tests/app/memory-review-overlay.test.tsx
```

Expected: PASS.

## Task 4: Targeted Verification, Project Verification, And Commit

**Files:**

- Modify: `00plans/v1-1-stage-4-candidate-review-improvements-plan.md`

- [x] **Step 1: Run targeted Stage 4 verification**

Run:

```powershell
npm test -- tests/app/memory-review-overlay.test.tsx tests/app/memory-review-model.test.ts tests/main/services/memory-service.test.ts
```

Expected: all listed tests pass.

- [x] **Step 2: Run IPC regression tests**

Run:

```powershell
npm test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts
```

Expected: PASS. This verifies Stage 4 did not require new IPC channels or break the typed bridge.

- [x] **Step 3: Run project-required verification**

Run:

```powershell
npm run typecheck
npm run lint
npm run test
npm run build
git diff --check
```

Expected: all commands exit with code 0 and `git diff --check` prints nothing.

- [x] **Step 4: Inspect final diff**

Run:

```powershell
git diff -- 00plans/v1-1-stage-4-candidate-review-improvements-plan.md src/main/services/mappers.ts src/features/memory/memory-review-model.ts src/features/memory/index.ts src/features/memory/MemoryReviewDrawer.tsx src/features/memory/MemoryReviewOverlay.module.css src/shared/i18n/resources.ts tests/main/services/memory-service.test.ts tests/app/memory-review-model.test.ts tests/app/memory-review-overlay.test.tsx
```

Expected: diff is limited to candidate review improvements, safe metadata mapping, tests, labels, styles, and this plan.

- [x] **Step 5: Commit**

After verification passes, stage and commit the Stage 4 changes in the current branch:

```powershell
git status --short
git add 00plans/v1-1-stage-4-candidate-review-improvements-plan.md src/main/services/mappers.ts src/features/memory/memory-review-model.ts src/features/memory/index.ts src/features/memory/MemoryReviewDrawer.tsx src/features/memory/MemoryReviewOverlay.module.css src/shared/i18n/resources.ts tests/main/services/memory-service.test.ts tests/app/memory-review-model.test.ts tests/app/memory-review-overlay.test.tsx
git commit -m "feat: improve memory candidate review"
```

## Acceptance Checklist

- [x] User can approve an edited candidate into canonical memory.
- [x] Edited approval can change candidate content.
- [x] Edited approval can change candidate type.
- [x] Edited approval can set canonical memory priority.
- [x] Edited approval can pin canonical memory.
- [x] User can reject a candidate with a reason.
- [x] Candidate provenance shows source type.
- [x] Candidate provenance shows source message id, source file id, or a safe fallback label.
- [x] Candidate provenance shows confidence.
- [x] Candidate provenance shows extractor name when available.
- [x] Candidate provenance shows created time.
- [x] Candidate search covers content, type, status, source label, source ids, confidence label, and extractor.
- [x] Candidate explicit filters cover source/type/confidence.
- [x] UI never renders raw/internal candidate metadata.
- [x] Service mapper does not expose arbitrary candidate metadata to renderer DTOs.
- [x] Service mapper does not expose arbitrary canonical memory metadata through approve/list DTOs.
- [x] Pending candidate mutations disable conflicting row actions.
- [x] No new IPC channel is added.
- [x] Existing memory records, context debug, events, create/edit/delete/pin, extraction, and Escape behavior keep passing tests.

## Not In This Stage

- Automatic canonical memory writes.
- Full message/file preview by source id.
- New backend candidate update endpoint.
- Bulk candidate actions.
- Candidate deduplication UI.
- App Settings memory tab controls.
- File-scoped memory creation from ingestion.
- End-to-end Playwright Electron smoke.

## Critical Analysis

- The rough plan mentions "editing candidate content/type/priority/pinned before approval"; the existing backend already supports that at approval time. Adding a separate candidate-update endpoint would increase surface area without adding user value, so this plan uses edited approval payloads.
- The rough plan says "source message id or safe source label." Showing raw message content would be more helpful but unsafe and out of scope without a dedicated safe preview endpoint. This plan shows ids or safe labels only.
- Candidate metadata is currently deny-list redacted. That is brittle because future extractors can invent new internal keys. Stage 4 should move candidate metadata DTOs to an allow-list.
- The candidate review dialog will add local UI state, but canonical candidate/memory data remains backend-owned through TanStack Query and typed IPC.
- The UI tests should assert non-rendering of sentinel unsafe strings because DTO redaction and component discipline are both needed.

## Verification Notes

- Task 1 red check: `npm test -- tests/main/services/memory-service.test.ts` failed as expected with 1 failing test, `exposes only safe candidate metadata fields in listed candidate DTOs`, because `provider` and an empty `nested` object were still exposed by deny-list metadata redaction.
- Task 1 green check: `npm test -- tests/main/services/memory-service.test.ts` passed with 16 tests passing.
- Task 2 red check: `npm test -- tests/app/memory-review-model.test.ts` failed as expected with 2 failing tests: object candidate filters still used the old string-query path, and `buildCandidateProvenance` was not implemented/exported.
- Task 2 green check: `npm test -- tests/app/memory-review-model.test.ts` passed with 14 tests passing.
- Task 2 typecheck follow-up: `npm run typecheck` reproduced reviewer finding `TS2345` in `memory-review-model.ts` because the string-query fallback widened literal filter values. After preserving `CandidateReviewFilters` literal types and tightening candidate search text filtering, `npm run typecheck` passed and `npm test -- tests/app/memory-review-model.test.ts` passed with 14 tests passing.
- Task 3 red check: `npm test -- tests/app/memory-review-overlay.test.tsx` failed as expected with 4 failing tests because candidate source/type/confidence controls, editable review fields, reject reason UI, and extractor provenance were not rendered yet.
- Task 3 green check: `npm test -- tests/app/memory-review-overlay.test.tsx` passed with 38 tests passing after adding candidate filters, safe provenance display, editable approval, reject reason handling, and pending guards.
- Task 3 focused verification: after formatting scoped files, `npm test -- tests/app/memory-review-overlay.test.tsx`, `npm run typecheck`, and `git diff --check` all exited with code 0.
- Task 3 spec-review fix: split the combined candidate filter/provenance component test into independent source-only, type-only, confidence-bucket-only, and extractor-search-only tests so each filter/search path has its own negative candidate. `npm test -- tests/app/memory-review-overlay.test.tsx` passed with 41 tests passing, and `npm run typecheck` passed.
- Task 4 targeted verification: `npm test -- tests/app/memory-review-overlay.test.tsx tests/app/memory-review-model.test.ts tests/main/services/memory-service.test.ts` passed with 3 files and 71 tests.
- Task 4 IPC regression: `npm test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts` passed with 3 files and 62 tests.
- Task 4 project verification: `npm run typecheck`, `npm run lint`, `npm run test` (98 files, 713 tests), `npm run build`, and `git diff --check` all exited with code 0.
- Task 4 final diff inspection: `git diff -- 00plans/v1-1-stage-4-candidate-review-improvements-plan.md src/main/services/mappers.ts src/features/memory/memory-review-model.ts src/features/memory/index.ts src/features/memory/MemoryReviewDrawer.tsx src/features/memory/MemoryReviewOverlay.module.css src/shared/i18n/resources.ts tests/main/services/memory-service.test.ts tests/app/memory-review-model.test.ts tests/app/memory-review-overlay.test.tsx` showed only the stage-plan verification/acceptance updates after task commits.
- Task 4 commit: final stage-plan verification notes and acceptance checklist are committed after successful verification.
- Final Stage 4 review red check: `npm test -- tests/main/services/memory-service.test.ts` failed as expected with 2 failing tests, `redacts unsafe metadata from approved candidate memory item DTOs` and `redacts unsafe metadata from existing project memory item DTOs`, because canonical `mapMemoryItem()` exposed raw `metadata_json`.
- Final Stage 4 review fix: `mapMemoryItem()` now uses the same public memory metadata allow-list as `mapMemoryCandidate()` (`extractor`, `marker`, `sourceRole`, `rejectionReason`; scalar values only). Repository storage remains unchanged so existing rows are protected at the service DTO boundary without data migration or new IPC.
- Final Stage 4 review green checks: `npm test -- tests/main/services/memory-service.test.ts` passed with 18 tests passing; `npm run typecheck` exited with code 0.
- Final post-fix Stage 4 verification: reran `npm test -- tests/app/memory-review-overlay.test.tsx tests/app/memory-review-model.test.ts tests/main/services/memory-service.test.ts` (3 files, 73 tests), `npm test -- tests/shared/ipc-contracts.test.ts tests/preload/domain-api.test.ts tests/main/ipc/register-ipc-handlers.test.ts` (3 files, 62 tests), `npm run typecheck`, `npm run lint`, `npm run test` (98 files, 715 tests), `npm run build`, and `git diff --check`; all exited with code 0.

## Self-Review Notes

- Spec coverage: this plan covers Stage 4 work items: edited approval, provenance, reject reason, source/type/confidence filtering, metadata redaction in service mappers, and pending action disabling.
- Placeholder scan: tasks name exact files, test snippets, implementation snippets, commands, and expected outcomes.
- Type consistency: edited approval uses the existing `memory:approveCandidate` contract; reject reason uses existing `memory:rejectCandidate`; candidate filters use existing candidate DTO fields.
- Scope risk: no new backend source-preview endpoint means provenance displays ids/labels rather than message/file content. That is intentional for privacy and matches the rough plan's safe-source wording.
