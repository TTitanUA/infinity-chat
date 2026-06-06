# AI Interactive Story Psyche v1 Design

Дата: 2026-06-05

Обновлено: 2026-06-06 после story-first audit.

Статус: адаптация обновленного `simple-story` psyche concept под `infinity-chat`.

Этот документ продолжает `00docs/ai-interactive-story-subjective-runtime-roadmap.md`. Stage 1-5 уже
дали субъективный runtime: session-scoped state, pending proposals, read path для NPC, write-side
extractor и ручное apply/reject. Stage 6 добавляет более живую модель психики, но сохраняет границу:
`infinity-chat` остается story-first agentic runtime, а не полноценной immersive-sim песочницей.

## Источники

- `F:\projects\simple-story\00docs\PSYCHE_DESIGN.md`
- `F:\projects\simple-story\00docs\PRODUCT_PIVOT_TEXT_RPG.md`
- `F:\projects\simple-story\00docs\TURN_AND_AGENT_LOD_DESIGN.md`
- `00docs/ai-interactive-story-subjective-runtime-roadmap.md`
- `00docs/ai-interactive-story-story-first-guardrails.md`
- `00docs/development-rules-v1.md`

## Что переносим

Из `simple-story` берем не VarSlot/op-DSL/world-tick, а психо-семантику:

- психика = персистентность, преемственность и расхождение субъективных оверлеев;
- `feeling` остается свободным текстом для рендера, но не должен быть главным источником записи;
- главный write-контракт для NPC: структурный self-report от самого держателя, потом review-first
  helpers, потом extractor как добор дыр;
- image management first-class: персонаж понимает, что создает образ себя или другого в глазах аудитории;
- phantom = cognitive belief-overlay о цели, а desired image = то, какой образ держатель пытается создать;
- `(OOC: ...)` остается системным каналом и не должен писать психику/мир;
- `(Я: ...)` становится self-channel игрока: внутреннее состояние player-character отдельно от видимого
  действия и отдельно от OOC.

## Что не переносим сейчас

- новый storage engine или VarSlot;
- world tick, sleep reflection cadence, schedules, ranks, groups;
- deterministic image leak contests;
- social stats, dice, win/lose image resolution, op-DSL action resolution, inventory/combat/quests;
- dedicated psyche editor, bulk operations, or auto-resolution;
- автоматическое применение self-report в durable state без review loop.

После аудита 2026-06-06 это не просто "не сейчас", а product guardrail: `simple-story` остается донором
психо-семантики, но не архитектурной базой. Любой будущий этап, который выглядит как game mechanic,
должен сначала пройти отдельное story-first review.

## Подходы

### A. Минимальный prompt-only tweak

Просто усилить prompt extractor: просить лучше учитывать `feeling`, `noticed`, `imageIntent`.

Плюс: очень дешево.
Минус: остается главная проблема `simple-story` - локальная модель должна угадывать, к кому относится
свободный `feeling`, и это снова дает промахи атрибуции.

### B. Структурный NPC self-report поверх текущего runtime

Добавить в `StoryCharacterAgentIntent` массив `psycheSignals`: короткие адресные сигналы от самого NPC
о заметном изменении sentiment/belief/phantom/desiredImage/currentThought. Extractor получает эти
сигналы как более авторитетный вход, но по-прежнему создает proposals, а не пишет state напрямую.

Плюс: убирает угадывание субъекта, не меняет БД, сохраняет review loop, хорошо ложится на текущий код.
Минус: один дополнительный structured field в personal-agent JSON; нужно жестко редактировать приватные
фрагменты и держать лимиты.

### C. Deterministic self-report to proposal conversion

Конвертировать `psycheSignals` в proposal rows без LLM extractor.

Плюс: меньше галлюцинаций и дешевле.
Минус: сложнее анти-дубль с extractor, больше UX-шума proposals, раньше времени нужно решать conflict
policy и confidence semantics.

Решение для Stage 6.1: **B**. Это лучший баланс живости и малой цены.

Решение для Stage 6.2: точечно забираем безопасную часть **C** - deterministic self-report to pending
proposal conversion - но без auto-apply. `psycheSignals` становятся proposal drafts с `source: 'agent'`,
а extractor остается добором дыр и не должен дублировать тот же субъективный слот.

## Stage 6.1: NPC Psyche Self-Report Signals

Добавляем новый публично-безопасный сигнал:

