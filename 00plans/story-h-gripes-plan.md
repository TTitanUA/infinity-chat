# План: грипы H-серии стресс-прогона 2 (H-A..H-E)

> **Статус:** активный (план подготовлен 2026-07-10, реализация не начата).
> Источник — аудит завершения 30-ходовой сцены `15f188ec` («Стресс-прогон 2», полигон
> «Тихая Гавань» `71998ee6`): фиксы G-серии держат, но всплыли пять новых дефектов
> (зафиксированы в `00plans/story-stress-gripes-plan.md`, секция «Стресс-валидация 2»).
> Карта кода — map-воркфлоу (5 ридеров, якоря проверены чтением, часть гипотез
> эмпирически опровергнута — см. Ф4). **Ветка:** `v2`.

## Свидетельства (из аудита прогона 2)

- **H-A.** Все 5 relationChanges записаны с `reach {all:true}` — включая секретную по смыслу
  связь «Тимофей→Лика: информатор» (атрибут той же тайны — `private`).
- **H-B.** Дедуп памяти: 5 семантических перефразов «плана трио» выжили; слияние двух РАЗНЫХ
  кандидатов потеряло контент («проявка фотоплёнки» исчезла); ложный merge «паром по пятницам»
  ↔ «Мыс-Инвест занять земли» (общие корни «причал/земл»); `supersededMemoryItemIds` всегда `[]`.
- **H-C.** ~25–30% memoryReflections — процедурный шум («проявляет нетерпение», «планирует
  начать завтра») и дробные шаги одних переговоров отдельными записями.
- **H-D.** 2 из 4 canonFacts почти повторяют canonEvents того же ревью («заключили союз»,
  «стал информатором»).
- **H-E.** Апдейт атрибута уплощает характерность: role Марты потерял «негласный центр
  городка», role Гордея — «бывший моряк; родственная душа в Лике».

---

## Ф1. H-A — reach связей: перестать рождать все связи мирознаемыми (главный)

**Корень.** Экстрактор сознательно не извлекает reach (`story-scene-relation-extractor.ts:394-395`,
комментарий «секретность — осознанный акт автора» — решение ДО Fix 8) → Zod-дефолт
`reachJson: .default({all:true, holders:[]})` (`@shared/story-completion.ts:280`) → apply пишет
буквально (`story-scene-completion-relation-apply.ts:89-123`). **Добавочная дыра (хуже грипа):
update-ветка (:98-104) ПЕРЕЗАПИСЫВАЕТ reach существующей связи дефолтом** — секретная связь
(`rel add --secret` пишет `{all:false, holders:[from]}`) рассекречивается первым же refinement.
Чтение при этом ПОЛНОСТЬЮ reach-aware и готово (`story-relation-candidates.ts`: секрет-кандидат
только source+holders :83-97; гарантированные relation-факты только `reach.all` :128; история и
вики reach несут) — firewall есть, но при вечном `{all:true}` на записи никогда не срабатывает.

**Решение.**
1. **В1 (стоп-кровь, обязательно):** update-ветка apply НЕ передаёт reachJson
   (`updateRelation` умеет undefined→не трогать колонку, `story-codex.ts:356`) — reach
   существующей связи неприкосновенен для экстрактного refinement.
2. **В2 (ядро):** зеркало атрибут-экстрактора (паттерн доказан на локалке —
   `visibility public/private` в item-схеме + промпт-строка + санитайзер,
   `story-scene-attribute-extractor.ts:121/209/455`):
   - `relationExtractionItemSchema` + `visibility` (**nullish**, готча Zod-null!);
   - маппинг в кандидате: `public`/null/мусор → `reachWorldKnown()` (обычная социальная связь
     ПУБЛИЧНА — иначе голодает канал гарантированных relation-фактов, вернётся «зовёт тётю
     мамой»); `private` → `reachSharedWith(source + свидетели сцены)`;
   - свидетели = `sceneSetup.participants + playerRoleEntityId` (доступны в completion-хендлере
     `story-scenes-service.ts:705,784`) — прокинуть в экстрактор-вход или стампить reach в
     сервисе после extract (зеркало group-памяти Fix 8);
   - примитивы готовы: `@shared/story-knowledge-reach.ts` (reachWorldKnown/reachSharedWith),
     образец маппинга — `reachFromStoryCompletionMemorySubject` (`story-scene-completion.ts:371-402`).
