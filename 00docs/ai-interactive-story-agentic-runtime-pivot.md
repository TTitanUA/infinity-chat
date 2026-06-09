# AI Interactive Story Agentic Runtime Pivot

Дата: 2026-06-04

Обновлено: 2026-06-10 после legacy-summary routing cleanup.

Статус: дизайн pivot-а утвержден и остается источником правды для направления `AI Interactive Story`.
Старые stage-планы после консолидации должны быть сведены в legacy summary и удалены из активного дерева
документации.

Источники контекста:

- `F:\projects\simple-story\00docs\TURN_AND_AGENT_LOD_DESIGN.md`
- `F:\projects\simple-story\00docs\NPC_PSYCHE_AND_KNOWLEDGE_DESIGN.md`
- `F:\projects\simple-story\00docs\CONTEXT_AND_NPC_DESIGN.md`
- `00docs/ai-interactive-story-story-first-guardrails.md`
- текущие `infinity-chat` Story планы и runtime stages.

## 1. Pivot Summary

`AI Interactive Story` больше не строится вокруг всеведущего narrator-а, который сам ведет всех персонажей. Базовая единица сцены теперь актор: персонаж в сцене, управляемый либо игроком, либо персональным AI-контроллером.

Главный сдвиг:

```text
old: user input -> narrator thinks for everyone -> final prose
new: user input -> planner -> personal agents -> composer -> final writer -> extractor
```

Финальный писатель больше не думает за всех персонажей. Он получает уже принятые решения акторов и занимается прозой, ритмом и связностью. Это должно уменьшить галлюцинации и drift, потому что каждый AI-вызов получает короткий, релевантный и субъективный контекст, а не огромную всеведущую простыню.

Целевой эффект:

- сцены становятся живее за счет отдельных персональных решений;
- контекст каждого вызова режется сильнее;
- приватные знания и ошибки восприятия становятся структурными, а не промптовой просьбой;
- финальная проза остается одним пером, чтобы не разваливать стиль;
- debug показывает, почему ход получился именно таким.

## 2. Actor And Controller Model

В сцене больше нет концептуального деления на разные сущности `player` и `NPC`. Есть акторы, и у каждого актора есть контроллер.

```text
actor = character entity + scene role + controller
controller = player | ai-personal
```

`player` означает, что действие выбирает пользователь. `ai-personal` означает, что действие выбирает изолированный персональный агент этого персонажа.

Старое поле вида `npcAgents` считается устаревшим. Вместо него сцена хранит полный список участников с назначением контроллера:

```text
actors:
- Мила: player
- Макс: ai-personal
- Лена: ai-personal
```

Если персонаж присутствует в сцене, он является актором. Даже если он молчит, его AI-контроллер может вернуть `observe` или `no-op`, внутреннюю реакцию, заметку, изменение внимания или попытку управления образом. Молчание тоже поведение, а не отсутствие системы.

## 3. Player Input And OOC

Ввод пользователя разделяется простым классическим синтаксисом:

```text
обычный текст -> действие или реплика player-controlled персонажа
(OOC: ...)    -> авторская или режиссерская заметка
```

Пример player action:

```text
Я отвожу взгляд и делаю вид, что не заметила паузу Макса.
```

Пример OOC:

```text
(OOC: Пусть сцена станет напряженнее, но без прямого конфликта.)
```

Смешанный ввод разрешен:

```text
Я улыбаюсь Максу, но не отвечаю сразу.
(OOC: Подтолкни Лену к ревности, но пусть она это скрывает.)
```

Runtime разделяет такой ввод на:

```text
playerAction = "Я улыбаюсь Максу, но не отвечаю сразу."
oocDirective = "Подтолкни Лену к ревности, но пусть она это скрывает."
```

OOC поступает в planner и composer как авторская поправка. Он не должен попадать в финальную прозу как реплика или действие персонажа. Позже UI-макросы могут просто вставлять `(OOC: ...)` или строить поверх него более удобные команды.

## 4. Turn Pipeline

Целевой ход состоит из отдельных стадий:

```text
1. Input classifier
   разделяет playerAction и oocDirective.

2. Planner
   видит объективный scene state, OOC, playerAction и список акторов.
   Решает beat, focus, порядок, ограничения и тон.
   Не пишет прозу и не играет за персонажей.

3. Personal agent x active AI actor
   каждый AI-актор получает только свой субъективный контекст.
   Возвращает action, intent, line, feeling, noticed, imageIntent или no-op.

4. Composer
   сводит playerAction и outputs агентов в согласованный event frame.
   Решает порядок, совместимость действий, перебивания и фактический исход.

5. Final writer / describer
   пишет конечный текст сцены по event frame.
   Не изобретает скрытые мотивации и крупные факты сверх frame.

6. State extractor
   обновляет scene state и предлагает psyche, phantom, belief, sentiment,
   memory и canon candidates.
```

Разделение ответственности:

```text
planner   = куда двигаем beat
agent     = что хочет или делает конкретный персонаж
composer  = что реально сложилось из действий
writer    = как это звучит в тексте
extractor = что изменилось в состоянии
```

Финальный writer остается нужен, потому что проза, темп, сцепление реплик и читаемость должны быть в одном стиле. Но writer больше не является центральным мозгом сцены.

## 5. Personal Agent Output

AI-контроллер персонажа возвращает структуру, а не готовую финальную прозу:

```json
{
  "action": {
    "verb": "observe",
    "target": ""
  },
  "intent": "сделать вид, что пауза ничего не значит",
  "line": "Все нормально. Просто устала.",
  "feeling": "ревнует, но старается не показать",
  "noticed": "Макс слишком быстро посмотрел на Лену",
  "imageIntent": {
    "audience": "Макс",
    "about": "self",
    "desiredShift": "пусть считает, что мне безразлично",
    "method": "сдержанная улыбка и короткий ответ"
  }
}
```

Поля:

- `action` - механическое или наблюдаемое действие, если стадия поддерживает action matching.
- `intent` - смысл и манера ближайшего поведения.
- `line` - опциональная реплика голосом персонажа.
- `feeling` - приватный сигнал о внутренней реакции персонажа.
- `noticed` - что персонаж заметил из доступного ему восприятия.
- `imageIntent` - попытка изменить фантом себя или другого в глазах аудитории.

В первом runtime slice `imageIntent`, `feeling` и `noticed` могут только попадать в composer/debug и не обязаны сразу писать полноценное хранилище психики. Но схема должна существовать с первого дня, чтобы pipeline был готов к фантомам.

## 6. Phantom And Psyche Model

Фантомы и психика являются ядром целевой модели, но их полное хранилище внедряется после нового runtime loop.

У персонажа есть:

```text
objective character canon
- имя, базовое описание, публичные черты
- объективные связи и статусы
- реальные текущие состояния, если они известны системе

private self
- закрытые черты
- цели, страхи, желания, взгляды
- внутреннее состояние

subjective overlays
- beliefs: что персонаж считает правдой
- phantom views: каким он видит других персонажей
- sentiments: что он чувствует к другим
```

Правило доступа для AI agent `X`:

```text
X видит:
- все свое self
- публичный слой сцены
- свои beliefs
- свои фантомы других персонажей
- свои sentiments

X не видит:
- чужие private self
- объективную правду, если X ее не знает
- чужие фантомы
- чужие sentiments
```

Фантом трактуется широко: это не только внешность, а вся субъективная модель другого персонажа в голове наблюдателя. В фантом входят предполагаемые мотивы, слухи, ошибочные выводы, устаревшая информация, подозрения, социальная оценка и интерпретация поведения.

Роли слоев:

```text
relationship = публичный или социально признанный факт связи
sentiment    = что один персонаж реально чувствует к другому
phantom      = каким один персонаж представляет другого
```

Это дает драму: публично персонажи друзья, внутри есть ревность; публично знакомые, но в фантоме одного другой уже опасен; объективно персонаж скрывает страх, но другой заметил трещину.

## 7. Image Management

Персонажи осознают социальную природу фантомов на уровне мира. Они понимают, что другие люди составляют о них мнение, могут ошибаться, верить слухам, читать внешние признаки, подозревать мотивы и менять отношение после сцен.

Поэтому AI-агент персонажа может действовать не только ради прямой цели, но и ради изменения образа.

Типы image management:

```text
self-image
- казаться спокойным
- казаться слабее или сильнее
- скрыть ревность, страх, вину
- вызвать доверие или жалость

other-image
- выставить другого виноватым
- защитить репутацию другого
- посеять сомнение
- усилить чужую привлекательность, опасность или неловкость

group-image
- повлиять на мнение нескольких присутствующих персонажей
- создать общий слух как story/codex candidate
- изменить публичное впечатление внутри сцены без gameplay rank/status resolver
```