```ts
type StoryCharacterAgentPsycheSignal = {
  targetEntityId: string | null;
  kind: 'sentiment' | 'belief' | 'phantom' | 'desiredImage' | 'currentThought';
  stateKey: string;
  summary: string;
  evidence: string[];
  confidence: number;
  polarity: number;
  band: number | null;
  rationale: string;
};
```

Семантика:

- holder всегда равен `StoryCharacterAgentIntent.entityId`;
- target должен быть `null` для self/currentThought или id присутствующей/известной цели для directed kinds;
- signal сообщает не прозу и не raw reasoning, а короткий self-report: "что во мне заметно изменилось";
- signal не применяется автоматически: он идет в subjective extractor, а затем в обычный pending proposal;
- `feeling` остается для writer/describer, `psycheSignals` - для persisted psyche proposals;
- private notes, raw prompts, traces, provider messages и любые приватные фрагменты редактируются до записи
  character-agent run/debug metadata.

## Expected Flow

```text
personal NPC agent
  -> intent/line/feeling/noticed/imageIntent/psycheSignals
  -> sanitized character-agent run metadata
  -> composer/writer event frame
  -> deterministic psyche signal proposal drafts
       source='agent', holder=intent.entityId
  -> subjective proposal extractor
       reads psycheSignals as holder self-report
       fills only missing context from feeling/noticed/final prose
       duplicate keys already covered by signal drafts are dropped
  -> pending story_subjective_proposals
  -> user apply/reject
  -> story_subjective_states
```

## Stage 6.2: Proposal Provenance And Dedup

`psycheSignals` now have a stronger runtime role:

- each valid sanitized signal from an `ok` character-agent intent can become a pending proposal directly;
- proposal source is persisted as `agent` for signal-derived proposals and `extractor` for LLM extraction;
- exact duplicate keys are suppressed before persistence:
  `holderEntityId + targetEntityId + kind + stateKey`;
- debug metadata exposes proposal `source`;
- character-agent debug UI should show compact psyche signal rows, while keeping the raw sanitized JSON for
  inspection.

This is still review-first. Signal-derived proposals are not applied automatically and do not bypass the
same approve/apply/reject controls used by extractor proposals.

## Stage 6.3: Player Self-Channel

`(Я: ...)` - это player-character self-report:

```text
Я открываю дверь.
(Я: Я не показываю Максу, что начинаю ему доверять.)
(OOC: Держи сцену тихой.)
```

Семантика:

- `playerAction` содержит только видимое действие игрока;
- `playerSelfReport` содержит объединенные блоки `(Я: ...)`;
- `oocDirective` содержит объединенные блоки `(OOC: ...)`;
- planner/composer/writer видят `playerSelfReport`, но не должны рендерить его буквально как речь или
  действие;
- отдельный hidden pass может превратить `playerSelfReport` в pending subjective proposals с
  `source: 'manual'`;
- Stage 6.3 создает такие proposals только если в agentic scene ровно один `controller: 'player'` actor;
- proposals остаются review-first: никакого auto-apply, миграции, нового IPC или нового UI-контрола.

Обычный subjective extractor остается fallback для дыр, но его proposals exact-key dedupe against manual
player self-report и NPC `psycheSignals`.

## Stage 6.4: Review Inbox

Pending subjective proposals are no longer only hidden behind per-turn debug details. Stage 6.4 adds a
scene-level review inbox:

- `storyRuntime:listPendingSubjectiveProposals` returns all pending proposals for the active
  project/session;
- the story scene header exposes a compact pending count and opens the inbox;
- the inbox shows source provenance (`manual`, `agent`, `extractor`), holder/target, kind/key, summary,
  confidence, and rationale;
- apply/reject still use the existing single-proposal review actions;
- `apply` refreshes story context because durable subjective state changes future NPC prompts;
- `reject` refreshes proposal/message state without writing subjective state.

This is still review-first. Stage 6.4 does not add migrations, batch actions, auto-apply, private prompt
inspection, or a full psyche editor.

## Stage 6.5: Current Thought And Desired Image Read Path

После review inbox появились реальные applied rows для `currentThought` и `desiredImage`, поэтому personal
NPC agent должен читать их явно, а не как обычную generic строку subjective context.

Семантика:

- `currentThought` - self-only приватная текущая мысль держателя; она влияет на intent, speech/action
  choice, visible restraint и новые `psycheSignals`, но не должна выводиться буквально в публичные поля;