3. **Готча пар-дедупа Fix 11** («последний побеждает», `story-scene-relation-extractor.ts:216-232`):
   при дедупе кандидатов одной пары сохранять САМЫЙ СТРОГИЙ visibility (private не затирается
   public-повтором).
4. В3 (наследование reach от секрет-контекста ревью / turn-provenance) — отложено, пока В2
   не покажет дыры.

**Тесты.** `story-scene-relation-extractor.test.ts` (visibility parse/санитайзер/null;
пар-дедуп сохраняет строгость), `story-scene-completion-relation-apply.test.ts` (update не
трогает reach; private-create пишет holders), `story-relation-candidates.test.ts` (регресс
чтения), `tests/shared/story-knowledge-reach.test.ts`.

**Риски.** Дефолт-на-неизвестное ОСТАЁТСЯ public (осознанное отличие от памяти — связи питают
канон-канал); скоупленная связь выпадает из гарантированных relation-фактов даже для холдера
(едет пулом-секретом — by design, но заметнее); `normalizeStoryReach` мусор→мирознаемо
(страховка только при явной записи); ретро-миграция старых `{all:true}` — вне скоупа.

## Ф2. H-B — дедуп/слияние/супersession памяти (четыре дефекта, порядок критичен)

**Корни (по дефектам).**
1. Все три слоя дедупа чисто лексические (root-Jaccard); семантического сигнала в
   completion-пути нет вообще (реранкер в story-scenes-service НЕ инжектится).
2. `shouldGroupPromotions` (:366-407): 4-е OR-условие (evolution-cue с обеих сторон + 1 общий
   topic-корень) — виновник склейки «фотоплёнка»+«шторм/карты»; «план» одновременно в
   `evolutionCueRoots` (:82) И `genericTopicRoots` (:99). Группировка лоссовая by design
   (контент только от primary, `findPrimaryPromotion` :432-462).
3. `hasStrongRelatedEvidence` (:508-526): «related» уже при 2 общих topic-корнях без floor
   похожести → «причал»+«земл» связали паром с застройкой; evolution даётся по cue только в
   кандидате (:151-153). `mergeMemoryContent` — ЗАМЕНА (осознанный дизайн против «каши»),
   прежнее выживает только через supersession-lineage → ложный матч = потеря факта.
4. **Разрыв НЕ в коде**: билдер сознательно пишет `[]` (:338), заполняет apply
   (`applyMemoryReflectionStep`, `story-scenes-service.ts:2186-2192`) — но live-доказано
   (полигон, read-only): merge-рефлексии НИ РАЗУ не доходили до apply (все ревью pending /
   применялись только create), 0 строк `metadata.superseded=true` во всей БД. Плюс echo-мина:
   apply-input без поля `selectedForSupersede` сбрасывает флаг в false
   (`.default(false)`, `@shared/story-completion.ts:122` + `mergeMemoryReflectionExistingMemoryUpdate`
   `story-scenes-service.ts:2441-2462`).

**Решение — Ф2a (лексические ужесточения + супersession, БЕЗ реранкера):**
1. (2)-a: убрать/ужесточить 4-е OR-условие группировки (+containment≥0.6), убрать «план» из
   двойной роли cue/generic. Юнит: «фотоплёнка» vs «шторм/карты» НЕ группируются.
2. (2)-b: лоссовый «primary-wins» дроп контента ТОЛЬКО при попарном
   `areStoryTextsNearDuplicate(0.86)`; мягкая группа без near-dup → раздельные рефлексии.
   Инвариант: «контент кандидата не исчезает без near-dup доказательства».
