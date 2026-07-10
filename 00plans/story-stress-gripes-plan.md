# План: грипы стресс-прогона 30 ходов (G-A..G-E)

> **Статус: ✅ ВСЕ ПЯТЬ ФАЗ РЕАЛИЗОВАНЫ + LIVE-VALIDATED (2026-07-10).**
> Ф1 (G-E) `fa25eb6c` · Ф2 (G-D) `c1dba028` · Ф3 (G-C) `a5550692` · Ф4 (G-B) `5b195d83`
> (+доводки `177b456c`, `4709c82b`) · Ф5 (G-A) `7ed37102`. Гейт: tsc node/web/e2e чисто,
> серийная сюита 158/159 файлов (единственный фейл — задокументированный предсуществующий
> backend-services «without automatic scene»).
> **Live-валидация на полигоне (dev 17010, локалка):**
> - **G-A** — сцена «Валидация presence» `3f031f4d`: уход Тимофея в прозе → 9a-departures →
>   present 4→3 + журнал `character-left («уехал на пароме»)`; упоминание его имени следующим
>   ходом (точный сценарий провала ходов 24/28 стресс-прогона) — планировщик его НЕ выбрал,
>   писатель НЕ вернул в кадр; OOC «Тимофей возвращается» — вернул (present 3→4), реакторство
>   восстановлено.
> - **G-D** — три сцены: все stateKey вычислены верно (`about-ch-timofei-kovach-1`,
>   `about-ch-lika-veres-1`, `about-ch-gordei-malah-1`), ни одного `about-player`.
> - **G-B** — двухступенчатая live-диагностика через новый observability-канал: (1) сцена
>   «отъезд Тимофея» дала `all-rejected` → пробник исключил дедуп → доводка `177b456c`
>   (строки-элементы → {fact}, русские алиасы ключей, warn-лог сниппета); (2) ре-тест дал
>   warn-лог с ИДЕАЛЬНЫМ фактом, убитым `"relation": null` → **корневая причина: Zod
>   `.optional()` НЕ принимает null, а локалка пишет null в незаполненные поля** → доводка
>   `4709c82b` (`.nullish()`); (3) ре-тест «журнал Марты» `24a512f4`: **canonFacts=1**
>   («фальсификация отчетов маячной комиссии», секрет), issues пусто. Ловушка null-vs-optional
>   найдена во ВСЕХ остальных экстракторах (27 полей) — закрыта доводкой №3 (см. ниже).
> - **G-C/G-E** — на коротких live-сценах дублей нет / кап не достигается (ожидаемо);
>   схлопывание перефразов и адаптивный кап с truncated-issue доказаны юнитами.
> **Ветка:** `v2`. Полигон: проект `71998ee6-da03-4fba-bc72-19c9117ac640`.

## Доводка №3 (пост-live): null-vs-optional во всех codex-экстракторах — ✅ `dbe8eaec`

Warn-лог G-B вскрыл семейную ловушку: item-схемы attribute/storyline/relation/phantom/
canon-event/belief экстракторов держат 27 `.optional()` строковых полей — каждый айтем с
`null` от локалки в любом из них молча гибнет целиком (годами занижало урожай всех секций).
Единообразный перевод на `.nullish()` (+`subjectKind`-enum у фантомов), даунстрим выровнен
(`?? undefined` / `?? ''` / `== null`), null-tolerance тест на каждый экстрактор. Финальный
гейт после доводки: tsc чисто, серийная сюита 158/159 (тот же 1 предсуществующий фейл).

## Свидетельства (из аудита прогона)

- **G-A.** Тимофей ушёл в прозе (~ход 22: уехал), но планировщик переизбрал его реактором
  (ходы 24, 28), а писатель вернул в комнату (ходы 28–30). Completion-экстракция при этом чистая.