- `desiredImage` - directed image-management: каким держатель пытается выглядеть для цели/аудитории;
- `desiredImage` может формировать `imageIntent`, публичное поведение и новые proposals, но остается
  субъективным состоянием держателя, а не объективной правдой;
- read path продолжает отдавать только rows самого holder и только по присутствующим целям;
- trace/debug хранит только redacted counts, не raw subjective prompt.

Stage 6.5 не добавляет миграций, IPC, UI, auto-apply, batch review или новый `drive` kind.

## Stage 6.6: Image Intent To Desired Image Proposals

После Stage 6.5 `desiredImage` уже влияет на личный read path, но `imageIntent` еще не является надежным
write-side источником. Stage 6.6 замыкает этот контур детерминированно:

- `imageIntent` получает typed адресацию:
  - `targetEntityId` - аудитория/получатель image management;
  - `aboutEntityId` - чей образ управляется, `null` означает самого держателя;
- текстовые `audience` и `about` остаются prompt/debug-пояснениями, но не используются для угадывания id;
- addressable `imageIntent` создает pending `desiredImage` proposal с `source: 'agent'`;
- proposal остается review-first и дедупится против explicit `psycheSignals` и extractor drafts;
- если target/audience неоднозначен, draft пропускается.

Stage 6.6 не добавляет миграций, IPC, UI, auto-apply, batch review, group audience или social contest.

## Stage 6.7: Current Thought Lifecycle

`currentThought` должен вести себя как активная текущая дума, а не как бесконечный список приватных
заметок. Stage 6.7 вводит policy без изменения БД:

- все новые `currentThought` drafts нормализуются до `targetEntityId: null` и `stateKey: 'default'`;
- apply использует существующий upsert и перезаписывает один активный слот;
- read path показывает только одну активную current thought строку на holder;
- если в старых данных есть несколько current thoughts, read path предпочитает canonical `default`, затем
  самый свежий `updated_at`;
- directed-to-other `currentThought` не попадает в личный prompt.

Stage 6.7 не добавляет delete/clear API, expiry columns, миграции, UI или auto-apply.

## Stage 6.8: Soft Image-Poise Proposals

Stage 6.8 добавляет первый мягкий слой image-poise без full immersive-sim mechanics. Если персонаж
addressably пытается выглядеть определенным образом перед присутствующей аудиторией, runtime может
создать pending `phantom` proposal у наблюдателя:

- `holderEntityId` = audience/observer;
- `targetEntityId` = персонаж, чей образ меняется (`aboutEntityId ?? actorEntityId`);
- `kind` = `phantom`;
- `source` = `system`, потому что это runtime editorial helper, а не self-report наблюдателя;
- summary формулируется вероятностно: аудитория _может_ начать воспринимать цель так-то;
- evidence/details содержат только публично-безопасные признаки image attempt;
- proposal всегда pending и идет через обычный review inbox.

Stage 6.8 не добавляет deterministic contest, social stats, dice, trust graph, ranks, groups, migrations,
IPC, new UI, auto-apply, provider call или raw prompt debug.

## Stage 6.9: Review Inbox Triage

После `psycheSignals`, player self-channel, `imageIntent` и image-poise один ход может создавать сразу
несколько pending proposals. Stage 6.9 не меняет write path, но делает review surface пригодным для
регулярной игры:

- inbox показывает человекочитаемые entity labels вместо raw ids, когда story codex entity доступна;
- raw id остается fallback, чтобы review не ломался на старых/архивных/неизвестных ссылках;
- proposals можно фильтровать по source (`manual`, `agent`, `system`, `extractor`);
- список группируется по holder, чтобы пользователь видел, чья психика/фантом сейчас меняется;
- apply/reject остаются одиночными review-first действиями по исходному proposal id;
- UI переиспользует shared modal/button/badge/chip компоненты.

Stage 6.9 не добавляет backend filtering, batch apply/reject, auto-apply, psyche editor, migrations,
new IPC или приватный debug surface.

## Stage 6.10: CurrentThought Clear Marker

Stage 6.7 сделал `currentThought` одним active slot, но не давал явно очистить слот. Stage 6.10 добавляет
no-migration clear semantics через валидное subjective value:

```text
details: {
  currentThoughtLifecycle: 'cleared'
}
```

Семантика:

