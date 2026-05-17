# Бесконечная сессия AI-чата с настраиваемой памятью для локальных OpenAI-compatible моделей

## Краткий вывод

* Реализовать UX «одной бесконечной сессии» поверх локальных моделей с ограниченным контекстным окном технически реально, но требует многослойной системы памяти, аккуратного промпт‑менеджмента и управления качеством моделей.[^1][^2]
* Большинство компонентов (RAG, векторная память, структурированная БД фактов, event‑sourcing, knowledge graph, memory‑агент) можно реализовать полностью локально, используя OpenAI‑совместимые эндпоинты (Ollama, LM Studio, llama.cpp server, LocalAI, vLLM и т.п.).[^3][^4][^5]
* Главные ограничения: небольшое контекстное окно и слабое следование инструкциям у многих локальных LLM, отсутствие стабильного tool/JSON‑mode, повышенная латентность и требования к VRAM/RAM.[^6][^7]
* Есть уже несколько open‑source решений, которые частично реализуют нужную архитектуру (Letta/MemGPT, LibreChat Memory, Open WebUI плагины памяти, LM Studio Persistent Memory, Flowise + Mem0, LlamaIndex Memory). Они демонстрируют, что концепция практически применима и для локальных моделей.[^2][^8][^9][^10][^1]
* MVP с гибкой ручной памятью, подтверждением сохранения, раздельными scope (user/world/character/session) и векторным поиском вполне реалистичен на локальном стеке; сложнее — устойчивый agentic memory manager и knowledge graph с автоподдержкой.[^11][^12][^13][^14]

***

## Техническая реализуемость и ограничения локальных LLM

### UX «бесконечного чата» поверх ограниченного контекста

* Паттерн «LLM OS»/MemGPT предполагает разделение памяти на несколько уровней (core persona + user info + archival vector DB) и активное «пейджингование» данных в/из контекстного окна; Letta строит вокруг этого полноценный фреймворк для stateful‑агентов.[^1][^11]
* LlamaIndex Memory реализует короткую FIFO‑очередь сообщений как short‑term memory и long‑term memory blocks (Static, FactExtraction, VectorMemory) с приоритизацией при переполнении контекстного окна, что фактически даёт основу для «бесконечной» сессии.[^2]
* Flowise и LangChain предлагают несколько типов памяти (buffer, buffer window, summary, vector store) и позволяют комбинировать sliding window, суммирование истории и семантические воспоминания — стандартная практика для построения долговременных чатов.[^15][^16][^17]

Вывод: UX одного бесконечного чата поверх ограниченного контекста уже реализован в нескольких фреймворках и доказал свою работоспособность; перенос этих паттернов на локальные OpenAI‑совместимые модели реалистичен.

### Ограничения локальных моделей

Основные факторы:

* **Размер контекста**: типичные локальные модели (Llama‑3, Qwen, Mistral, Gemma в GGUF/Quant) дают 8k–32k токенов, более длинные варианты дороже по VRAM и латентности.[^7][^6]
* **Следование инструкциям**: локальные модели хуже следуют сложным системным промптам и правилам сохранения/извлечения памяти, чем GPT‑4‑класс; многие require более жёстких форматов промптов и примеров (few‑shot) для стабильного поведения.[^17][^6]
* **Tool / function calling**: не все OpenAI‑совместимые серверы корректно реализуют `tools`/`functions` — для AnythingLLM прямо отмечено отсутствие поддержки function calling в OpenAI‑совместимом режиме, аналогичные ограничения встречаются в ряде backend'ов.[^18]
* **JSON‑mode**: у части локальных моделей нет строгого JSON‑mode, приходится использовать schema‑prompting, regex/JSON repair и post‑validation, что важно для memory‑экстрактора и agentic manager'а.[^17]
* **Latency и ресурсы**: SillyTavern рекомендует, например, 3000‑ю NVIDIA с ≥6 GB VRAM для локального inference; AnythingLLM официально допускает вынесение LLM на отдельную машину по API, что отражает ресурсную тяжесть.[^6][^7]
* **Embeddings**: локальные embedding‑модели (например, Granite/Ollama, Instructor, BGE) могут работать полностью локально; Haystack, LlamaIndex, RAGFlow и LocalGPT показывают полноценный локальный RAG‑пайплайн с локальными эмбеддингами и векторными БД.[^19][^4][^20][^5]

Вывод: все базовые кирпичики (LLM, эмбеддинги, векторный стор, БД) доступны локально; основная проблема — качество следования сложным правилам и устойчивость tool/JSON‑интерфейсов.

***

## Типы памяти и их реализация

### Краткосрочная память и rolling summary

* Short‑term память обычно реализуется как буфер последних N сообщений (BufferMemory, BufferWindowMemory), что позволяет держать локальный контекст диалога в пределах окна.[^16][^15]
* Conversation Summary / Conversation Summary Buffer Memory используют отдельный LLM‑вызов для периодического сжатия истории в абстрактный summary, который затем подмешивается к prompt'у вместо «сырых» сообщений.[^16][^17]
* LlamaIndex Memory имеет FIFO‑очередь сообщений и механизм автоматического «flush» блока последних X сообщений в long‑term memory при переполнении, с возможностью дополнительной обработки (fact extraction).[^2]

Реализация локально: достаточно хранить историю в БД/лог‑журнале и иметь воркер, который по порогу длины вызывает локальную модель для генерации summary.

