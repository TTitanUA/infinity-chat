# Story Scene Checkpoint Summaries

Status: design draft approved for implementation planning.
Updated: 2026-06-13.

## Problem

Scene completion currently builds `sceneSummary` from recent raw messages. That is fragile for prose-heavy
interactive-story sessions: even 6 turns can exceed the review text limit, and a normal scene may have 30+
turns. A final completion pass should not depend on loading the full scene transcript or slicing a long raw
tail.

The scene runtime also allows regenerating the latest AI narrator response. Any summary checkpoint must avoid
capturing text that the user can still physically replace.

## Goals

- Summarize long scenes incrementally in the background.
- Use small checkpoints of 2-3 closed turns, defaulting to 2 turns for reliability with prose-heavy replies.
- Keep checkpoints traceable to exact message ranges so they can be audited or rebuilt.
- Surface checkpoint summaries in the scene UI so the user can inspect and correct LLM mistakes while the scene
  is still running.
- Build final scene completion summary from checkpoint summaries, the immutable final tail, and structured
  scene extracts.
- Preserve structured memory, story events, state deltas and subjective proposals as more precise sources than
  prose summary.
- Do not block scene play on checkpoint generation.

## Non-Goals

- Do not replace structured extraction with summaries.
- Do not make checkpoint summaries canon automatically.
- Do not introduce a global rolling scene summary as the only source of truth.
- Do not summarize mutable narrator replies that can still be regenerated.

## Existing Base

The database already has `summaries` rows with:

- `kind`: `session`, `range`, or `project`;
- `range_start_message_id`;
- `range_end_message_id`;
- `metadata_json`.

The current chat summary refresh flow uses active `kind = session` summaries. Story checkpoint summaries should
use `kind = range` and metadata markers instead of replacing the active session summary.

## Closed Turn Rule

A turn is `player action -> narrator response`.

For checkpointing, a turn is closed only when its narrator response can no longer be changed by the current UI
flow.

Current rule:

- the latest completed narrator response is mutable while it is the last AI response in the scene;
- once a later completed player action exists, the previous narrator response is sealed;
- when the user finishes the scene, the completion flow may seal the final narrator response by moving the scene
  into read-only completion flow.

Checkpoint jobs must only include sealed turns. During normal play, this means the checkpoint range should end
before the current mutable tail. At completion time, the final tail can be summarized after the scene is locked
for completion, or the completion review should show that the final summary is still pending.

If future UX adds editing/regeneration of older user or narrator messages, the sealing rule must be updated
before checkpointing can include those ranges.

## Checkpoint Trigger

After each completed player action or narrator response, the runtime checks whether there are at least 2 sealed
turns after the latest story checkpoint.

Default threshold:

- 2 sealed turns.

Optional fallback:

- 3 sealed turns only when the two-turn range is very short and under a token/character floor.

The system should enqueue at most one pending checkpoint job per scene/range. If a job already exists for the
same range, it should not enqueue a duplicate.

## Checkpoint Storage

Each checkpoint is stored as:

- `summaries.kind = 'range'`;
- `project_id = scene project`;
- `session_id = scene id`;
- `range_start_message_id = first message in checkpoint`;
- `range_end_message_id = last sealed narrator response in checkpoint`;
- `content = compact structured checkpoint text`;
- `metadata_json.domain = 'story-scene-checkpoint'`.

Metadata should include:

- `formatVersion`;
- `sceneId`;
- `turnStart`;
- `turnEnd`;
- `messageStartId`;
- `messageEndId`;
- `sealed: true`;
- `source: 'background' | 'completion'`;
- `reviewStatus: 'pending' | 'edited' | 'approved' | 'excluded' | 'error'`;
- `editedByUser: boolean`;
- `excludedFromCompletion: boolean`;
- optional `regenerationInstructions`;
- optional `memoryExtractComparison`.

## Checkpoint Format

The summarizer should produce Russian output with stable sections:

```text
Что произошло:
Решения и действия игрока:
Реакции нарратора и персонажей:
Изменения отношений и психики:
Изменения мира:
Открытые крючки:
Сомнительные пункты для сверки:
```

The summary must stay compact. It should preserve concrete names, entity labels when useful, and avoid replacing
known names with role-only labels.

## Memory Extract Comparison

Checkpoint text may be compared with pending scene extracts:

- memory candidates;
- story events;
- subjective proposals;
- state deltas.

The comparison is advisory. It can flag:

- extract exists but checkpoint omitted it;
- checkpoint states a fact that is not present in extracts/events;
- checkpoint and extract disagree;
- entity naming mismatch.

These warnings go to metadata and can be surfaced during completion review. They do not automatically reject
checkpoint content.

## UI Review Surface