`imageIntent` не гарантирует успех. Composer/writer могут описывать неоднозначное восприятие, а
review-first helpers могут предложить phantom changes, если есть публично видимые основания. Это не
скрытый social-resolution pass.

Возможные нарративные варианты восприятия:

```text
accepted reading = аудитория могла поверить
uncertain reading = аудитория могла сомневаться, но не быть уверенной
resisted reading = аудитория могла не принять попытку образа
exposed reading = попытка могла раскрыть больше, чем скрыла
split audience = разные персонажи могли воспринять попытку по-разному
```

Это язык для composer/writer/extractor, а не обещание игрового резолвера. В `infinity-chat` не строим
броски, social skills, social stats или deterministic contests для image management. Достаточно
структурно передавать `imageIntent`, показывать его в debug и создавать review-first proposals там, где
пользователь хочет сохранить изменение фантома.

## 8. What Becomes Legacy

Старая концепция считается устаревшей там, где она конфликтует с pivot-ом.

Superseded:

```text
narrator as central brain
- narrator сам думает за всех персонажей
- narrator получает слишком много объективного канона
- narrator решает мотивации NPC из общего контекста

optional NPC agents
- NPC-agent больше не opt-in украшение
- если персонаж AI-controlled, у него есть personal solver по умолчанию

npcAgents as separate scene field
- вместо participants + selected NPC agents
- новая модель: actors + controller assignment

director/player ambiguity
- пользовательский ввод больше не смешивает действие персонажа и авторскую поправку
- OOC отделяет author note

single-pass narrative generation
- уходит модель user input -> narrator prose
- приходит pipeline planner/agents/composer/writer/extractor
```

Reusable foundation:

```text
scene lifecycle
- preparation -> play -> completion review
- manual canon promotion остается

Codex/ref_slug
- character/location/entity references остаются
- строгие ref_slug границы полезны для actor assignment и фантомов

story debug
- становится важнее: показывать planner, agent outputs, composer frame,
  writer result и extractor proposals

session-scoped state
- активная сцена не должна автоматически писать durable canon

character-agent isolation tests
- приватность остается, но станет базовой, а не optional MVP
```

## 9. Documentation Strategy

Старые `AI Interactive Story` документы не должны оставаться активными конкурирующими источниками правды.

После утверждения pivot-а legacy routing зафиксирован в
`00docs/ai-interactive-story-legacy-summary.md`.

Итоговое правило:

```text
1. Новая Story-работа стартует из pivot-а, subjective roadmap, story-first guardrails
   и live rework plan.

2. Старые rough/stage планы остаются историей и compatibility context.
   Они не являются approval для новых mechanics-heavy или narrator-centered работ.

3. Физическое удаление старых stage-планов можно делать только отдельным docs cleanup,
   после проверки ссылок. До удаления summary является маршрутизатором.
```

Очевидные кандидаты на консолидацию:

```text
00docs/ai-interactive-story-product-spec.md
00plans/ai-interactive-story-rough-plan.md
00plans/ai-interactive-story-stage-1-product-spec-and-acceptance.md
00plans/ai-interactive-story-stage-2-enable-story-project-creation.md
00plans/ai-interactive-story-stage-3-scene-preparation.md
00plans/ai-interactive-story-stage-4-story-runtime-skeleton.md
00plans/ai-interactive-story-stage-5-lightweight-mechanics-state.md
00plans/ai-interactive-story-stage-6-story-ui-mvp.md
00plans/ai-interactive-story-stage-7-character-agent-mvp.md
00plans/ai-interactive-story-stage-8-codex-read-write-ui.md
00plans/ai-interactive-story-stage-9-story-context-runtime.md
00plans/ai-interactive-story-stage-10-scene-completion-canon-update.md
00plans/ai-interactive-story-stage-11-session-memory-extraction.md
00plans/ai-interactive-story-stage-12-narrative-semantic-retrieval.md
00plans/ai-interactive-story-stage-13-polish-docs-e2e.md
```

Соседние планы классифицированы в legacy summary:

```text
00plans/ref-slug-ai-references-plan.md
00plans/story-groups-faction-implementation-plan.md
00plans/story-profile-fields-implementation-plan.md
00plans/story-lines-readiness-audit-plan.md
00plans/story-scenes-editor-role-plan.md
```

## 10. Implementation Phases

