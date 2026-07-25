# Завершение сцены: экран сбора с прогрессом по секциям

Запрос пользователя (2026-07-25): кнопка «Завершить сцену» сейчас запускает один синхронный RPC
`storyScenes:complete` на ≤9 последовательных LLM-вызовов под локом сессии («жмём и идём курить
на 5 минут, молясь»). Нужно: по кнопке — сразу переход на экран завершения (или вернуться назад);
там вручную запускается сбор, виден прогресс по секциям, упавшую секцию можно пересобрать.

Решения пользователя: сбор ведёт КЛИЕНТ с экрана (партиалы персистятся посекционно; ушёл с
экрана — пауза, вернулся — «Продолжить сбор»); «Отменить сбор» СБРАСЫВАЕТ партиалы начисто.

## Текущий пайплайн (разведано)

`storyScenes:complete` (story-scenes-service.ts:740-928), всё под
`withSessionMessageOrderLock`, единственный персист в самом конце:
1. Гарды: фаза ready|playing, подготовка подтверждена, нет активного хода, последний ход не user.
2. `resolveCompletionTurnCount` (0 LLM).
3. `ensureCompletionTailCheckpoint` — 1 LLM (ровно один чекпоинт-хвост, режим completion).
4. `buildStorySceneCompletionReview` — 0 LLM (память: promotions/reflections, существующие
   события, source, fallback-итог).
5. `resolveCompletionSceneSummary` — 1 LLM (graceful fallback на стич).
6. `resolveCompletionCanonEvents` — 1 LLM (нужны sceneSummary + turnCount; droppedCount).
7. `extractCompletionCodexCandidates` — Promise.all из 6 НЕЗАВИСИМЫХ экстракторов по 1 LLM:
   canonFacts (доп. вход canonEvents), storylineUpdates, relationChanges,
   attributeChanges(+forwards), beliefChanges, phantomChanges. Изоляция ошибок уже есть
   (safeExtract → status ok|skipped|failed → codexExtractionIssues).
8. Дедуп фактов vs события, сборка `storyCompletionReviewPacketSchema`, phase='completed'.

Зависимости: tail-checkpoint → sceneSummary → {canon-events → canon-facts; 5 остальных}.

## Дизайн

### Модель

- Новая фаза сцены `completing` (storyScenePhaseSchema): «идёт сбор итогов» — ходы и правки
  сцены заблокированы; выйти можно отменой сбора (→ playing) или финализацией (→ completed).
- `settings.story.completionGathering` (zod, strict):
  `{version:1, id, startedAt, updatedAt, sourceLastMessageId, turnCount,
    sections: {<id>: {status: 'pending'|'done'|'failed', error?, updatedAt}},
    partials: {sceneSummary?, canonEvents?+droppedCount?, canonFacts?+rawCount?,
      storylineUpdates?, relationChanges?, attributeChanges?+attributeForwards?,
      beliefChanges?, phantomChanges?}}`.
  Статуса 'running' в персисте НЕТ — in-flight знает только клиент (упавший сервер не оставляет
  зависших статусов). Протухание партиалов невозможно по построению: в фазе completing ходов
  нет, отмена всё сбрасывает.
- Секции (9): `tail-checkpoint`, `scene-summary`, `canon-events`, `canon-facts`, `storylines`,
  `relations`, `attributes`, `beliefs`, `phantoms`.

### Каналы

- `storyScenes:startCompletionGathering` — гарды головы нынешнего complete(); phase→completing,
  инициализация gathering (все секции pending). Идемпотентен, если уже completing.
- `storyScenes:runCompletionSection {section}` — прогнать одну секцию: проверка зависимостей
  (по statuses), LLM БЕЗ лока, затем персист партиала read-merge-write ПОД
  withSessionMessageOrderLock (клиент запускает 5 кодекс-секций параллельно — персисты
  сериализуются локом). Ошибка секции → status failed + error (RPC отвечает ok со стейтом).
- `storyScenes:cancelCompletionGathering` — phase→playing, gathering удаляется.
- `storyScenes:finalizeCompletionGathering` — требует tail-checkpoint и scene-summary done;
  упавшие/пропущенные остальные → пустые массивы + codexExtractionIssues (как сегодняшний
  graceful). Внутри: buildStorySceneCompletionReview + сборка пакета из партиалов (дедуп
  фактов, forwarded-рефлексии) → phase completed + completionReview, gathering удаляется.