The scene UI needs a dedicated checkpoint-summary review surface. It should not be hidden inside memory extract
review because checkpoint summaries are episodic prose, not structured memory writes.

Entry point:

- add a scene toolbar action labeled `Сводки` or an icon button with tooltip `Сводки сцены`;
- show a counter for summaries needing review;
- keep it available during active scene play and in completion review.

List view:

- one row/card per checkpoint, labeled by sealed turn range: `Ходы 1-2`, `Ходы 3-4`, etc.;
- status badges: `генерируется`, `нужно проверить`, `исправлено`, `подтверждено`, `исключено`, `ошибка`;
- comparison badges when available: `пропущен факт`, `неподтверждено`, `конфликт`, `имя/сущность`;
- a non-actionable tail row when the current latest narrator response is still mutable:
  `Текущий хвост сцены еще можно перегенерировать. Сводка появится после следующего хода или при завершении.`

Detail/editor view:

- show checkpoint range metadata and source message range;
- show the summary content in an editable textarea;
- show comparison warnings separately from the prose content;
- provide actions:
  - `Сохранить правку`;
  - `Подтвердить`;
  - `Перегенерировать с указаниями`;
  - `Исключить из финальной сводки`;
  - `Открыть исходные сообщения`.

Regeneration:

- user can pass free-form instructions;
- regeneration uses the original sealed message range plus the user's current summary text as context;
- regeneration must not include mutable tail messages;
- regenerated content returns to `reviewStatus = 'pending'` unless the user explicitly saves it as edited.

Completion:

- final `sceneSummary` uses approved and edited checkpoints by default;
- checkpoints marked `excludedFromCompletion = true` are omitted from the final scene summary input;
- pending checkpoints are included but surfaced in completion review as `needs review`;
- completion review links back to checkpoint editor when summary problems are visible.

## Completion Flow

When completing a scene:

1. Reject completion if a message is pending or streaming.
2. Reject completion if the latest player action has no narrator answer.
3. Move the scene into a read-only completion-preparation state before summarizing the final tail. From that
   moment the latest narrator response is sealed for checkpoint purposes.
4. Generate or enqueue the final-tail checkpoint for messages after the latest stored checkpoint. This range
   should normally be 1-2 turns, because background checkpointing already handled older sealed turns.
5. If final-tail checkpoint generation fails, keep the scene read-only and expose a retryable completion-summary
   error instead of producing a malformed completion review.
6. Build the completion review from:
   - all story scene checkpoints;
   - the final tail checkpoint or final tail fallback;
   - pending memory candidates scoped to the current scene;
   - scene story events;
   - current story state snapshot;
   - subjective proposals and comparison warnings.
7. Generate `sceneSummary` from checkpoint content, not from raw full transcript.

If checkpoint or final summary generation fails, the scene should not crash with a schema validation error. The
UI should show a recoverable completion-summary error and allow retrying summary generation.

## Context Use During Play

Checkpoint summaries may be used as a compact mid-scene context layer. They should not replace the recent raw
window. Context priority should be:

1. current system/story instructions;
2. structured profile/context/state;
3. recent raw messages;
4. relevant checkpoint summaries;
5. broader project memory/RAG.

## Testing

Core tests:

- checkpoint range selection excludes the latest mutable narrator response;
- a previous narrator response becomes checkpointable after a later player action exists;
- scene completion can summarize the final tail after locking completion;
- duplicate checkpoint jobs are not enqueued for the same range;
- checkpoints are saved as `kind = range` with `domain = story-scene-checkpoint`;
- checkpoint UI lists generated summaries and shows mutable tail notice;
- checkpoint UI allows editing, approving, excluding and regenerating with instructions;
- regeneration never includes mutable tail messages;
- completion summary uses checkpoints instead of raw full transcript;
- long 30+ turn scene completion does not exceed schema limits;
- failed checkpoint generation is recoverable and does not corrupt scene state.

## Implementation Decisions

- Use a dedicated job type: `story.scene.checkpoint.summary`. Reusing `summary.refresh` would mix chat summary
  policy with story-specific sealing rules.
- Store checkpoint summaries as `summaries.kind = 'range'` with `metadata_json.domain =
  'story-scene-checkpoint'`.
- Keep active `kind = 'session'` summaries separate from story checkpoint summaries.
- Add an explicit completion-preparation path that makes the scene read-only before the final narrator response
  is summarized.
- Make final-tail checkpoint generation retryable. The completion UI may wait for the first attempt, but failure
  must leave a recoverable retry action rather than a broken completion review.
- Run checkpoint-vs-extract comparison outside the summarizer. The summarizer writes the compact prose
  checkpoint; the review-preparation stage compares it with memory candidates, story events, state deltas and
  subjective proposals.
- Implement a dedicated UI review drawer/panel for checkpoint summaries before using checkpoints as the default
  final summary source.