3. (3)-a: планка related: `(sharedTopicRoots>=2 И sim>=0.30) ИЛИ sharedTopicRoots>=3`; ветку
   «cue+2 корня» убрать; evolution — только при sharedCueRoots в ПЕРЕСЕЧЕНИИ. Юнит: паром vs
   застройка → create.
4. (4)-a: (i) warn/issue при merge/replace с пустым отбором supersede; (ii) починить echo-мину —
   отсутствующее поле СОХРАНЯЕТ прежнее значение (explicit-optional вместо default(false);
   проверить потребителей story-cli/story-mcp); (iii) заполнять `supersededMemoryItemIds` уже в
   билдере (производная от selectedForSupersede; apply остаётся источником истины).
5. (4)-b: интеграционный тест apply-шага memory-reflections с merge+supersede →
   `supersedeMemoryItemsInExecutor` вызван, lineage/`superseded` фильтруется retrieval; живая
   валидация применением ревью на полигоне.
   **ПОРЯДОК: (3) раньше или одним коммитом с (4)** — иначе ложные merge начнут АКТИВНО
   супердизить несвязанную память.

**Решение — Ф2b (семантический слой, отдельная фаза после Ф2a):**
6. Инжект реранкера в completion-путь (`resolveStoryRerankerSelection`), **fail-soft** (упал →
   лексика, завершение не падает — в отличие от fail-loud хода):
   - (1)-b: семантический критерий в `dedupeStoryMemoryReflections` для пар с holder-overlap;
   - (3)-b: верификация merge-пар (existing↔promotion); ниже порога → даунгрейд в create
     (ложный create = дубль, ложный merge = потеря данных).
   ГОТЧА: реранкер отдаёт ЛОГИТЫ (порог −2.0 из Ф6 калиброван под «мотив задет» — НЕ
   переносится); для «это перефраз» нужна СВОЯ live-калибровка на полигоне (ожидаемо >0),
   константа с комментарием калибровки. (1)-c/(3)-c (LLM-консолидатор/судья) — резерв.

**Тесты.** `story-scene-memory-reflection.test.ts` (главный шов),
`story-scenes-service-completion.test.ts`, `story-completion-repository.test.ts` +
`memory-repository.test.ts` (супersession), `story-scene-completion-review-merge.test.ts`
(echo-мина), `story-salience.test.ts` (образец фейк-реранкера), `story-scene-completion-forwarded-memory.test.ts`.

**Риски.** Баланс G-C (склейка group-перефразов была ЦЕЛЬЮ прошлого фикса — регрессионные юниты
в обе стороны); mergeMemoryContent-замену НЕ менять на конкатенацию (вернётся «каша»); смена
семантики default(false) меняет контракт apply-input (веб шлёт явно — безопасно, headless
проверить); агрессивный дедуп чаще расширяет reach через union memberEntityIds (world↔character
firewall покрыть тестом).

## Ф3. H-C — класс-фильтр процедурного шума памяти

**Корень.** Продюсер кандидатов — per-turn LLM-вызов по ОДНОМУ сообщению игрока
(`memory/llm-memory-candidate-extractor.ts`, Ф-M4) — физически видит только «состояние
переговоров на этом ходу»; запрет эфемерного живёт ТОЛЬКО в промпте (локалка игнорирует);
confidence-гейт мёртв: 0.72 — это Zod-default (модель поле опускает), strictness 'balanced' →
порог 0.

**Решение.**
1. Промпт-ужесточение: «НЕ извлекай ход/тактику разговора (проявляет нетерпение, требует,
   инициирует, настаивает, обсуждает) и намерения без принятого решения; только исходы:
   решения, раскрытия, обязательства».
2. Кодовая страховка в `memory-extraction-worker.ts` (ТОЛЬКО для story-джобов,
   `isStoryNarratorTurnJob`): детерминированный классификатор по корневым маркерам процедуры
   (проявля-/инициир-/требу-/настаива-/обсужда-/выража- и «планирует/собирается/намерен» БЕЗ
   маркеров решения «решил/договорились/согласил-/пообещал/признал-») → **даунгрейд**
   (confidence→0.3, type→note, лог причины в metadata), НЕ жёсткий дроп («Осип планирует снести
   причал» — легитимное знание о намерениях НПС). Инфраструктура стемминга есть
   (normalizeRoot/evolutionCueRoots).
