# AI Interactive Story Subjective Runtime Roadmap

Дата: 2026-06-05

Обновлено: 2026-06-06 после story-first audit.

Статус: общий план изменений после сверки с обновлениями `simple-story`.

Этот документ продолжает `00docs/ai-interactive-story-agentic-runtime-pivot.md`. Он не отменяет agentic
runtime, а добавляет к нему слой субъективного состояния: психика, beliefs, фантомы и сознательное
управление образом. Главная граница: в `infinity-chat` мы делаем историю с агентным рантаймом, а не
полный immersive-sim движок `simple-story`.

## 1. Источники

- `F:\projects\simple-story\00docs\PSYCHE_DESIGN.md`
- `F:\projects\simple-story\00docs\PRODUCT_PIVOT_TEXT_RPG.md`
- `F:\projects\simple-story\00docs\TURN_AND_AGENT_LOD_DESIGN.md`
- `00docs/ai-interactive-story-agentic-runtime-pivot.md`
- `00docs/ai-interactive-story-psyche-v1.md`
- `00docs/ai-interactive-story-story-first-guardrails.md`
- `00docs/development-rules-v1.md`

## 2. Основное решение

Берём не весь пост-пивотный `simple-story`, а переносим его субъективное ядро в story-first форму.

Что принимаем:

- все персонажи в сцене остаются акторами с controller `player` или `ai-personal`;
- финальный writer не решает за NPC, а получает event frame;
- NPC знают, что у других есть представления о них, и могут сознательно управлять фантомами;
- у данных есть ось `hasCanon`: эпистемика имеет объективную правду, аффект и мотивация правды не имеют;
- фантом трактуется как belief-overlay держателя о другом персонаже, группе или публичном образе;
- write-side reflection/extractor предлагает изменения психики после хода.

Что не переносим сейчас:

- `VarSlot`/op-DSL как общий игровой движок;
- world tick, расписания, LOD и непрерывную жизнь вне сцены;
- детерминированные социальные contests;
- группы, ранги и иерархии как полноценную механику;
- полный отказ от истории в пользу "life, not story".

В `infinity-chat` история остаётся продуктовой рамкой: пользователь играет сцену, а агентный рантайм даёт
меньше галлюцинаций, больше приватности и более живые реакции.

Аудит 2026-06-06 уточнил границу: `simple-story` является донором психо-семантики, а не продуктовой
архитектурой. Новые этапы не должны двигать `infinity-chat` к text-RPG/living-world форме. Stage 6.18
зафиксировал судьбу legacy mechanics: активный post-turn delta extraction отключен, старое хранилище
остается read/compatibility слоем scene-state, `mechanicHooks` нормализуются в `{}`, а image-poise
остается review-first helper-ом качества предложения.

## 3. Целевая модель

```text
objective canon
  entity profile, public fields, public relations, durable events

private self
  private agent config, hidden notes, goals, boundaries

subjective state
  what holder believes, feels, suspects, wants to project

turn proposals
  extractor suggestions after a turn; not durable canon by default
```

Субъективное состояние всегда имеет держателя (`holderEntityId`). Для directed kinds есть цель
(`targetEntityId`). Для image management есть аудитория (`audienceEntityId` или текстовая аудитория в
payload). Для v1 состояние session-scoped: оно живёт внутри активной сцены и не повышается в durable canon
автоматически.

## 4. Kinds v1

| kind             | scope         | hasCanon | кто может быть holder | смысл                                  |
| ---------------- | ------------- | -------: | --------------------- | -------------------------------------- |
| `sentiment`      | directed      |    false | character/agent       | отношение держателя к цели             |
| `belief`         | directed/self |     true | character/agent       | что держатель считает фактом           |
| `phantom`        | directed      |     true | character/agent       | образ цели в голове держателя          |
| `desiredImage`   | directed      |    false | character/agent       | какой образ держатель пытается создать |
| `currentThought` | self          |    false | character/agent       | краткая текущая внутренняя мысль       |

`phantom` не отдельная магия, а компактная пользовательская поверхность над beliefs о цели. В v1 мы храним
его как свой kind, чтобы быстрее подключить debug и промпты, но семантика должна оставаться совместимой с
belief-overlay.