- Чтение стейта — без нового канала: gathering едет в settings.story (sessions.get).
- Старый `storyScenes:complete` ПЕРЕДЕЛЫВАЕТСЯ внутри на те же секции-раннеры (один код):
  гарды → прогон всех секций в памяти → финализация одним персистом. Поведение для CLI/headless
  идентично прежнему.

### Сервер: модуль секций

`packages/server/src/story/story-completion-gathering.ts`: чистые раннеры секций
(вход: deps + контекст + партиалы, выход: партиал секции), общие для новых каналов и
complete(). Логика выдирается из complete()/resolveCompletion* без изменения поведения.

### Фазовые точки `completing` (карта разведки)

Сервер: requirePlayableStoryScene (messages.ts:299) — своё сообщение «идёт сбор итогов»;
requirePreparedScene (story-runtime-context.ts:237); гейты правок сцены
(story-scenes-service.ts:378,415,524,605,637 — блокировать и completing);
COPILOT_SCENE_PHASE_ORDER (copilot-project-snapshot.ts:129 — компилятор заставит);
story-readiness-checklist.ts:79; memory-extraction-worker.ts:331 (completing скипается — ок).
Веб: story-session-model.ts (isPlayable=false, новый isCompleting; композер — баннер «Идёт
сбор итогов» + кнопка на экран завершения); story-project-dashboard-model.ts:42 (whitelist
групп — добавить completing к playing-группе с бейджем); i18n лейбл фазы.

### UI

- «Завершить сцену» → БЕЗ RPC, навигация на `/projects/$id/sessions/$id/completion`.
- Экран completion: третье состояние (нет pending-ревью): панель сбора —
  intro («Сбор не запускался», [Собрать итоги сцены] [Вернуться к сцене], предупреждение о
  заморозке) → после старта список секций (паттерн прогресса копайлота: LoaderCircle на
  активной, StatusDot done/failed, у failed кнопка «Повторить»), [Отменить сбор],
  при частичных фейлах [Завершить с пропусками]. Все done → авто-финализация → экран сам
  показывает существующий редактор ревью.
- Клиент-оркестратор (модель): tail-checkpoint → scene-summary → canon-events →
  параллельно 6 кодекс-секций (canon-facts после canon-events) → финализация.
  «Продолжить сбор» после возврата на экран = прогнать pending/failed заново.

### Тесты

- shared: схема gathering, фаза completing.
- server: раннеры секций (изоляция, зависимости), start/cancel/run/finalize (гарды, merge под
  локом, финализация с пропусками = codexExtractionIssues), complete() эквивалентность
  (пакет из секций == прежний), фазовые гейты (ход в completing отклоняется).
- web: модель оркестратора (порядок, ретрай, продолжение), экран (три состояния), композер.
- Live: сцена 30+ ходов на dev 17010 — старт, наблюдение секций, искусственный фейл секции +
  ретрай, отмена, повторный сбор, финализация, существующее ревью открывается.

## Статус

- [x] Разведка (2026-07-25, две карты: сервер + фронт).
- [x] Ф1 сервер (2026-07-25): shared-схемы (+'skipped'-статус секции, resumePhase), секции-раннеры
  и сборка пакета в story-scenes-service, 4 канала, rework complete() на общие секции (мёртвые
  resolveCompletion*/safeExtract* вычищены), фазовые гейты completing (ходы/нарратор/5 правочных
  каналов/копайлот-порядок). Готчи, найденные тестами и закрытые: console.warn-диагностика фейла
  секции (для CLI-пути это единственный след ошибки), защитный `?? []` на attributes.forwards.
- [x] Ф2 фронт (2026-07-25): транспорт (4 канала + StoryScenesBridge), панель сбора (интро →
  прогресс секций → ретрай/отмена/«с пропусками» → авто-финализация), оркестратор-модель (волны из
  карты зависимостей, «последний ответ — истина»), заморозка композера с баннером, дашборд/список
  сцен/i18n «Завершается». Попутный баг: гейт ProjectSessionScreen отправлял completing-сцену на
  экран ПОДГОТОВКИ (isPlayable/isReadOnly не знали completing) — закрыт.
- [x] Ф3 тесты (2026-07-25): 156 server/shared (включая live-Postgres гард ходов) + 175 app;
  1 легитимный skip (мок summaries не отражает createSummary — инфра, не продукт).
- [x] Live (2026-07-25, dev 17010): браузерный happy-path (интро → 4 волны с живыми статусами →
  авто-финализация → степ-редактор с реальными извлечениями), отмена, продолжение после ухода с
  экрана; headless-смоук на «Контрольном прогоне 3»: гейт зависимостей, партиал итога, заморозка
  правок, отмена без следов.