3. Оживление confidence (убрать default 0.72 → omitted=0.5, порог 0.6 для story) — опционально,
   ТОЛЬКО вместе с дефолтом (иначе порог >0.72 молча убьёт весь урожай), не как замена п.2.
4. Консолидация «цепочки переговоров в исход» — НЕ здесь (родня Ф2, наследует лоссовость — ждёт
   Ф2a/Ф2b).

**Тесты.** `tests/main/memory/llm-memory-candidate-extractor.test.ts`,
`memory-extraction-worker.test.ts` (класс-фильтр: даунгрейд/не-дроп, только story-джобы),
`story-scene-memory-reflection.test.ts` (регресс).

**Риски.** Русская морфология — словарь корней узкий и консервативный; фильтр не должен задеть
chat-режим; существующие pending-кандидаты в БД фильтр не тронет.

## Ф4. H-D — «факт-пересказ события»: containment вместо порога

**ВАЖНО (эмпирика карты, правит формулировку грипа):** живые H-D-пары лежат на root-Jaccard
**0.37–0.53** (факт добавляет придаточные → union раздувается) — НИКАКОЙ Jaccard-порог (0.90 и
даже старый 0.86) их бы не поймал. Это НЕ «цена Ф4-развязки 0.95», а всегда существовавшая
слепота лексики к «пересказу с приращением», ставшая видимой, когда G-B починил урожай фактов.
Вариант «порог 0.90» — отвергнут (нулевой эффект на грип + возврат Ф4-капкана).

**Решение.**
1. Промпт (`buildCanonFactDerivationIntroLines`, `story-scene-canon-extractor.ts:253-270`):
   «Событие фиксирует ЧТО ПРОИЗОШЛО; факт — устойчивая ИСТИНА, существующая ПОСЛЕ. Не повторяй
   формулировку события — переформулируй в состояние мира» + анти-пример «„заключили союз…“
   (событие) → факт „Существует союз Лики, Марты и Гордея с целью защиты маяка“; факт,
   начинающийся с того же глагола действия, что и событие, — пересказ, не факт».
2. Кодовая эвристика в `dedupeCanonFactsAgainstEvents` (`story-scene-completion.ts:428-455`):
   **containment** `shared/min(|factRoots|,|eventRoots|)` (не наказывает за хвосты: «союз»-пара
   даёт ~0.9 при Jaccard 0.53) И совпадение головного глагола факта с глаголом события по корню
   — тогда помечать `relation='duplicate'` (видимый даунгрейд в ревью, НЕ молчаливый дроп).
   Морфо-гейт ТОЛЬКО как AND поверх containment≥~0.8 («стал/признан» — легитимные связки
   durable-истин, сам по себе перфектив-регекс хрупок).
3. Поправить формулировку H-D в `story-stress-gripes-plan.md` (иначе следующий читатель снова
   потянется крутить порог).

**Тесты.** `story-scene-canon-fact-event-dedup.test.ts` (живые пары из прогона 2 → duplicate;
честная деривация со снятой обёрткой → выживает), `story-scene-canon-extractor.test.ts`
(промпт-снапшот), фиксация тестом, что дедуп сравнивает поле `fact` (не summary).

**Риски.** Containment агрессивнее Jaccard — факт-раскрытие, вложенное в длинное событие, может
ложно пометиться (митигация: только duplicate-пометка, юзер видит); не вернуть Ф4-капкан
(честные деривации проверить юнитами на живых текстах).

## Ф5. H-E — атрибуты: «обогащай, не заменяй» + детект потери деталей

**Корень.** Extract-промпт ВИДИТ текущие значения (справочник :245-247), но обрезанные до 160
символов (`attributeValuePreviewMaxLength` :127) и с нейтральной инструкцией «value — новое
значение одной строкой» → локалка законно пишет полную замену функциональной ролью сцены.
Apply — тупой replace (`story-scene-completion-attribute-apply.ts:117-120`; старое выживает
в revision + attribute-history).