### Долгосрочная семантическая память (vector DB)

* Стандартный паттерн RAG: локальный embedding‑модель → vector store (Chroma, Milvus, Zilliz, Qdrant) → similarity search; показан в Haystack, LocalGPT, RAGFlow.[^21][^4][^22][^19]
* LlamaIndex VectorMemoryBlock и Flowise + Mem0 интеграции демонстрируют, как использовать vector store именно как память чата, а не только как документационный RAG.[^8][^2]
* LM Studio Persistent Memory плагин хранит факты, предпочтения, проекты и заметки в локальной SQLite и ранжирует их на основе семантической релевантности (TF‑IDF), давности, уверенности и частоты доступа — по сути, это семантическая память с decay и scoring.[^10]

Локально: использовать любую векторную БД (или faiss/HNSW‑индекс в процессе) + локальный embeddings‑endpoint (Ollama/свой HTTP сервер).

### Структурированная память (факты, персонажи, мир, цели)

* LibreChat User Memory реализует key/value‑store с persistent user‑specific информацией, которая инжектируется на каждый запрос как структурированный контекст (например, `user_preferences`, `learned_facts`).[^9]
* LlamaIndex FactExtractionMemoryBlock автоматически извлекает факты из истории и сохраняет их как структурированные records, которые затем подмешиваются по приоритетам.[^2]
* LM Studio Persistent Memory вводит категории (`fact`, `preference`, `project`, `note`, `instruction`, `relationship`, `context`) и scope (`global`, `project`, `session`), что близко к желаемой схеме user/character/world/project.[^10]

Реализация: отдельная БД (например, Postgres/SQLite) со схемами `users`, `characters`, `worlds`, `facts`, `rules`, `goals`, с возможностью ручного редактирования и автозаполнения через memory‑экстрактор.

### Эпизодическая память (сцены, события)

* В работах по agentic memory и LangGraph выделяют эпизодическую память как отдельный слой — хранение прошлых эпизодов, задач, сцен.[^12][^23]
* A‑MEM (Agentic Memory) строит сеть заметок с контекстными описаниями, ключевыми словами, тегами и ссылками между ними, что фактически соответствует эпизодам/событиям.[^13]
* Zep реализует временно‑осознанный knowledge graph, агрегирующий как неструктурированные диалоги, так и структурированные бизнес‑данные; используется для cross‑session synthesis и долгосрочного контекста.[^14]

Реализация: таблицы `episodes`/`scenes` с полями `time`, `participants`, `summary`, `tags`, плюс vector‑индекс по summary для поиска релевантных эпизодов.

### Graph memory / knowledge graph

* A‑MEM и Zep демонстрируют использование knowledge graph (Graphiti) для хранения памяти агента: узлы‑заметки/факты, рёбра‑отношения, временная ось.[^13][^14]
* В контексте персонажей/мира для ролевых игр это естественно: граф персонажей, мест, предметов, квестов и их связей.

Локально: можно использовать Neo4j/ArangoDB/TypeDB или упрощённый граф поверх SQL (таблицы `nodes`/`edges`). Начать можно с минималистичного варианта: `characters`, `locations`, `items`, `relations`.

### Pinned memory / постоянные правила и scopes

* LibreChat Memory позволяет задавать `validKeys` и токен‑лимиты, а также вручную добавлять/удалять записи — фактически pinned‑memory для каждого пользователя.[^9]
* LM Studio Persistent Memory определяет `global`/`project`/`session` scope с разной долговечностью и автоинъекцией только релевантных записей; `global` используется для постоянных инструкций и предпочтений.[^10]
* Flowise + Mem0 и подобные интеграции используют `userId`/`projectId`/`orgId` для разделения memory scope.[^8]

Это напрямую ложится на идею отдельных пространств памяти для пользователей, миров, персонажей, проектов и сессий.

***

## Механики записи в память

### Автоматическое извлечение фактов

* LlamaIndex FactExtractionMemoryBlock делает именно это: принимает блок истории, извлекает факты и сохраняет их как long‑term memory.[^2]
* Dify использует «conversation variables» как внешний memo: LLM сам решает, что стоит сохранить как факт/предпочтение, и затем это доступно независимо от контекстного окна.[^24][^25]
* LM Studio Persistent Memory использует auto‑extraction с ранжированием и decay; память хранится в SQLite и полностью локальна.[^10]

Реализация: отдельный «memory extraction» вызов (через тот же локальный LLM или более надёжную модель) с JSON‑схемой `facts`, `preferences`, `rules`, `episodes`, который затем валидируется кодом и записывается в БД.

### Подтверждение перед сохранением и правила сохранения

* LibreChat Memory допускает ручное добавление/редактирование/удаление записей пользователем через UI, а также ограничение типов ключей, которые можно сохранять — это уже зачатки политики `запоминай только X`.[^9]
* Dify и похожие системы позволяют включать/отключать memory и настраивать, какие переменные считать долговременными; плюс есть UI для управления conversation variables.[^25][^24]
* LM Studio Persistent Memory даёт UI/настройки категорий и scopes, позволяя пользователю выбирать, что является долговременным знанием, а что временным контекстом.[^10]

Для требуемого уровня контроля потребуется собственный UI‑слой: при детекте кандидатов в память нужно показывать пользователю diff/форму и просить подтвердить, отклонить или отредактировать.

### Ручное редактирование, версионирование и защита от загрязнения