## 5. Value Payload Contract

Все значения хранятся как JSON, но shared-схемы задают минимальный контракт.

```json
{
  "summary": "короткая формулировка",
  "evidence": ["на чём это основано"],
  "confidence": 0.65,
  "polarity": 1,
  "band": 2
}
```

Поля:

- `summary` обязательно для всех kinds;
- `evidence` содержит только публичные или допустимо воспринятые основания;
- `confidence` в диапазоне `0..1`;
- `polarity` в диапазоне `-1..1` для общего направления;
- `band` в диапазоне `-3..3` для шкальных видов;
- kind-specific детали разрешены внутри `details`, но не должны становиться обязательными в v1.

## 6. Runtime Read Path

Персональный агент X должен получать:

- свой public persona и private notes;
- публичный слой сцены;
- actor list и player action/OOC split;
- только свои subjective overlays по присутствующим акторам;
- свои прошлые proposals, если они уже approved/applied;
- не получать чужие private self, чужие sentiments, чужие phantoms.

Новый блок в промпте агента:

```text
Subjective context for this character:
- Toward Lena: sentiment warmth=+1, confidence=0.7, evidence=...
- Phantom of Max: suspects he is hiding jealousy, confidence=0.5
- Desired image: wants Max to read her as calm
```

Если блока нет, промпт явно пишет `none`, чтобы модель не фантазировала отсутствующую память.

## 7. Runtime Write Path

После writer/extractor хода добавляется hidden pass `subjective proposal extractor`.

Он получает:

- player action и OOC;
- planner frame;
- personal agent outputs (`feeling`, `noticed`, `imageIntent`);
- composer frame;
- final assistant prose;
- текущий субъективный срез для держателей сцены.

Он возвращает proposals, а не прямую запись в state. Это важно: в истории автор должен видеть, что система
собирается запомнить, и позже сможет утверждать, отклонять или править.

```json
{
  "proposals": [
    {
      "holderEntityId": "character-id",
      "targetEntityId": "other-character-id",
      "kind": "sentiment",
      "summary": "стало теплее после заботливой реплики",
      "confidence": 0.72,
      "rationale": "agent feeling and final text both point to softening"
    }
  ]
}
```

Hidden LLM calls must use `ProviderAdapter.completeChat`, not streaming.

## 8. Debug And Review Surface

Debug must show the whole chain:

```text
input split -> planner -> character agents -> subjective context read -> composer -> writer ->
subjective proposals
```

Renderer must continue to reject private/raw prompt data in production debug. Subjective debug may show:

- sanitized holder/target labels;
- kind;
- summary;
- confidence;
- rationale;
- proposal status.

It must not show private notes or raw provider prompts.

## 9. Storage Strategy

Add SQL-first tables:

```text
story_subjective_states
  id
  project_id
  session_id
  holder_entity_id
  target_entity_id nullable
  kind
  state_key
  value_json
  confidence
  evidence_json
  source
  created_at
  updated_at

story_subjective_proposals
  id
  project_id
  session_id
  turn_run_id nullable
  user_message_id nullable
  assistant_message_id nullable
  holder_entity_id
  target_entity_id nullable
  kind
  state_key
  proposed_value_json
  confidence
  rationale
  status
  created_at
  resolved_at nullable
```

`state_key` separates multiple axes inside a kind. Examples: `warmth`, `trust`, `surface-reading`,
`self-presentation`. v1 ships with `warmth` for sentiment and `default` for the rest.

## 10. Rollout Phases

### Stage 1: Foundation

Create shared schemas, database tables and repository methods. No runtime prompt integration yet.

Acceptance:

- `StorySubjectiveState` and `StorySubjectiveProposal` schemas parse and normalize v1 payloads;
- migration `0021_story_subjective_state.sql` is registered;
- repository can upsert state, list state for holders/targets, create/list/resolve proposals;
- tests cover validation, repository persistence and ordering.

### Stage 2: Personal Agent Read Path

Feed subjective overlays into personal agent prompts.