**Решение.**
1. Промпт (extract :226-249 + regenerate :314-339): «Если атрибут уже имеет значение — верни
   ОБНОВЛЁННОЕ, СОХРАНИВ прежнее ядро (биография, характер, устойчивые черты), если сцена его
   не опровергла; добавляй, не выбрасывай». Поднять preview 160→~300 (следить за контекстом
   локалки: 12 пар × 300 симв).
2. Кодовая страховка в `classifyAttributeCandidate` (:439-460): при `update`, если новое
   значение (i) len(new) < 0.6·len(old) при len(old)>60 И (ii) покрытие корней старого низкое —
   пометить кандидата `note += «⚠ возможна потеря деталей: …»` (ревью-UI покажет диф;
   existingAttributeValue уже в схеме). **НЕ автоблок, НЕ decision='pending'** (меняет
   auto-apply UX), НЕ авто-merge.
3. Merge-подход (второй LLM-проход) — резерв, если п.1-2 недостаточно (риск раздувания значения
   от сцены к сцене).

**Тесты.** `story-scene-attribute-extractor.test.ts` (промпт-снапшот; детект: короткое+без
корней → note; легитимное сжатие/опровержение → без note), `story-scene-completion-attribute-apply.test.ts`
(регресс), калибровка порогов на живых парах role Марты/Гордея (лежат в attribute-history прогона 2).

**Риски.** Поднятие preview раздувает промпт на локалке (умеренно, ~300); эвристика «короче +
не содержит корней» даст false positives на легитимном сжатии — поэтому только note.

---

## Порядок реализации

| Волна | Фазы | Файлы не пересекаются? |
|---|---|---|
| 1 (параллельно) | **Ф1** (H-A: relation-extractor/-apply, shared reach, сервис-прокид), **Ф3** (H-C: memory/*), **Ф4** (H-D: canon-extractor + story-scene-completion), **Ф5** (H-E: attribute-extractor) | да (Ф1 — единственный в shared/story-completion и story-scenes-service) |
| 2 | **Ф2a** (H-B лексика + супersession: memory-reflection + shared echo-мина + сервис-issue) | после Ф1 (общие shared/сервис) |
| 3 (опционально) | **Ф2b** (реранкер-инжект в completion + live-калибровка порога) | после Ф2a |
| 4 | Живая валидация: применить ревью с merge-супersession; короткая reveal-сцена (Ф1 private-связь, Ф4 факты-состояния, Ф5 note); контрольный 30-ходовый прогон — после всех волн | |

Каждая фаза: реализация субагентом → независимая верификация (диффы, tsc node/web/e2e,
story-сюита) → коммит; ребилд СВОЕГО dev-докера 17010 перед живой валидацией (manual 17110 не
трогать).

## Файлы (карта)

- Ф1: `packages/server/src/story/story-scene-relation-extractor.ts`,
  `story-scene-completion-relation-apply.ts`, `packages/shared/src/story-completion.ts` (:280),
  `packages/server/src/services/story-scenes-service.ts` (прокид свидетелей),
  `@shared/story-knowledge-reach.ts` (готов, не менять).
- Ф2: `packages/server/src/story/story-scene-memory-reflection.ts` (ядро),
  `packages/shared/src/story-completion.ts` (:122 echo), `story-scenes-service.ts`
  (:2186-2192, :2441-2462), Ф2b: + `story-reranker.ts`/`story-reranker-selection.ts` (инжект).
- Ф3: `packages/server/src/memory/llm-memory-candidate-extractor.ts`,
  `packages/server/src/memory/memory-extraction-worker.ts`.
- Ф4: `packages/server/src/story/story-scene-canon-extractor.ts` (:253-270),
  `packages/server/src/story/story-scene-completion.ts` (:428-455).
- Ф5: `packages/server/src/story/story-scene-attribute-extractor.ts` (:127, :226-249, :439-460).