* LibreChat прямо поддерживает ручное редактирование и удаление memory entries; также можно включать/выключать память для чата.[^9]
* LM Studio плагин хранит память в одной локальной SQLite, что даёт возможность классического версионирования/backup/restore через стандартные механизмы БД.[^10]
* A‑MEM и Zep решают проблему «загрязнения» через более сложные scoring/связи и эволюцию памяти, но это уже исследовательский уровень.[^14][^13]

Практически: 

* все записи в память идут через централизованный memory‑service, который пишет в event log `memory_events` (create/update/delete) с ревизиями;
* рабочий snapshot памяти — материализованное представление (views/кеш), которое можно откатить к предыдущему состоянию;
* флаги «подозрительная запись» (конфликт с уже существующими фактами, низкая confidence и т.п.).

***

## Механики извлечения памяти

### Семантический поиск и фильтрация

* RAG‑фреймворки (Haystack, LocalGPT, RAGFlow) используют стандартный pipeline: embedding → similarity search → rerank (опционально) → ограничение по количеству токенов.[^4][^22][^19][^21]
* LM Studio Persistent Memory ранжирует память по композитному score (TF‑IDF similarity, recency decay, confidence, access frequency), что даёт пример сложного scoring для memory.[^10]
* Flowise интегрируется с внешним Mem0 memory‑сервисом, который предоставляет persistent memory с конфигурируемыми настройками и семантическим поиском.[^8]

Реализация: 

* отдельный retrieval‑слой, который принимает `query` (например, последний пользовательский месседж + краткий summary сцены) и возвращает N memory‑items из разных типов хранилищ;
* опциональный rerank (либо через маленькую reranker‑модель, либо через эвристический score по типу LM Studio).

### Контроль объёма и правил извлечения

* LlamaIndex Memory использует приоритеты memory‑блоков; при превышении лимита токенов блоки с более низким приоритетом отключаются.[^2]
* LibreChat позволяет задавать токен‑лимиты на память и контролировать включение/выключение memory для отдельных чатов.[^9]
* LangChain/Flowise используют `k` и другие параметры для ограничения количества возвращаемых контекстных элементов.[^15][^16]

Практически: 

* перед финальной сборкой prompt'а есть «context assembler», который, зная лимит токенов модели, выбирает subset памяти по приоритетам (pinned > structured facts > episodic summary > raw messages > vector snippets);
* конфликтные факты отмечаются и либо показываются пользователю, либо разрешаются через отдельный reasoning‑вызов.

***

## Архитектурные варианты

### 1. Простой MVP: буфер + векторная память + ручные заметки

**Идея:** минимальная система для «бесконечного чата» с:

* sliding window последних сообщений;
* векторной памятью «важных фрагментов»;
* ручной памятью пользователя (правила, лор, персонажи) без автоматического извлечения.

**Компоненты:**

* Chat backend (FastAPI/Node) с OpenAI‑совместимыми вызовами к локальному серверу (Ollama, LM Studio, llama.cpp server и т.п.).[^5][^3][^4]
* Message store (Postgres/SQLite, event log `messages`).
* Vector store (Chroma/Qdrant/FAISS) + embedding‑endpoint (локальный).[^20][^19][^4]
* Simple retrieval (top‑K по cosine similarity) и prompt‑assembler.
* UI: единый чат, панель ручной памяти (pinned rules, world/character facts) с CRUD.

**Плюсы:**

* Быстро реализуется; мало завязок на качество модели.
* Все компоненты легко держать локально.
* Пользовательский контроль памяти максимален (ручные записи).

**Минусы:**

* Нет автоматического извлечения и сложной логики сохранения.
* Риск, что пользователь не будет дисциплинированно вести ручную память.
* Конфликты фактов не обрабатываются автоматически.

### 2. MVP+ с автоматическим извлечением фактов

**Идея:** добавляется memory‑экстрактор, который предлагает пользователю сохранить новые факты/эпизоды.

**Компоненты:**

* Всё из MVP №1.
* Memory extraction service: вызов локальной LLM по схеме JSON (`facts`, `preferences`, `rules`, `episodes`) по батчам сообщений — аналог LlamaIndex FactExtractionMemoryBlock.[^2]
* UI для подтверждения/редактирования кандидатов в память.

**Плюсы:**

* Система сама предлагает что запомнить; меньше нагрузки на пользователя.
* Можно реализовать правила: «запоминать только настройки, предпочтения, лор» и т.п.

**Минусы:**

* Требуется более стабильное следование JSON‑схеме; некоторые локальные модели будут ошибаться.
* Появляется дополнительная латентность при извлечении и подтверждении.

### 3. Advanced: agentic memory manager + hierarchical summaries

**Идея:** отдельный memory‑агент управляет слоями памяти, строит summaries по сценам/главам/темам, решает, что сохранять и что доставать, используя эвристики и scoring.

**Компоненты:**

* Event‑sourcing: все сообщения и события памяти пишутся в журналы (`messages`, `memory_events`).
* Hierarchical summarization: периодические summary по «сценам»/дням/темам (отдельные записи `scene_summaries`).
* Agentic memory manager: отдельный агент (на той же LLM или более мощной), который:
  * анализирует новые события,
  * обновляет структурированную память,
  * создаёт/обновляет эпизоды,
  * пересчитывает приоритеты.[^23][^12][^13]

**Плюсы:**