Порядок внедрения:

```text
Phase 1: Agentic Runtime
- actors + controller assignment
- OOC input split
- planner
- personal agent calls
- composer event frame
- final writer/describer
- debug trace по всем стадиям

Phase 2: Subjective Context Model
- явное правило доступа для агента
- private/public character fields
- простые beliefs
- simple phantom view как структура, сначала manual или read-only
- sentiments как направленное отношение

Phase 3: Psyche And Phantom Updates
- extractor предлагает phantom/belief/sentiment updates
- imageIntent начинает менять фантомы аудитории
- noticed становится источником subjective knowledge
- completion review решает, что уходит в durable canon
```

Главное ограничение: сначала готовится новый runtime, потом глубокая психика. Полная модель фантомов не должна блокировать первый playable loop.

## 11. First Implementation Slice

Минимальный вертикальный срез должен доказать новую архитектуру, не строя сразу всю психику.

Состав slice:

```text
1. Scene actors
   подготовка сцены хранит actors:
   characterRefSlug + controller: player | ai-personal

2. Input split
   обычный текст = player action
   (OOC: ...) = planner directive

3. Planner
   короткий utility pass:
   beat, focus actors, constraints, tone, order hints

4. Personal agents
   для каждого ai-personal actor:
   субъективный, пока упрощенный контекст:
   self + public scene + known canon + simple private notes
   output:
   action/intent/line/feeling/noticed/imageIntent?

5. Composer
   начать можно с LLM-lite или детерминированной сборки:
   player action + agent outputs -> event frame

6. Writer/describer
   финальный prose pass по event frame
   с жестким правилом: не придумывать мотивации сверх frame

7. Debug panel
   показать:
   input split -> planner -> agent outputs -> composer frame -> final text
```

Что не входит в first slice:

```text
- полноценное хранилище фантомов
- сложные belief graphs
- социальные броски и skill contests
- расписания и LOD вне сцены
- автоматическое долговременное canon update
- полная чистка всех старых stage-планов в коде
```

Критерии успеха:

```text
1. Сцена с 1 player actor и 2 ai-personal actors генерирует ход через pipeline.
2. Каждый AI-персонаж принимает решение из изолированного контекста.
3. Writer пишет связный итог, не ведя всех NPC самостоятельно.
4. Debug показывает input split, planner, agent outputs, composer frame и final text.
5. (OOC: ...) влияет на planner/composer, но не попадает как реплика или действие персонажа.
6. imageIntent виден в agent output/debug, даже если phantom storage еще не реализован.
```

## 12. Product Principles After Pivot

- Все персонажи в сцене управляемы: либо игроком, либо персональным AI.
- NPC agents больше не optional spice, а базовый controller для AI-controlled actors.
- Финальная проза не должна быть центральным местом принятия решений.
- Субъективный контекст важнее всеведущего контекста.
- Фантомы являются драматическим полем субъективного восприятия, а не пассивной заметкой.
- Психика внедряется после runtime, но runtime сразу должен иметь поля и debug для psyche signals.
- Debug является обязательной продуктовой поверхностью, потому что без него невозможно настраивать agentic pipeline.
- Scene memory и durable canon остаются разделенными; активная сцена не пишет durable canon автоматически.

## 13. Open Decisions For Implementation Plans

Эти решения не блокируют pivot, но должны быть закрыты в implementation plan:

- точная shared-схема `StorySceneActor` и миграция старых `participantRefSlugs`/`npcAgentRefSlugs`;
- будет ли composer первым LLM-lite проходом или детерминированной сборкой с последующей нормализацией;
- точная JSON-схема planner output;
- точная JSON-схема personal agent output и обязательность `feeling`/`noticed`/`imageIntent`;
- формат event frame для writer;
- какие старые runtime таблицы чистить сразу, а какие оставить до миграции данных;
- как показывать pipeline debug в существующем `StorySceneScreen`;
- какие legacy docs удалять первым шагом, а какие оставить до завершения кода.

## 14. Self-Review

- Документ фиксирует вариант полного pivot-а, а не параллельного runtime.
- `OOC` закреплен как основной способ отделить author note от player action.
- Фантом, sentiment и relationship разведены по ролям.
- Image management включен в ядро модели, но не блокирует first runtime slice.
- Первый slice строит pipeline хода до полной психики.
- Старые документы должны быть сведены в legacy summary и удалены из активного дерева после отдельной классификации.