- clear marker хранится как обычный applied `currentThought` row в canonical `stateKey: 'default'`;
- summary остается непустым для совместимости со shared schema, например `No active private thought.`;
- personal-agent read path не рендерит clear marker как мысль;
- canonical clear marker подавляет legacy non-canonical current thoughts, потому что active selection уже
  предпочитает `default`;
- hidden subjective extractor не получает clear marker как active current subjective row;
- extractor может предложить clear marker review-first, если текущая мысль больше не должна сохраняться.

Stage 6.10 не добавляет delete API, expiry column, background cleanup, migration, new IPC или nullable
apply-state response.

## Stage 6.11: Evidence-Based Image Poise

Stage 6.8 создавал мягкие `phantom` proposals с фиксированным confidence. Stage 6.11 оставляет helper
детерминированным, но требует видимый след image attempt и учитывает уже applied subjective rows:

- poise draft требует non-empty `imageIntent.method`;
- poise draft требует хотя бы одну public/sanitized surface cue: `action`, `speech`/`line`,
  `visibleEmotion` или `publicIntent`;
- confidence считается из method, количества public cues, supporting `desiredImage`, third-party target
  penalty и existing audience `phantom`;
- matching existing audience `phantom` может suppress no-op duplicate;
- strong different existing audience `phantom` может ослабить или отсеять слабую попытку;
- runtime читает existing audience `phantom` rows у присутствующих участников сцены, даже если аудитория не
  была actor текущего frame;
- эти расширенные rows используются только deterministic poise helper; hidden extractor получает только
  actor-holder subjective rows, чтобы non-actor private phantom не утекал в provider prompt;
- details хранят только безопасные factor flags, без raw prompt, private notes, provider messages,
  `feeling`, `noticed` или summary текущих applied rows.

Stage 6.11 не добавляет full contest, dice/social stats, ranks, group audience, auto-apply, migration,
new IPC, provider call или objective truth rewrite. Confidence здесь остается фильтром review-кандидата,
а не шансом успеха попытки образа.

## Stage 6.12: Proposal Quality Gate

После self-report, player channel, image intent и image poise review inbox начинает получать много
кандидатов. Stage 6.12 добавляет runtime-only quality gate между сборкой drafts и сохранением pending
proposals:

- manual player self-report и NPC `psycheSignals` защищены от policy suppression;
- generated drafts получают source-aware confidence thresholds;
- weak generated drafts без evidence или с слишком общим summary отсекаются;
- generated drafts ограничиваются stable caps, чтобы один ход не превращался в мусорный список review;
- assistant metadata хранит только compact quality counts (`input`, `kept`, suppressed by reason,
  by source, by kind), без payload suppressed drafts;
- репозиторий, DB schema, provider API, auto-apply и review semantics не меняются.

Stage 6.12 не добавляет migration, new IPC, auto-apply, batch review или скрытое хранение rejected draft
payloads.

## Stage 6.13: Drive MVP

`drive` становится persisted subjective kind, но в минимальной и безопасной форме:

```ts
type StorySubjectiveKind =
  | 'sentiment'
  | 'belief'
  | 'phantom'
  | 'desiredImage'
  | 'currentThought'
  | 'drive';
```

Семантика:

- `drive` = приватная персистентная мотивация/стремление держателя;
- holder всегда сам персонаж, `targetEntityId` нормализуется в `null`;
- `stateKey` нормализуется в canonical `'default'`;
- `drive` влияет на intent, restraint, speech/action choice и future self-report, но не должен
  рендериться буквально как публичная истина;
- `drive` proposals остаются review-first и проходят обычный pending/apply/reject loop;
- Postgres constraints для subjective states/proposals расширяются отдельной migration.

Stage 6.13 не добавляет drive editor, multiple named drives, objective goals, auto-apply, new IPC,
world tick или schedules.

## Stage 6.14: Psyche Context Sections

После появления `drive` generic `Other subjective overlays` становится слишком мутным для personal-agent
read path. Stage 6.14 разделяет приватный контекст психики на явные секции:

- `Current private thought:`;
- `Drive / motivation:`;
- `Desired image / image management:`;
- `Phantoms / perceived images:`;
- `Beliefs:`;
- `Sentiments:`.

Секции выводятся только если есть строки. Privacy rules остаются прежними:

- personal agent видит только rows своего holder;
- directed rows видны только для присутствующих targets;
- self-only rows (`currentThought`, `drive`) не направляются на других персонажей;
- currentThought clear marker продолжает скрывать активную мысль;
- raw/private details не попадают в prompt;
- beliefs/phantoms/sentiments остаются субъективными и потенциально неверными, а не objective truth.