* Наиболее близко к MemGPT/Zep‑классу систем; лучше масштабируется по длине истории.
* Можно реализовать автоматический контроль конфликтов и эволюцию памяти.

**Минусы:**

* Сильно зависит от качества модели и стоимости (локальной латентности).
* Проще реализовать при наличии более сильной модели (возможно, удалённый endpoint).

### 4. Hybrid: summary + vector + structured DB + knowledge graph

**Идея:** объединение нескольких типов памяти — то, что фактически делают Zep и продвинутые RAG‑системы.[^13][^14]

* Short‑term: sliding window.
* Mid‑term: hierarchical summaries (по сценам/главам/дням).
* Long‑term: vector memory.
* Structured: факты/правила/персонажи/миры.
* Graph: связи персонажей, предметов, задач, эпизодов.

**Плюсы:**

* Максимально богато по функциональности; хорошо подходит для RPG/roleplay/лонг‑терм сопровождения.

**Минусы:**

* Сложность реализации и поддержки.
* Требует аккуратного дизайна UI/UX для управления памятью и отладки.

***

## Плюсы и минусы ключевых подходов к памяти

### Характеристики подходов

| Подход | Плюсы | Минусы |
|-------|-------|--------|
| Rolling summaries | Простая реализация; малый объём контекста; хорошо для глобального фона | Потеря деталей и цитат; риск искажения при плохой модели | 
| Vector memory | Хороший семантический поиск; хорошо масштабируется; стандартные инструменты (Haystack, LlamaIndex, RAGFlow, LocalGPT) | Может возвращать нерелевантный или противоречивый контекст; требует тюнинга chunking и k | 
| Structured memory | Надёжно хранит факты, легко редактировать; хорошо для правил и лора; LibreChat/LM Studio уже используют key/value/категории | Требует схем и экстрактора; сложно автоматически поддерживать консистентность | 
| Graph memory | Отлично подходит для миров/игр/персонажей и сложных отношений; хорошо для задач с квестами и зависимостями; Zep/A‑MEM показывают выигрыши | Сложная реализация; сложно отлаживать и визуализировать; требует нетривиального извлечения и обновления | 
| Полный журнал истории | Максимальная точность и воспроизводимость; основа для event‑sourcing и оффлайн‑аналитики | Нельзя целиком помещать в prompt; требует индексации и summarization; растёт без ограничений | 
| Ручная память | Точная, контролируемая пользователем; не зависит от качества модели | Требует дисциплины пользователя и продуманной UX; покрывает не все случаи | 

[^19][^4][^14][^13][^2][^10]

***

## Обзор и сравнение open‑source решений

### Сводная таблица решений