Acceptance:

- `runStoryCharacterAgents` selects AI actors from `sceneSetup.actors` first, then legacy `npcAgents`;
- each agent receives only its own subjective rows for present actors;
- prompt tests prove another character's subjective rows are absent;
- debug stores sanitized "subjective context used" summary without raw private data.

### Stage 3: Write-Side Proposals

Add hidden subjective extractor after a turn and persist proposals.

Acceptance:

- extractor uses `completeChat`;
- output schema rejects invalid holder/kind/status payloads;
- service writes pending proposals linked to turn/message ids;
- debug metadata includes sanitized proposal summaries;
- no proposal is auto-applied to durable canon.

### Stage 4: Review And Debug UI

Expose proposals in the story debug/review surface.

Acceptance:

- frontend parses proposal debug with strict shared schema;
- debug dialog shows proposal kind, holder, target, confidence and rationale;
- review controls can approve/reject pending proposals through typed IPC if backend service is ready;
- private fields remain blocked by existing debug sanitizer tests.

### Stage 5: Proposal Review Actions

Close the manual proposal loop with typed approve/reject/apply actions.

Acceptance:

- backend exposes non-streaming `storyRuntime` IPC actions for approving, rejecting and applying proposals;
- applying a proposal writes session-scoped subjective state and marks the proposal `applied`;
- approving or rejecting a proposal marks it terminal without writing state;
- source assistant debug metadata is updated to match persisted proposal status;
- story debug UI can apply/reject pending proposals without exposing private/raw payloads.

### Stage 6: Psyche Self-Report Signals

Import the useful part of `simple-story` psyche design without importing its immersive-sim substrate:
personal NPC agents get a structured self-report field for noticeable internal shifts.

Acceptance:

- `StoryCharacterAgentIntent` supports bounded `psycheSignals` for existing subjective kinds;
- `feeling` remains prose/debug color, while `psycheSignals` are the write-side psyche contract;
- private notes are redacted from every signal before run/debug persistence;
- subjective extractor receives sanitized signals as holder self-reports and avoids duplicate guesses;
- no new database table, migration, IPC channel or auto-apply path is introduced in Stage 6.1.

### Stage 6.18: Story-First Mechanics Audit

Stage 6.18 завершен 2026-06-06 и закреплен в
`00docs/ai-interactive-story-story-first-guardrails.md`.

- Legacy `StoryMechanicsState` и DB snapshots/deltas остаются только compatibility/read слоем.
- Active narrator turn больше не запускает `story-state-delta-extractor`, не применяет state delta и не
  пишет raw mechanics extraction metadata.
- Prompt/UI wording переименован в reviewed scene state / advisory continuity.
- Generated-choice `mechanicHooks` остается в DTO для совместимости, но новые варианты нормализуют его в
  `{}`.
- Image-poise остается review-first `phantom` proposal helper; confidence означает качество proposal, а
  не шанс социального успеха.
- Старые mechanics-heavy планы считаются superseded, пока не переписаны против story-first guardrails.

Next backlog must stay review-first: multiple drive slots, versioned apply/preconditions, story-time
lifecycle language, psyche editor and batch operations are allowed only after separate UX/product proof.
They must not introduce scheduler/world tick semantics, social contests, auto-apply or hidden outcome
resolution.

## 11. Commit And KB Discipline

Each stage should be one commit unless a stage reveals a necessary preparatory commit. After each commit:

- add or update a KB entry with `project_id="infinity-chat"`;
- include file anchors for the new ownership boundary;
- mention verification commands and known residual risks.

## 12. Self-Review

- The plan keeps `infinity-chat` story-first and does not import the whole `simple-story` sandbox.
- `simple-story` is a semantic donor for psyche/phantoms only, not the product architecture.
- `hasCanon` is the main conceptual axis, not a separate subsystem split.
- NPC image management is first-class from v1 through `imageIntent`, `desiredImage` and proposals.
- Hidden LLM passes remain non-streaming.
- Durable canon remains protected by manual/review boundaries.
- The rollout starts with runtime foundation before deeper psyche mechanics.