- **G-B.** canonFacts=0 на reveal-насыщенной сцене («Мыс-Инвест», катер), canonEvents=6 (кап).
- **G-C.** 36 memoryPromotions → 33 memoryReflections, среди них 6–7 почти идентичных
  group-записей «трио спланировало вместе…» разными словами.
- **G-D.** Все 6 beliefChanges имеют `stateKey='about-player'` независимо от пары (пары корректны).
- **G-E.** canonEvents ровно на капе `STORY_CANON_EVENT_MAX=6` — вехи сверх капа теряются молча.

---

## Ф1. G-E — адаптивный кап canonEvents + видимость потерь (дёшево, разблокирует Ф4)

**Корень.** Кап 6 откалиброван на сцены 3–5 ходов и статичен; парсер
(`story-scene-canon-event-extractor.ts:165-187`) режет `slice(0, 6)` — первые 6 по порядку ответа
(промпт просит хронологию → теряется ХВОСТ = поздние вехи), без ранжирования и логирования.
Промпт-строка «НЕ более 6» захардкожена (`:139`). Completion-хендлер длину сцены не знает, хотя
`scene.turnCount` (Ф1 turn-taking) лежит в story-state (`@shared/story-state.ts:228-234`), а
`recentMessages` уже загружены (`story-scenes-service.ts:713-733`).

**Решение.**
1. `resolveStoryCanonEventMax(turnCount) = clamp(ceil(turnCount/4), 6, 12)` в
   canon-event-extractor; `STORY_CANON_EVENT_MAX=6` остаётся нижней границей/дефолтом.
2. Прокинуть `turnCount` из completion-хендлера: приоритет — `scene.turnCount` из story-state
   (optional, старые сцены без Ф1), fallback — подсчёт turn-role сообщений по `recentMessages`.
3. Параметризовать промпт-строку «НЕ более N» тем же значением (промпт и код двигаются синхронно).
4. Наблюдаемость: `storyCompletionCodexExtractionIssueSchema` (`@shared/story-completion.ts:406-418`)
   — аддитивно расширить section-enum значением `canonEvents`, status-enum значением `truncated`,
   опциональное поле `droppedCount`. Парсер возвращает `{events, droppedCount}`; при
   `droppedCount>0` хендлер пушит issue. Back-compat: старые пакеты парсятся (`.default([])`,
   новые enum-значения аддитивны, `.strict()` не ломается).

**Тесты.** `story-scene-canon-event-extractor.test.ts` (границы clamp: 5 ходов→6, 30→8, 48+→12;
droppedCount), `story-scenes-service-completion.test.ts` (срез+issue+turnCount из сообщений).

**Риски.** Подъём капа до 12 кормит факт-экстрактор большим входом (см. Ф4 — делаются согласованно);
подъём только slice без промпта бесполезен (локалка вернёт ≤6).

## Ф2. G-D — belief stateKey: guard от example-parroting (изолировано)

**Корень.** НЕ hardcode: extract-промпт (`story-scene-belief-extractor.ts:158,162`) и
regenerate-промпт (`:240`) содержат литеральный пример `"stateKey":"about-player"` — gemma
копирует его в каждый item. Детерминированный фолбэк `about-<refSlug цели>`
(`normalizeBeliefStateKey`, `:345-361`) корректен, но мёртв: поле никогда не приходит пустым.
Последствия: в промпт НПС уходит противоречивая метка «к <не-игрок> [about-player]»
(`story-subjective-context.ts:315`); все мнения H о T схлопываются в одну перезаписываемую строку.

**Решение (кодовый guard + промпт-фикс, по образцу phantom — там ключ полностью кодовый).**
1. Guard в `buildBeliefChangeCandidate`/`normalizeBeliefStateKey`: если stateKey от модели матчится
   `/^about-/i`, но НЕ равен вычисленному `about-<slug(target refSlug)>` — отбросить и взять
   детерминированный фолбэк. Осмысленные тематические ключи («доверие», «страх») сохраняются.
2. Тот же guard в `parseStorySceneBeliefRegeneration` (`:289`) — второй канал заражения, фиксить
   атомарно с первым.