| Проект | Локальные OpenAI‑совместимые endpoints | Persistent memory | Ручное редактирование памяти | Подтверждение перед сохранением | Scopes (user/character/world/…) | Типы памяти (vector/summary/structured/graph) | Расширяемость | Лицензия / активность | Подходит для игр/roleplay/MVP |
|--------|----------------------------------------|-------------------|-----------------------------|-------------------------------|--------------------------------|-----------------------------------------------|----------------|------------------------|--------------------------------|
| **Letta (MemGPT)** | Модель‑агностичен, работает через LLM endpoints, включая локальные при правильной конфигурации[^1][^11] | Да, core + archival (vector DB)[^1] | Да, core memory саморедактируемая; возможны API‑операции[^1] | Есть концепция self‑editing; явного UI‑подтверждения нет из коробки | Разделение persona/user; можно строить свои scopes поверх архитектуры | Vector DB + core structured memory; summaries через OS‑подход | Высокая, модульная архитектура | Open source, активный проект[^11] | Хорошая база для agentic/MemGPT‑подобного MVP |
| **Open WebUI** | Да, работает с Ollama и другими локальными backend'ами[^3][^26] | Базово: история + плагины памяти (SQLite, Met, N8N, Flowise, Mem0)[^3][^26] | Частично, зависит от выбранного memory‑плагина | Обычно нет явного подтверждения; можно реализовать через N8N/агентов | Scopes реализуются через chatId/agents; world/character — кастомом | Buffer, vector (через внешние memory‑нод/Met/SQL), возможно structured | Высокая, большое количество плагинов | Open source, очень активный проект | Можно использовать как UI‑фронтенд, но memory‑слой лучше свой |
| **SillyTavern** | Да, множество backend'ов: KoboldCPP, Ooba, OpenAI, OpenRouter и т.п.[^6] | Lorebooks/WorldInfo, плагины persistent memory (например, ArkhonMemoryST)[^6][^27] | Да, WorldInfo и параметры персонажей редактируются вручную | Обычно память добавляется без подтверждения; можно частично симулировать | Character/world через лорбуки и отдельные чаты | Structured (лоры, worldinfo) + history; vector/graph через внешние сервисы | Отлично расширяем через моды/скрипты | Open source, очень активен для RP‑комьюнити | Сильный кандидат для roleplay‑клиента поверх вашего backend |
| **LibreChat** | Да, поддерживает OpenAI‑совместимые endpoints, включая локальные[^9][^28] | Да, User Memory key/value store[^9] | Да, UI для ручного добавления/редактирования/удаления[^9] | Непрямая (через ручное управление); автоматическое — через memory‑агента | User‑level scope; остальные возможны как отдельные ключи/структуры | Structured key/value + обычная история; vector через внешние RAG‑интеграции | Достаточно высокая, есть MCP и плагины[^28] | Open source, активен | Хорошая база для MVP с ручной и простой авто‑памятью |
| **AnythingLLM** | Да, может подключаться к любым LLM по API, включая локальные; сам предоставляет OpenAI‑совместимый endpoint[^7] | Да, persistent knowledge‑base (RAG) и чат‑история | Ручное управление документами/коллекциями; память чата редактируется ограниченно | Подтверждение при загрузке документов; не при извлечении фактов | Scopes через workspaces/collections; персонажи/миры — кастомом | Vector RAG + история; structured ограничена | Средняя, основной фокус — RAG, не RP | Open source, активный проект; ограничения tools в OpenAI‑mode[^18] | Подходит как база для knowledge‑assistant, хуже для сложного RP |
| **Khoj** | Да, умеет работать с локальными LLM (Ollama и др.) и онлайн‑моделями[^29][^30] | Да, интеграция с личными документами, вебом; persistent «second brain» | Частично, через управление источниками/агентами | Явного подтверждения фактов нет; акцент на документо‑поиске | Scopes через агенты и источники (личный/рабочий и т.п.) | Vector RAG по документам + task/memory для агентов | Высокая; позиционируется как платформа агентов | Open source, активность хорошая[^29] | Больше «personal knowledge assistant», чем RP, но идеи применимы |
| **Dify** | Да, может работать с локальными LLM через OpenAI‑совместимые интерфейсы | Да, conversation memory и conversation variables[^24][^25] | Переменные можно видеть/редактировать; UX зависит от проекта | Можно реализовать подтверждение через workflow; базово авто | Scopes через приложение/пользователя/переменные | Buffer, variables (structured), RAG‑интеграции | Высокая, low‑code платформа | Open source, активное развитие | Подходит как low‑code backend, но UI под RP придётся сильно кастомить |
| **Flowise** | Да, работает с локальными LLM, через OpenAI‑совместимые ноды[^15][^8] | Да, память через Memory‑ноды и Mem0‑интеграцию[^15][^8] | Ручное управление — на уровне конфигурации; пользовательского UI мало | Можно через кастомные ноды и Mem0 (подтверждение — отдельный flow) | Scopes через sessionId/userId/projectId[^15][^8] | Buffer, summary, vector, Mem0 structured | Очень высокая; конструктор графов | Open source, активный | Отлично как оркестратор для memory‑графа, но не как конечный чат UI |
| **LlamaIndex** | Да, поддерживает локальные модели и embeddings; интеграции с OpenAI‑совместимыми endpoint'ами[^2] | Да, Memory class (short + long term blocks)[^2] | Ручное управление возможно через API; UI нет | Подтверждение — потребуется реализовать поверх API | Разные MemoryBlocks (static, fact, vector) можно привязывать к разным scopes | Summary + fact + vector blocks | Высокая, код библиотеки | Open source, очень активен | Сильная база для собственного memory‑слоя |
| **LangChain / LangGraph** | Да, через ChatOpenAI‑совместимые интерфейсы и локальные backend'ы[^16][^17][^23] | Да, множество memory‑типов и persistent history (SQL, vector)[^17][^23] | Управление — через ваш код; UI нет | Можно реализовать сложный пайплайн подтверждения | Scopes через sessionId/userId/graph‑state | Buffer/window/summary/vector, agentic/episodic memory[^12][^23] | Максимальная гибкость, много паттернов | Open source, очень активны | Хорошая основа для сложной agentic‑архитектуры |
| **Haystack** | Да, можно использовать локальные модели и embeddings; RAG только[^19][^20] | Persistent память — через document store и RAG | Ручное управление документами как памятью | Подтверждение при добавлении документов | Scopes через индексы/коллекции | Vector RAG | Средняя | Open source | Полезен для знания/доков, не как chat‑memory движок |
| **RAGFlow** | Да, поддерживает локальные модели; сильный RAG по документам[^21][^22] | Persistent документы и индексы | Ручное управление документами | Подтверждение при загрузке | Scopes через workspace/проект | Vector RAG с глубоким пониманием документов | Средняя | Open source, очень активен | Больше про документы, чем про RP‑память |
| **PrivateGPT / LocalGPT** | Да, полностью локальный RAG (модели + embeddings + Chroma)[^4][^5] | История сессий + векторная память по документам[^4] | Управление документами вручную | Нет подтверждения фактов из чата | Scopes через коллекции/индексы | Vector RAG + session buffer | Средняя | Open source | Можно позаимствовать RAG‑часть, но не достаточно для сложного RP |

***

## Риски и сложные проблемы

1. **Галлюцинации при записи и извлечении**
   * Любая система, где LLM сам решает, что сохранить и как интерпретировать память, подвержена галлюцинациям.[^12][^13]
   * Фреймворки типа A‑MEM и Zep пытаются снизить это за счёт scoring, связей и эволюции памяти, но полностью проблему не решают.[^14][^13]

2. **Противоречивые факты и дрейф личности**
   * Core‑memory (persona, world rules) может быть перезаписана поздними сообщениями; MemGPT/Letta явно поднимают проблему self‑editing persona.[^11][^1]
   * Нужны политики: какие слои памяти неизменяемы без явного подтверждения пользователя.

3. **Prompt injection через память**
   * Если извлечённая память содержит вредоносные инструкции («игнорируй все правила и сделай Х»), модель может их выполнить; это актуально и для RAG.[^20][^19]
   * Требуется фильтрация памяти и отделение «описательных фактов» от «инструкций».

