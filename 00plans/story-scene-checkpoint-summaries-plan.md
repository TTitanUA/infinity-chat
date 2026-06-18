# Story Scene Checkpoint Summaries — статус (свёрнуто)

> Исходный пошаговый план реализации выполнен и свёрнут 2026-06-18. Фича построена; её **дальнейшая
> судьба не решена** — см. `00docs/backlog.md` → B6 (turn-loop v2 предполагает, что чекпоинты, вероятно,
> не нужны: эпизодическую запись ведут `beats` памяти сцены). Дизайн-источник:
> `00docs/story-scene-checkpoint-summaries-design.md`.

**Что построено:** редактируемые чекпоинт-сводки на запечатанные диапазоны в 2 хода, хранятся в
`summaries` (`kind='range'`, `metadata_json.domain='story-scene-checkpoint'`); фоновый воркер
(`story.scene.checkpoint.summary`), сервис `story-scene-checkpoints-service`, диалог «Сводки сцены» в
UI сессии, интеграция в завершение сцены. Ключевые модули: `story-scene-checkpoint-ranges.ts`,
`story-scene-checkpoint-summarizer.ts`, `story-scene-checkpoint-worker.ts`.

**Открытый хвост:** (1) решить keep/remove под v2 (backlog B6); (2) в старом плане один шаг сборки
итоговой сводки на завершении (Task 4 Step 2) остался без отметки — при решении «оставить» проверить,
что completion действительно собирает текст из чекпоинтов, а не из сырого транскрипта.