3. Убрать паразитный пример из обоих промптов (плейсхолдер `about-<refSlug цели>`, примеры тем —
   «доверие»).
4. Старые 6 строк `about-player` в dev-БД НЕ мигрируем (review-гейтятся, полигон); принимаем, что
   первый новый апсерт пары создаст отдельную строку.

**Тесты.** `story-scene-belief-extractor.test.ts` (уже покрывает фолбэк `:56,122` — добавить кейс
«модель прислала about-player о не-игроке → заменён»), `copilot-operations-beliefs-extract.test.ts`
(guard не ломает копайлот-обёртку), `story-scene-completion-belief-apply.test.ts`.

## Ф3. G-C — дедуп рефлексий памяти (симптом + причина)

**Корень.** (1) group-subjectKey строится от label, а label — от **порядка упоминаний**
(`inferStoryCompletionMemorySubject → orderEntitiesByMention → formatGroupSubjectLabel`):
«Анна и Борис…» vs «Борис с Анной…» → разные ключи → `shouldGroupPromotions` даже не вызывается.
(2) Гейт группировки требует равенства type + Jaccard ≥0.72 — для перефразов локалки недостижимо.
(3) Страховочного пост-прохода нет: готовый список рефлексий не прогоняется через
`areStoryTextsNearDuplicate` сам против себя (паттерн в кодовой базе уже дважды есть:
`buildForwardedMemoryReflections`, `dedupeCanonFactsAgainstEvents`).

**Решение (оба рекомендованных варианта, симптом+причина).**
1. **Канонический group-subjectKey**: для `kind='group'` с непустым `memberEntityIds` ключевать по
   отсортированному списку entityId (`group:<sorted ids>`), label — чисто презентационный
   (`story-scene-memory-reflection.ts:636`). Побочка: `buildStableReflectionId` меняется только для
   новых review — persisted не трогаются.
2. **Пост-проход** `dedupeStoryMemoryReflections` в конце `buildStorySceneMemoryReflections`:
   сортировка (priority desc, pinned first), последующая рефлексия ДРОПАЕТСЯ если
   `areStoryTextsNearDuplicate(content)` И holder-сеты пересекаются (общий entityId, либо оба
   world). Дубль не теряет провенанс: `candidatePromotionIds` вливаются в выжившую, reach — union
   `memberEntityIds` (не сузить круг знающих!), priority — max. Автоматически защищает и
   forwarded-слив Fix 10-real (`story-scenes-service.ts:800`).
3. Инвариант `hasMemoryReflectionApplyPath` (reflections>0 при promotions>0) сохраняется по
   построению: дроп возможен только при уже оставленной выжившей.

**Тесты.** `story-scene-memory-reflection.test.ts` («N перефразов одной group-мысли с разным
порядком упоминаний → 1 рефлексия»; «не схлопывается до нуля»; union reach/провенанса),
`story-scene-completion-memory-subject.test.ts` (стабильность subjectKey),
`story-scene-completion-forwarded-memory.test.ts` (взаимодействие с форвардами).

**Риски.** Порог 0.86 не занижать (склейка РАЗНЫХ фактов об одной группе); сравнивать только при
пересечении holder-сетов.

## Ф4. G-B — canonFacts: развязать дедуп-капкан + расширить деривационный вход (после Ф1)

**Корень (тройной, механизмы усиливают друг друга).**
1. **Кап-голодание**: на reveal-сцене раскрытия и есть вехи — занимают все 6 слотов событий, а
   деривационная инструкция (`story-scene-canon-extractor.ts:215-230`) велит выводить факты
   именно ИЗ перечисленных событий.
2. **Дедуп-капкан**: модель обязана вывести факт из события, но НЕ дословно; gemma перефразирует
   слабо → root-Jaccard с summary события ≥0.86 → факт съеден `dedupeCanonFactsAgainstEvents`
   (`story-scene-completion.ts:406-430`). Чем добросовестнее деривация — тем вернее смерть факта.