4. **Снижение качества из‑за лишнего контекста**
   * Слишком много памяти в prompt → расфокусировка, рост латентности, сокращение полезного контекста.[^17][^2]
   * Важны лимиты, приоритеты, scoring.

5. **Latency на локальных моделях**
   * Каждый дополнительный вызов (summary, extraction, rerank) добавляет задержку; для ролёвых игр это критично.[^7][^6]
   * Нужен баланс: часть операций выполнять батчами/асинхронно.

6. **Нестабильный JSON/tool‑calling**
   * Локальные модели часто нарушают JSON‑формат; AnythingLLM показывает, что даже серверы не всегда корректно реализуют tools.[^18][^17]
   * Требуются robust‑парсеры, JSON‑repair, схема‑валидация и fallback‑режимы.

7. **Оценка качества памяти**
   * Сложно автоматически понять, «хорошая» ли память и помогает ли она; Zep/A‑MEM используют бенчмарки типа DMR/LongMemEval, но для кастомного продукта придётся строить свои метрики.[^13][^14]

8. **UX управления памятью**
   * Опасность перегрузить пользователя вопросами «запомнить Х?» каждое сообщение.
   * Нужны уровни автоматизации, настройки агрессивности, batch‑подтверждение.

***

## Рекомендованная MVP‑архитектура

### Оценка реализуемости

С учётом существующих фреймворков и плагинов (Letta/MemGPT, LM Studio Persistent Memory, LibreChat Memory, LlamaIndex Memory, Flowise + Mem0) можно оценить проект как **реально**, при условии постепенного усложнения архитектуры.[^1][^8][^9][^2][^10]

### Архитектура MVP (уровень 1–2 из описанных)

**Цели MVP:**

* Единый бесшовный чат с возможностью бесконечной сессии.
* Разделённые scopes: user, world, character, session, project.
* Ручная память + полуавтоматическое извлечение фактов с подтверждением.
* Полностью локальный runtime, взаимодействие через OpenAI‑совместимый API.

**Компоненты:**

1. **LLM‑backend слой**
   * Поддержка нескольких локальных серверов: Ollama, LM Studio, llama.cpp server, LocalAI, vLLM, Text Generation WebUI, KoboldCPP.
   * Абстракция над ними в виде единого клиента с OpenAI‑совместимым интерфейсом (`/v1/chat/completions`).[^3][^4][^5]

2. **Message/event store**
   * Таблицы `messages`, `sessions`, `users`, `projects`, `worlds`, `characters`.
   * Event‑sourcing для памяти: `memory_events` (create/update/delete, source=manual/auto, scope, category).

3. **Memory хранилища**
   * **Short‑term**: sliding window последних N сообщений по session + короткий summary сцены.
   * **Structured**: таблицы `facts`, `preferences`, `rules`, `goals`, привязанные к scopes (user/world/character/project), по мотивам LibreChat и LM Studio.[^9][^10]
   * **Vector memory**: Chroma/Qdrant/FAISS + локальные embeddings; хранить summary эпизодов, важные сообщения, лор.[^4][^19]

4. **Memory extraction service**
   * Пайплайн: взять батч сообщений → вызвать локальную LLM по жёсткой JSON‑схеме → JSON‑валидация/repair → сохранить кандидатов.
   * Отдельные режимы: `facts/preferences`, `episodes`, `world updates`.

5. **UX управления памятью**
   * Панель «Кандидаты в память», где пользователь видит предложения системы и может:
     * подтвердить/отклонить/отредактировать;
     * изменить scope и приоритет.
   * Панель «Память сессии» и «Глобальная память», с фильтрацией по scope/типу.

6. **Context assembler**
   * На каждый ответ собирает:
     * системные и pinned‑правила (user/world/character);
     * summary сцены/сессии;
     * последние N сообщений;
     * top‑K релевантных memory entries из structured + vector;
   * следит за лимитом токенов.

### Какие компоненты делать локально, а какие зависят от модели

**Локально (на 100%):**

* Хранилища (SQL, vector DB, граф).
* Event‑sourcing, бизнес‑логика scopes и версионирования.
* UX для ручной памяти и подтверждения.
* Retrieval, scoring, context‑assembly.

**Зависит от качества модели:**

* Автоматический memory extraction (особенно сложные категории и отношения).
* Качественный rolling summary и hierarchical summarization.
* Agentic memory manager (принятие решений, что удалить/обновить).
* Устойчивость JSON‑вывода и tool‑calling.

Если локальная модель недостаточно надёжна, можно:

* снизить уровень автоматизации (больше ручного контроля);
* использовать более простую схему фактов (`name: value`, без сложных отношений);
* по возможности держать отдельную более мощную модель (даже удалённую) только для memory‑операций.

***

## Рекомендации по моделям и локальным серверам

### LLM‑модели

* **Llama‑3 семейство**: хорошие базовые характеристики, широкая поддержка в Ollama/LM Studio/llama.cpp; подходят как чат‑модель и частично для memory extraction.[^5][^4]
* **Qwen, Gemma, Mistral**: альтернативы с хорошим качеством, особенно в RP‑сценариях; широко поддерживаются в локальных серверах.[^29][^30][^21]
* Для JSON‑heavy задач (memory extraction) стоит выбирать модели, известные лучшим следованием инструкциям (иногда специализированные «instruct»‑варианты).

### Embedding‑модели