Stage 6.14 не добавляет migration, new provider call, new UI, auto-apply, full social contest или psyche
editor.

## Stage 6.15: Kind Identity Invariants

После `drive` MVP одних draft normalizers недостаточно: repository API тоже могут создавать proposals и
states напрямую. Stage 6.15 вводит shared identity invariants и делает repository write boundary
последней линией защиты.

Семантика:

- `currentThought` и `drive` всегда нормализуются в self/default identity:
  `targetEntityId: null`, `stateKey: 'default'`;
- `sentiment`, `phantom`, `desiredImage` и `belief` требуют target;
- `sentiment`, `phantom` и `desiredImage` не могут target самого holder;
- `belief` может target самого holder, потому что self-belief остается валидным субъективным overlay;
- direct `upsertState`, `createProposal`, batch create и apply path используют одни и те же invariants.

Stage 6.15 не добавляет migration, new IPC, auto-apply, batch review или новый UI.

## Stage 6.16: CurrentThought Lifecycle Markers

Stage 6.10 дал только clear marker. Stage 6.16 расширяет это до маленькой review-first lifecycle
лексики через `details.currentThoughtLifecycle`:

```text
'cleared' | 'expired' | 'suppressed' | 'refocused'
```

Семантика:

- `cleared` - активной приватной мысли больше нет;
- `expired` - прежняя мысль устарела и не должна продолжать давить на prompt;
- `suppressed` - мысль не должна использоваться как prompt context;
- `refocused` - новая активная мысль явно сменила прежний фокус.

`cleared`, `expired` и `suppressed` считаются inactive markers: personal-agent read path и hidden
subjective extractor не рендерят их как активную мысль. `refocused` остается обычной активной
`currentThought`, но безопасная metadata может показать whitelisted lifecycle string.

Это не scheduler и не world tick. Expire/suppress появляются только как pending proposals и становятся
активными после обычного review/apply.

Stage 6.16 не добавляет expiry columns, background jobs, transcript-turn TTL, new IPC, auto-apply или
delete API.

## Stage 6.17: Review Inbox Apply Hints

Review inbox теперь показывает advisory hint, что сделает apply с конкретным pending proposal:

- `create` - текущего matching subjective state slot нет, применение создаст новый slot;
- `overwrite` - matching state уже есть, применение перезапишет slot через существующий upsert.

Hint считается backend-ом при `storyRuntime:listPendingSubjectiveProposals` через сравнение pending
proposal identity с текущими states holder-ов. В DTO попадает только:

```text
applyHint: {
  effect: 'create' | 'overwrite'
}
```

Текущее subjective value, evidence, details и private/raw prompt data не раскрываются. Hint advisory:
state может измениться между list и apply, а строгие version preconditions остаются отдельной будущей
темой.

Stage 6.17 не добавляет new IPC channel, batch review, conflict merge UI, auto-apply или value diff.

## Stage 6.18: Story-First Mechanics Audit

Stage 6.18 завершен 2026-06-06:

- `00docs/ai-interactive-story-story-first-guardrails.md` стал источником правды для story-first границы;
- legacy `storyMechanicsState` оставлен только как compatibility/read слой scene-state;
- active narrator turn больше не запускает post-turn mechanics delta extraction и не применяет hidden
  mechanics state;
- `mechanicHooks` в generated choices оставлен только ради DTO-совместимости и нормализуется в `{}`;
- image-poise подтвержден как review-first proposal helper, а не social resolution;
- будущий backlog не должен возвращать social contest, dice/rank mechanics, schedules/world tick,
  inventory/combat/quests или off-screen life loop без нового product decision.

## Stage 6.19+ Backlog

- multiple named drive slots only after single-slot drive volume/UX is proven;
- versioned apply/precondition semantics if advisory overwrite hints are not enough;
- transcript-turn TTL or story-time expiry only after we have a clear story-time model;
- dedicated psyche editor or batch operations after the review model is stable.

## Acceptance For Stage 6.1

- personal NPC JSON schema accepts bounded `psycheSignals`;
- runner prompt tells NPC to emit `psycheSignals` only for noticeable internal shifts;
- private notes are redacted from every signal field before persistence/debug;
- extractor prompt receives sanitized `psycheSignals` and treats them as self-report, not as final state;
- tests prove `completeChat` remains non-streaming and no new storage/migration is required.