3. **Молчаливая схема**: обязательный `name` (`canonExtractionFactSchema:60-75`); локалка меняет
   ключи/отдаёт только `fact` → молчаливый `continue` (`:243-253`), секция репортится 'ok'.

**Решение.**
1. **Дедуп-развязка**: факт-vs-СОБЫТИЕ сравнивать только на почти-дословность (exact-normalize или
   порог ≥0.95) — дропаем копипасту события, а честную деривацию (срезана обёртка говорения
   «X раскрыл, что…») пропускаем; факт-vs-ФАКТ (включая существующие 'rule') остаётся 0.86.
   Детерминированная пре-срезка «обёртки говорения» (раскрыл/рассказал/признался, что…) перед
   сравнением — консервативные регексы.
2. **Расширить деривационный вход**: инструкция «выводи факты из событий И из сводок сцены —
   раскрытие, не попавшее в события, всё равно факт» + явный пример именно РАСКРЫТИЯ
   («событие: X раскрыл, что за скупкой стоит Ю → факт: за скупкой стоит Ю»).
3. **Парсер-страховки**: fallback `name` из fact/summary (первые ~80 симв); наблюдаемость — если
   сырых N>0, а выжило 0 → issue со status `all-rejected` (аддитивное расширение enum из Ф1).

**Тесты.** `story-scene-canon-fact-event-dedup.test.ts` («факт-парафраз события с обёрткой
говорения выживает», копипаста дропается), `story-scene-canon-extractor.test.ts` (fallback name,
reveal-пример, observability), `story-canon-context.test.ts` (чтение в канон-блок не раздувается).

**Риски.** Не вернуть проблему Fix 9 (один смысл в двух канон-слоях): порог факт-vs-событие
ослабляем только до «не дословно», НЕ до «любой перефраз выживает». Морфология срезки — регексы
консервативные, речевые акты как легитимные факты не калечить.

## Ф5. G-A — presence/exit персонажей в turn-loop (главный, самый большой)

**Корень.** Присутствие спроектировано как авторски-управляемое: `scene.present` меняется ТОЛЬКО
(1) OOC-директивой (`interpretStoryOocPresence`, только сужение), (2) пультом
(`applyGmStateEdit`), (3) сетапом. Per-turn 9a-экстракция (`story-scene-extract.ts:36-47`)
структурно НЕ имеет поля «ушёл» — нарративный уход из прозы никуда не записывается. Все стадии
уже честно скоупятся на present (планировщик-кандидаты `story-v2-planner.ts:72-92`, писатель
`story-writer.ts:56-117`, НПС «Рядом:» `story-npc-agent.ts:357-363`) — фикс present чинит всё
автоматически. Addressed-пол тоже фильтруется present.

**Решение (вариант (а) карты: departures в 9a-экстракте + консервативные код-гарды).**
1. `StorySceneExtractionDraft` + поле `departures: [{who, reason?}]` (толерантный parse кривых
   форм локалки); системный промпт 9a (`story-scene-extract.ts:579-599`) — одна строка:
   «departures — ТОЛЬКО если персонаж явно и окончательно покинул локацию; сомневаешься — не
   указывай».
2. Код-гарды в `buildStorySceneStateDelta` (`:184-266`):
   - `who` резолвится существующим present-скоупным `idByName`;
   - игрок (`playerRoleEntityId`) неудаляем (паттерн `resolveStoryOocPresenceOverride:111-116`);
   - применяем ТОЛЬКО уход (сужение present); возврат из экстракта игнорируем — вернуть может
     только игрок (OOC) или пульт;
   - лексический гейт: в прозе хода должен быть маркер ухода
     (`ушёл|уехал|покинул|вышел|скрылся|удалил(ся)|исчез` — консервативный regex), иначе
     departures отбрасываются целиком (страховка от чистой галлюцинации);
   - не опустошать present ниже игрока.