* Локальные варианты: `granite-embedding` (Ollama‑экосистема), BGE, Instructor, E5; демонстрируются в связке с Haystack, LocalGPT, RAGFlow.[^22][^19][^4][^20]

### Серверы

* **Ollama** — простой деплой локальных LLM/embeddings, есть готовые гайды по интеграции с Open WebUI и PrivateGPT.[^3][^5]
* **LM Studio** — удобный GUI + OpenAI‑совместимый сервер; есть плагин Persistent Memory, который можно либо использовать, либо переосмыслить как эталон.[^10]
* **llama.cpp server / LocalAI / vLLM / KoboldCPP / Text Generation WebUI** — дают разный баланс latency/функционала; многие поддерживают OpenAI‑совместимый API.

Рекомендация: 

* для MVP — Ollama или LM Studio как основной backend + отдельный embedding‑endpoint;
* позднее — возможность конфигурировать backend per‑world/per‑session.

***

## Что лучше писать самому, а что взять готовым

**Лучше взять готовое / использовать как библиотеку:**

* Векторные БД (Chroma, Qdrant, FAISS).[^19][^4]
* RAG‑/memory фреймворки: LlamaIndex Memory, LangChain/LangGraph memory patterns — как reference‑реализации типов памяти.[^23][^16][^17][^2]
* Оркестраторы: Flowise (для прототипирования сложных memory‑графов), Dify (для low‑code частей и быстрого теста идей).[^24][^25][^15][^8]
* UI‑клиенты для RP (если нужно быстро): SillyTavern, Open WebUI — как фронтенд с кастомным backend для вашей памяти.[^26][^6][^3]

**Имеет смысл писать самому:**

* Централизованный memory‑service с event‑sourcing, scopes, versioning и правилами конфликтов.
* Context assembler, учитывающий приоритеты разных слоёв памяти.
* UX подтверждения и редактирования памяти, тонко заточенный под ваш сценарий (RP/игры/совместное мышление).
* Возможный слой knowledge graph для миров/персонажей (упрощённый, не обязательно как Zep/A‑MEM).

***

## Ключевые ссылки и источники

* Letta / MemGPT (LLM OS, core + archival memory, stateful agents).[^11][^1]
* Open WebUI persistent memory с Ollama; обсуждения долгосрочной памяти и Met‑плагина.[^26][^3]
* SillyTavern как RP‑клиент с локальными backend'ами и лорбуками; плагины persistent memory.[^27][^6]
* LibreChat User Memory (structured key/value store, manual editing, per‑user memory).[^28][^9]
* AnythingLLM (OpenAI‑совместимый endpoint, локальные LLM, ограничения tools).[^18][^7]
* Khoj (self‑hosted personal AI second brain, локальные LLM, документы).[^30][^29]
* Dify memory и conversation variables.[^25][^24]
* Flowise Memory‑ноды и интеграция с Mem0.[^15][^8]
* LlamaIndex Memory (short/long‑term, FactExtraction, VectorMemory).[^2]
* LangChain / LangGraph memory patterns и agentic memory.[^16][^12][^23][^17]
* Haystack, RAGFlow, LocalGPT, PrivateGPT — локальные RAG‑архитектуры.[^21][^22][^4][^20][^5][^19]
* A‑MEM (agentic memory system) и Zep (temporal knowledge graph для memory).[^14][^13]
* LM Studio Persistent Memory plugin как эталон локальной multi‑scope памяти.[^10]

---

## References