3. Персист: новый `present = текущий − departed` в ту же дельту (`mergeStorySceneState:529-531`
   уже умеет full-replace). **Порядок merge**: вливать ДО `mergeStoryPresenceOverrideIntoDelta`
   (`story-runtime-narrator-response.ts:835-842`) — OOC-override игрока выигрывает.
4. Наблюдаемость: `storySceneChangeKindValues` + `character-left` (`@shared/story-state.ts:87`,
   аддитивно) → sceneChanges-журнал, виден в пульте, откат одним кликом (пульт умеет full-replace).
5. Писатель: блок «Покинули сцену: X — не возвращай их в кадр» (participants − present, если
   непусто) в `buildStoryWriterTurnInstruction`.
6. **Путь возврата** (готча карты): OOC-ростер сейчас строится из текущего present
   (`story-turn-v2-pipeline.ts:576-597`) → OOC умеет только убирать. Расширить ростер до
   `participants ∪ present`, чтобы «Тимофей вернулся» через OOC работал.
7. Beats НЕ трогаем: факт ухода («Тимофей уехал») остаётся текстовой памятью сцены.

**Тесты.** `story-scene-extract.test.ts` (parse departures + present-сужение + игрок неудаляем +
лексический гейт + неузнанное имя), `story-turn-v2-pipeline.test.ts` (departed не в кандидатах
следующего хода; приоритет OOC над экстрактом; ростер возврата), `story-v2-planner.test.ts`,
`story-writer.test.ts` («Покинули сцену» рендерится/опускается), `tests/shared/story-state.test.ts`
(enum back-compat), `story-ooc-presence.test.ts` (ростер participants).

**Риски.** Ложный детект локалкой (митигации: консервативный промпт + лексический гейт + журнал +
откат пультом); пустой present = немая сцена (гард); schisming-порог `STORY_SCHISMING_MIN_PRESENT`
и sole-reactor-fallback Ф5 turn-taking перепроверить на суженном составе; статичный
`presentEntityIds` в prepare (`story-turn-v2-prepare.ts:98`) — известная безопасная утечка
retrieval-скоупа, НЕ трогаем в этом фиксе.

---

## Порядок реализации

| Волна | Фазы | Почему так |
|---|---|---|
| 1 (параллельно) | Ф1 (G-E), Ф2 (G-D), Ф3 (G-C) | непересекающиеся файлы |
| 2 (параллельно) | Ф4 (G-B), Ф5 (G-A) | Ф4 зависит от Ф1 (issue-enum, кап кормит деривацию); файлы Ф4∩Ф5 = ∅ |
| 3 | Живая валидация | сцена с уходом персонажа (Ф5) + завершение reveal-сцены (Ф1/Ф3/Ф4/Ф2) |

Каждая фаза: реализация субагентом → независимая верификация (диффы, tsc node/web/e2e,
story-сюита) → коммит. После волны 2 — ребилд СВОЕГО dev-докера 17010
(`docker compose -f docker-compose.dev.yml up -d --build server`; manual-стек 17110 НЕ трогать),
живой headless-прогон на полигоне.

## Файлы (карта)

- Ф1: `packages/server/src/story/story-scene-canon-event-extractor.ts`,
  `packages/server/src/services/story-scenes-service.ts`, `packages/shared/src/story-completion.ts`.
- Ф2: `packages/server/src/story/story-scene-belief-extractor.ts`.
- Ф3: `packages/server/src/story/story-scene-memory-reflection.ts`.
- Ф4: `packages/server/src/story/story-scene-canon-extractor.ts`,
  `packages/server/src/story/story-scene-completion.ts` (dedupe), сервис/shared из Ф1.
- Ф5: `packages/server/src/story/story-scene-extract.ts`, `story-runtime-narrator-response.ts`,
  `story-writer.ts`, `story-turn-v2-pipeline.ts`, `story-ooc-presence.ts`,
  `packages/shared/src/story-state.ts`.