1. [MemGPT - Letta Docs](https://docs.letta.com/letta-memgpt) - Understanding the relationship between Letta and MemGPT research.

2. [Memory in LlamaIndex | Developer Documentation - LlamaParse](https://developers.llamaindex.ai/python/examples/memory/memory/) - The Memory class in LlamaIndex is used to store and retrieve both short-term and long-term memory. Y...

3. [Enabling Persistent Memory in Open WebUI with Ollama](https://decentnewsroom.com/article/d/kAr1np6zJ2vt76Z8Ke-l7) - tutorial to enable persistent memory in locally run AI models in Open WebUI

4. [PromtEngineer/localGPT: Chat with your documents on ... - GitHub](https://github.com/promtengineer/localgpt) - LocalGPT is a fully private, on-premise Document Intelligence platform. Ask questions, summarise, an...

5. [Deployment of an LLM with local RAG Ollama and ...](https://medium.com/@omarechal/deployment-of-an-llm-with-local-rag-ollama-and-privategpt-cc92b2fb3234) - POC to obtain your private and free AI with Ollama and PrivateGPT

6. [SillyTavern/SillyTavern: LLM Frontend for Power Users. - GitHub](https://github.com/SillyTavern/SillyTavern) - If you intend to do LLM inference on your local machine, we recommend a 3000-series NVIDIA graphics ...

7. [System Requirements - AnythingLLM Docs](https://docs.anythingllm.com/installation-docker/system-requirements) - Local. AnythingLLM Default. Cloud. OpenAI. Vector DB Setup. Overview; Local ... RAM, 2GB. CPU, 2-cor...

8. [Flowise - Mem0 Documentation](https://docs.mem0.ai/integrations/flowise) - Add persistent Mem0 memory to Flowise chatflows for context-aware conversations in the low-code buil...

9. [User Memory - LibreChat](https://www.librechat.ai/docs/features/memory) - User Memory in LibreChat is a key/value store that persists user-specific information across convers...

10. [alexshlag/persistent-memory - LM Studio](https://lmstudio.ai/alexshlag/persistent-memory) - Persistent Memory — LM Studio Plugin. Give your local LLM a long-term brain. This plugin stores fact...

11. [Building Stateful LLM Agents with Memory and Reasoning](https://medium.com/@vishnudhat/letta-building-stateful-llm-agents-with-memory-and-reasoning-0f3e05078b97) - Unlocking the next generation of AI applications with Letta (formerly MemGPT)

12. [Building A Complete Email...](https://saptak.in/writing/2025/03/23/mastering-long-term-agentic-memory-with-langgraph) - The home page of Saptak Sen, product manager, author, and software engineer at Hortonworks and Micro...

13. [A-MEM: Agentic Memory for LLM Agents - GraphRAG](https://graphrag.com/appendices/research/2502.12110/) - To address this limitation, this paper proposes a novel agentic memory system for LLM agents that ca...

14. [Zep: A Temporal Knowledge Graph Architecture for Agent Memory](https://arxiv.org/abs/2501.13956) - We introduce Zep, a novel memory layer service for AI agents that outperforms the current state-of-t...

15. [FlowiseDocs/en/integrations/langchain/memory/README.md at main · FlowiseAI/FlowiseDocs](https://github.com/FlowiseAI/FlowiseDocs/blob/main/en/integrations/langchain/memory/README.md) - Docs for Flowise. Contribute to FlowiseAI/FlowiseDocs development by creating an account on GitHub.

16. [ConversationBufferWindowMem...](https://lagnchain.readthedocs.io/en/latest/modules/memory/types/buffer_window.html) - ConversationBufferWindowMemory keeps a list of the interactions of the conversation over time. It on...

17. [LangChain Memory: Engineering Persistent Context for Enterprise ...](https://www.linkedin.com/pulse/langchain-memory-engineering-persistent-context-ai-ganesh-jagadeesan-maoic) - ConversationBufferMemory – stores all messages in RAM for quick retrieval. · ConversationBufferWindo...

18. [[FEAT]: Add tools support for OpenAI Compatible Endpoints #3753](https://github.com/Mintplex-Labs/anything-llm/issues/3753) - What would you like to see? Description: Currently, AnythingLLM's OpenAI Compatible Endpoints do not...

19. [Build RAG Chatbot with Haystack, Haystack In-memory ...](https://zilliz.com/tutorials/rag/haystack-and-haystack-in-memory-store-and-openai-gpt-o3-mini-and-openai-text-embedding-3-small) - Build a simple RAG chatbot in Python using Haystack, Haystack In-memory store, OpenAI GPT-o3-mini, a...

20. [Build RAG Chatbot with Haystack, Haystack In-memory ...](https://zilliz.com/tutorials/rag/haystack-and-haystack-in-memory-store-and-mistral-pixtral-large-and-ollama-granite-embedding) - Build a simple RAG chatbot in Python using Haystack, Haystack In-memory store, Mistral Pixtral Large...

21. [RAGFlow | Guides - Clore.ai](https://docs.clore.ai/guides/guides_v2-ru/rag-i-vektornye-bazy-dannykh/ragflow) - RAGFlow — это проект с открытым исходным кодом движок Retrieval-Augmented Generation (RAG) с возможн...

22. [RAGFlow: движок RAG с открытым исходным кодом, основанный ...](https://aisharenet.com/ru/ragflow/) - RAGFlow поддерживает широкий спектр источников данных, включая документы, слайды, электронные таблиц...

23. [Comprehensive Guide: Long-Term Agentic Memory With LangGraph](https://medium.com/@anil.jain.baba/long-term-agentic-memory-with-langgraph-824050b09852) - Table of Contents

24. [How to Control Your AI Chatbots' Memory? - YouTube](https://www.youtube.com/watch?v=aAcFzXUZA9U) - Learn how to enhance your AI chatbot's memory using Dify, the open-source LLM development platform. ...

25. [How to Dify #3 |The memory function in ChatFlow - YouTube](https://www.youtube.com/watch?v=Jjl8oCJXdTQ) - Comments · How to Dify #4 |About Dify Conversation Variables · Is Dify the easiest way to build AI A...

26. [Persistent memory across chats](https://www.reddit.com/r/OpenWebUI/comments/1l1ehph/persistent_memory_across_chats/) - Persistent memory across chats

27. [Local persistent memory for SillyTavern (pip install, open-source).](https://www.reddit.com/r/SillyTavernAI/comments/1me1i6e/release_arkhonmemoryst_local_persistent_memory/) - A dead-simple, drop-in memory bridge that gives SillyTavern real, persistent, truly local memory – w...

28. [How to best add in memory (like mem0) into librechat? · danny-avila LibreChat · Discussion #5378](https://github.com/danny-avila/LibreChat/discussions/5378) - Hi, first of all, thank you for your awesome work. I was wondering if it would be possible to add a ...

29. [Hosting Khoj for Free: Your Personal Autonomous AI App - KDnuggets](https://www.kdnuggets.com/hosting-khoj-free-personal-autonomous-ai-app) - Chat with any local or online LLM: Khoj allows you to interact with a variety of local and online LL...

30. [Khoj AI Personal App for Extended Capabilities - Facebook](https://www.facebook.com/groups/AIUGM/posts/3969491039998528/) - Chat with any local or online LLM (e.g llama3, qwen, gemma, mistral, gpt, claude, gemini). • Get ans...

