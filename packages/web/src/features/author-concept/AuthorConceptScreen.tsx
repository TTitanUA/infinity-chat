/**
 * Концепт-прототип нового интерфейса автора (обсуждение редизайна, 2026-07-02).
 * Все данные статичны, никаких вызовов window.infinity — это кликабельный макет
 * для выбора направления: симпл-старт через живой черновик, дашборд деятельности,
 * кодекс-как-вики, чек-лист подготовки, сквозная панель соавтора.
 * Единого inbox нет: подтверждения контекстные (ревью завершения сцены — свой экран,
 * предложения соавтора принимаются инлайн в чате).
 * См. 00docs/story-author-copilot-design.md.
 */
import { useState } from 'react';
import type { JSX } from 'react';
import {
  BookOpen,
  Bot,
  Check,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  ClipboardCheck,
  Link2,
  Lock,
  Map,
  PenLine,
  PlayCircle,
  Send,
  SlidersHorizontal,
  Sparkles,
  User,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import { Badge, Button, SegmentedControl, TextInput } from '@shared/ui';
import styles from './author-concept.module.css';

type SceneId = 'start' | 'draft' | 'dashboard' | 'codex' | 'prepare';

type StartMode = 'simple' | 'manual';

const SCENE_SEGMENTS = [
  { id: 'start', label: '0 · Старт' },
  { id: 'draft', label: '1 · Замысел' },
  { id: 'dashboard', label: '2 · Проект' },
  { id: 'codex', label: '3 · Кодекс' },
  { id: 'prepare', label: '4 · Подготовка' },
] as const;

const IDEA_EXAMPLES = [
  'Таверна на перекрёстке миров',
  'Детектив в закрытом пансионе',
  'Экипаж списанного звездолёта',
];

const GENRE_PRESETS = [
  { id: 'cozy', name: 'Уютный слайс', desc: 'быт, отношения, маленькие решения' },
  { id: 'urban', name: 'Городское фэнтези', desc: 'магия рядом с повседневностью' },
  { id: 'dark', name: 'Тёмное фэнтези', desc: 'мрачный мир, серая мораль' },
  { id: 'detective', name: 'Детектив', desc: 'тайна, улики, подозреваемые' },
  { id: 'romance', name: 'Романтика', desc: 'развитие близости в центре' },
  { id: 'horror', name: 'Хоррор', desc: 'страх и неизвестное' },
] as const;

const TONE_CHIPS = ['Тёплый', 'Ироничный', 'Мрачный', 'Напряжённый', 'Лиричный'] as const;

export function AuthorConceptScreen(): JSX.Element {
  const [scene, setScene] = useState<SceneId>('start');

  return (
    <section aria-label="Концепт интерфейса автора" className={styles.screen}>
      <div className={styles.protoBar}>
        <span className={styles.protoLabel}>Концепт-прототип</span>
        <span className={styles.protoHint}>
          Данные статичны · сцены 1–4 в реальном UI — это один экран проекта
        </span>
        <div className={styles.protoScenes}>
          <SegmentedControl
            ariaLabel="Сцены прототипа"
            onSelect={(id) => setScene(id as SceneId)}
            segments={SCENE_SEGMENTS}
            selectedId={scene}
          />
        </div>
      </div>

      {scene === 'start' ? (
        <StartScene onOpenDraft={() => setScene('draft')} />
      ) : (
        <div className={styles.layout}>
          <div className={styles.main}>
            {scene === 'draft' ? <DraftScene /> : null}
            {scene === 'dashboard' ? <DashboardScene onOpenScene={setScene} /> : null}
            {scene === 'codex' ? <CodexScene /> : null}
            {scene === 'prepare' ? <PrepareScene /> : null}
          </div>
          <CopilotPanel variant={scene === 'draft' ? 'draft' : 'default'} />
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Сцена 0: старт — симпл (идея → черновик) и мануал (руками)          */
/* ------------------------------------------------------------------ */

function StartScene({ onOpenDraft }: { onOpenDraft: () => void }): JSX.Element {
  const [mode, setMode] = useState<StartMode>('simple');
  const [idea, setIdea] = useState(
    'Уютная таверна в маленьком городе, где еда чуть-чуть волшебная. Хозяйка — отставная авантюристка, вокруг — завсегдатаи со своими тайнами.',
  );
  const [preset, setPreset] = useState<string>('cozy');
  const [tones, setTones] = useState<readonly string[]>(['Тёплый']);

  function toggleTone(tone: string): void {
    setTones((current) =>
      current.includes(tone) ? current.filter((item) => item !== tone) : [...current, tone],
    );
  }

  return (
    <div className={styles.startWrap}>
      <div className={styles.startHead}>
        <span className={styles.kicker}>Новая история</span>
        <h1 className={styles.pageTitle}>С чего начнём?</h1>
        <p className={styles.pageSub}>
          Один и тот же проект — два пути. Переключиться можно в любой момент, даже на полпути.
        </p>
      </div>

      <div className={styles.modeSwitchRow}>
        <SegmentedControl
          ariaLabel="Режим первичной настройки"
          onSelect={(id) => setMode(id as StartMode)}
          segments={[
            { id: 'simple', label: 'Симпл — от идеи' },
            { id: 'manual', label: 'Мануал — руками' },
          ]}
          selectedId={mode}
        />
      </div>

      {mode === 'simple' ? (
        <div className={styles.card}>
          <h2 className={styles.cardTitle}>
            <Sparkles aria-hidden size={16} /> Расскажи, о чём история
          </h2>
          <p className={styles.cardSub}>
            Пары предложений достаточно. Соавтор не станет строить проект из голой идеи — сначала
            он развернёт её в черновик, вы доработаете текст вместе, и только потом из него
            извлекутся сущности.
          </p>
          <textarea
            aria-label="Идея истории"
            className={styles.ideaArea}
            onChange={(event) => setIdea(event.target.value)}
            value={idea}
          />
          <div className={styles.exampleRow} style={{ marginTop: 10 }}>
            {IDEA_EXAMPLES.map((example) => (
              <button
                className={styles.chip}
                key={example}
                onClick={() => setIdea(example)}
                type="button"
              >
                {example}
              </button>
            ))}
          </div>
          <div className={styles.startActions} style={{ marginTop: 14 }}>
            <span className={styles.subtle}>
              Идея → черновик → доработка в диалоге → извлечение в проект
            </span>
            <Button onClick={onOpenDraft} variant="primary">
              <Wand2 aria-hidden size={14} /> Развернуть в черновик
            </Button>
          </div>
        </div>
      ) : (
        <div className={styles.card}>
          <h2 className={styles.cardTitle}>
            <SlidersHorizontal aria-hidden size={16} /> Ручная настройка
          </h2>
          <p className={styles.cardSub}>
            Минимум обязательного: название и жанровая рамка. Всё остальное — потом, из проекта.
          </p>
          <div className={styles.manualGrid}>
            <TextInput aria-label="Название истории" defaultValue="Пёстрый Котелок" />
            <div>
              <p className={styles.cardSub} style={{ marginBottom: 8 }}>
                Жанровая рамка — пресеты вместо каталога:
              </p>
              <div className={styles.presetGrid}>
                {GENRE_PRESETS.map((item) => (
                  <button
                    className={`${styles.presetCard} ${preset === item.id ? styles.presetCardActive : ''}`}
                    key={item.id}
                    onClick={() => setPreset(item.id)}
                    type="button"
                  >
                    <span className={styles.presetName}>{item.name}</span>
                    <span className={styles.presetDesc}>{item.desc}</span>
                  </button>
                ))}
              </div>
              <div className={styles.exampleRow} style={{ marginTop: 8 }}>
                <button className={styles.chip} type="button">
                  Показать весь каталог (52 жанра, тона, подача…)
                </button>
              </div>
            </div>
            <div>
              <p className={styles.cardSub} style={{ marginBottom: 8 }}>
                Тон (несколько):
              </p>
              <div className={styles.exampleRow}>
                {TONE_CHIPS.map((tone) => (
                  <button
                    className={`${styles.chip} ${tones.includes(tone) ? styles.chipActive : ''}`}
                    key={tone}
                    onClick={() => toggleTone(tone)}
                    type="button"
                  >
                    {tone}
                  </button>
                ))}
              </div>
            </div>
            <label className={styles.trustToggle}>
              <input type="checkbox" /> NSFW-проект
            </label>
            <div className={styles.inheritNote}>
              Провайдер, модели и поля профиля наследуются из глобальных настроек — мастер о них не
              спрашивает. Поменять можно в любой момент в настройках проекта.
            </div>
            <div className={styles.planFooter}>
              <span className={styles.subtle}>Откроется дашборд проекта; соавтор — опционален</span>
              <Button variant="primary">Создать проект</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Сцена 1: замысел — живой черновик + доработка с соавтором           */
/* ------------------------------------------------------------------ */

function DraftScene(): JSX.Element {
  return (
    <>
      <div>
        <span className={styles.kicker}>Замысел · живой черновик</span>
        <h1 className={styles.pageTitle}>Пёстрый Котелок — черновик</h1>
        <p className={styles.pageSub}>
          Соавтор развернул идею в текст. Правь руками или проси переписать куски — как в текущем
          черновике с ассистентом. Черновик не умирает после создания проекта: новые абзацы
          разносятся в кодекс тем же диалогом.
        </p>
      </div>

      <article className={styles.doc}>
        <p className={styles.draftPara}>
          «Пёстрый Котелок» стоит на углу рыночной площади Тихого Брода — приземистая таверна с
          вечно тёплым очагом и запахом супа, который меняет вкус под настроение гостя. Хозяйка,
          Гризельда, отставная авантюристка с половиной уха и целой кладовой историй, держит
          заведение в узде: здесь не дерутся, не врут по-крупному и не обижают кота.
        </p>
        <p className={styles.draftPara}>
          Городской писарь Тобиас приходит каждый вечер, садится в дальний угол и что-то пишет в
          потайной тетради. Он застенчив до заикания, но именно он замечает то, чего не видят
          другие: кто с кем шепчется, у кого дрожат руки над кружкой.
        </p>
        <p className={styles.draftPara}>
          Бардесса Лира собирает истории завсегдатаев в песни. Она недавно в городе, но уже стала
          сердцем вечеров в Котелке. Тобиас пишет ей стихи, которые никогда не покажет.
        </p>
        <p className={`${styles.draftPara} ${styles.draftParaNew}`}>
          Над таверной сгущается внешняя угроза: купеческая гильдия Тихого Брода утроила аренду
          угловых мест на площади. Гризельда подозревает, что кто-то из гильдии хочет выжить её и
          поставить на месте Котелка доходный дом. Завсегдатаи пока не знают, что таверна может не
          пережить зиму.
        </p>
        <p className={styles.draftPara}>
          А ещё в Котелке живёт кот Баюн, который — по слухам — умеет говорить, но делает это только
          тогда, когда это по-настоящему важно.
        </p>
        <div className={styles.fieldsNote}>
          Из черновика уже извлечено: 3 персонажа · 1 локация · 1 группа. Подсвеченный абзац —
          новый, ещё не разнесён в кодекс: соавтор предложит извлечение справа, применится после
          твоего подтверждения.
        </div>
      </article>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Сцена 2: дашборд деятельности                                       */
/* ------------------------------------------------------------------ */

function DashboardScene({ onOpenScene }: { onOpenScene: (scene: SceneId) => void }): JSX.Element {
  return (
    <>
      <div>
        <span className={styles.kicker}>Проект · Slice of life</span>
        <h1 className={styles.pageTitle}>Пёстрый Котелок</h1>
        <p className={styles.pageSub}>
          Первый экран отвечает на вопрос «что происходит и что дальше», а не показывает карту.
        </p>
      </div>

      <div className={`${styles.card} ${styles.nextCard}`}>
        <h2 className={styles.cardTitle}>
          <CircleAlert aria-hidden size={16} /> Что дальше
        </h2>
        <p className={styles.cardSub}>Живой чек-лист готовности (readiness audit) — вместо кнопки в тулбаре.</p>
        <div className={styles.stepRow}>
          <PlayCircle aria-hidden size={16} />
          <span className={styles.stepText}>
            Сцена <strong>«Утро забот»</strong> завершена — ревью извлечения (7 изменений) ещё не
            подтверждено, в кодекс само ничего не падает
          </span>
          <span className={styles.stepActions}>
            <Button variant="primary">К ревью сцены</Button>
          </span>
        </div>
        <div className={styles.stepRow}>
          <CircleAlert aria-hidden className={styles.checkIconWarn} size={16} />
          <span className={styles.stepText}>
            У <strong>Тобиаса</strong> не заданы цели агента — в сцене он потеряет мотивацию
          </span>
          <span className={styles.stepActions}>
            <Button onClick={() => onOpenScene('codex')}>Исправить</Button>
            <Button variant="ghost">
              <Sparkles aria-hidden size={13} /> Соавтору
            </Button>
          </span>
        </div>
        <div className={styles.stepRow}>
          <CircleAlert aria-hidden className={styles.checkIconWarn} size={16} />
          <span className={styles.stepText}>
            Сцена <strong>«Дождливый вечер»</strong> готова на 2/3 — не хватает целей одного актёра
          </span>
          <span className={styles.stepActions}>
            <Button onClick={() => onOpenScene('prepare')}>К подготовке</Button>
          </span>
        </div>
      </div>

      <div className={styles.activityGrid}>
        <button className={styles.activityCard} onClick={() => onOpenScene('draft')} type="button">
          <span className={styles.activityHead}>
            <PenLine aria-hidden size={17} />
            <span className={styles.activityName}>Замысел</span>
            <Badge tone="warning">1 не разобран</Badge>
          </span>
          <span className={styles.activityMeta}>
            Черновик · 5 абзацев · правился сегодня. Абзац про гильдию ещё не разнесён в кодекс.
          </span>
          <span className={styles.activityFoot}>
            Открыть черновик <ChevronRight aria-hidden size={13} />
          </span>
        </button>

        <button className={styles.activityCard} onClick={() => onOpenScene('codex')} type="button">
          <span className={styles.activityHead}>
            <BookOpen aria-hidden size={17} />
            <span className={styles.activityName}>Мир</span>
            <Badge>канон</Badge>
          </span>
          <span className={styles.activityMeta}>
            11 персонажей · 2 группы · 2 локации · 4 факта канона · 9 линий · 19 связей. Всё, что
            здесь лежит, — правда истории.
          </span>
          <span className={styles.activityFoot}>
            Открыть кодекс <ChevronRight aria-hidden size={13} />
          </span>
        </button>

        <button className={styles.activityCard} onClick={() => onOpenScene('prepare')} type="button">
          <span className={styles.activityHead}>
            <ClipboardCheck aria-hidden size={17} />
            <span className={styles.activityName}>Подготовка</span>
            <Badge tone="warning">2/3</Badge>
          </span>
          <span className={styles.activityMeta}>
            «Дождливый вечер в Пёстром Котелке» — локация и кастинг готовы, у одного актёра нет
            целей.
          </span>
          <span className={styles.activityFoot}>
            К чек-листу сцены <ChevronRight aria-hidden size={13} />
          </span>
        </button>

        <button className={styles.activityCard} type="button">
          <span className={styles.activityHead}>
            <PlayCircle aria-hidden size={17} />
            <span className={styles.activityName}>Игра и последствия</span>
            <Badge tone="warning">ревью ждёт</Badge>
          </span>
          <span className={styles.activityMeta}>
            Последняя сессия — «Утро забот», вчера. Извлечение из сцены подтверждается на её экране
            завершения — как сейчас, никакого отдельного inbox.
          </span>
          <span className={styles.activityFoot}>
            Открыть ревью сцены <ChevronRight aria-hidden size={13} />
          </span>
        </button>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Сцена 3: кодекс — сущность как вики-страница                        */
/* ------------------------------------------------------------------ */

function CodexScene(): JSX.Element {
  const [showAllFields, setShowAllFields] = useState(false);

  return (
    <div className={styles.codex}>
      <nav aria-label="Оглавление кодекса" className={styles.toc}>
        <div className={styles.tocSearch}>
          <TextInput aria-label="Поиск по кодексу" placeholder="Поиск по кодексу…" />
        </div>
        <span className={styles.tocGroup}>Персонажи · 11</span>
        <button className={`${styles.tocItem} ${styles.tocItemActive}`} type="button">
          Тобиас
        </button>
        <button className={styles.tocItem} type="button">Лира</button>
        <button className={styles.tocItem} type="button">Гризельда</button>
        <button className={styles.tocItem} type="button">Финеас</button>
        <span className={styles.tocMore}>ещё 7…</span>
        <span className={styles.tocGroup}>Группы · 2</span>
        <button className={styles.tocItem} type="button">Завсегдатаи Котелка</button>
        <button className={styles.tocItem} type="button">Купеческая гильдия</button>
        <span className={styles.tocGroup}>Локации · 2</span>
        <button className={styles.tocItem} type="button">Пёстрый Котелок</button>
        <button className={styles.tocItem} type="button">Тихий Брод</button>
        <span className={styles.tocGroup}>Канон · 4</span>
        <button className={styles.tocItem} type="button">Котёл не остывает</button>
        <span className={styles.tocMore}>ещё 3…</span>
        <span className={styles.tocGroup}>Линии · 9</span>
        <button className={styles.tocItem} type="button">Тайна тетради Тобиаса</button>
        <span className={styles.tocMore}>ещё 8…</span>
      </nav>

      <article className={styles.doc}>
        <div className={styles.docHeadRow}>
          <div>
            <span className={styles.kicker}>Персонаж · кодекс = канон</span>
            <h1 className={styles.docTitle}>Тобиас</h1>
          </div>
          <div className={styles.docActions}>
            <Button variant="ghost">
              <Map aria-hidden size={14} /> На карте
            </Button>
            <Button variant="ghost">
              <SlidersHorizontal aria-hidden size={14} /> Классическая форма
            </Button>
            <Button variant="primary">
              <Sparkles aria-hidden size={14} /> Обсудить с соавтором
            </Button>
          </div>
        </div>

        <p className={styles.docLead}>
          Городской писарь и тихий завсегдатай «Пёстрого Котелка»; вечно что-то записывает.{' '}
          <span className={styles.seg} title="Возраст · публично">22 года</span>. Важность 3/5.
        </p>

        <div className={styles.fieldsNote}>
          У персонажа 24 атрибута в 5 группах. Заполнено 11 — пустые скрыты из документа, вместо
          формы из 24 textarea.{' '}
          <button
            className={styles.chip}
            onClick={() => setShowAllFields((current) => !current)}
            type="button"
          >
            {showAllFields ? 'Скрыть пустые' : 'Показать пустые (13)'}
          </button>
        </div>

        <section className={styles.docSection}>
          <h2 className={styles.docH}>
            <User aria-hidden size={14} /> Облик <Badge>публично</Badge>
          </h2>
          <p className={styles.docText}>
            <span className={styles.seg} title="Внешность · публично · клик = редактировать">
              Худой молодой человек: чернильные пятна на пальцах, очки, вечно взъерошен.
            </span>{' '}
            <span className={styles.seg} title="Манеры · публично">
              Заикается от волнения, поправляет очки, прячет глаза.
            </span>{' '}
            {showAllFields ? (
              <>
                <span className={`${styles.seg} ${styles.subtle}`} title="Одежда · не задано">
                  + одежда…
                </span>{' '}
                <span className={`${styles.seg} ${styles.subtle}`} title="Голос · не задано">
                  + голос…
                </span>{' '}
                <span className={`${styles.seg} ${styles.subtle}`} title="Запах · не задано">
                  + запах…
                </span>
              </>
            ) : null}
          </p>
        </section>

        <section className={styles.docSection}>
          <h2 className={styles.docH}>
            <Lock aria-hidden size={14} /> Внутренний мир{' '}
            <Badge tone="warning">приватно · добывается сюжетом</Badge>
          </h2>
          <p className={styles.docText}>
            <span className={`${styles.seg} ${styles.segPrivate}`} title="Характер · приватно">
              <Lock aria-hidden className={styles.privMark} size={11} />
              Застенчивый, педантичный, добрый, мнительный.
            </span>{' '}
            <span className={`${styles.seg} ${styles.segPrivate}`} title="Цели · приватно">
              <Lock aria-hidden className={styles.privMark} size={11} />
              Хочет набраться смелости и наконец заговорить с Лирой по-настоящему.
            </span>{' '}
            <span className={`${styles.seg} ${styles.segPrivate}`} title="Страхи · приватно">
              <Lock aria-hidden className={styles.privMark} size={11} />
              Боится показаться смешным и быть отвергнутым.
            </span>{' '}
            <span className={`${styles.seg} ${styles.segPrivate}`} title="Секрет · знает только он">
              <Lock aria-hidden className={styles.privMark} size={11} />
              Тайно влюблён в бардессу Лиру: пишет ей стихи в потайной тетради, при ней теряет дар
              речи.
            </span>
          </p>
        </section>

        <section className={styles.docSection}>
          <h2 className={styles.docH}>
            <PenLine aria-hidden size={14} /> Ремесло и быт <Badge>группа полей</Badge>
          </h2>
          <p className={styles.docText}>
            <span className={styles.seg} title="Профессия · публично">
              Ведёт протоколы ратуши; каллиграфия и три вида шифров.
            </span>{' '}
            <span className={styles.seg} title="Распорядок · публично">
              По утрам в ратуше, вечером — всегда в Котелке, за угловым столом.
            </span>{' '}
            <span className={styles.seg} title="Имущество · публично">
              Из ценного — только отцовское перо и та самая тетрадь.
            </span>{' '}
            {showAllFields ? (
              <>
                <span className={`${styles.seg} ${styles.subtle}`} title="Навыки · не задано">
                  + навыки…
                </span>{' '}
                <span className={`${styles.seg} ${styles.subtle}`} title="Слабости тела · не задано">
                  + здоровье…
                </span>
              </>
            ) : null}
          </p>
        </section>

        <section className={styles.docSection}>
          <h2 className={styles.docH}>
            <Link2 aria-hidden size={14} /> Связи · 3
          </h2>
          <ul className={styles.relList}>
            <li className={styles.relRow}>
              <span className={styles.relName}>Лира</span>
              <span>— дружит; робеет в её присутствии</span>
              <Badge>взаимно</Badge>
            </li>
            <li className={styles.relRow}>
              <span className={styles.relName}>Лира</span>
              <span>— тайно влюблён</span>
              <Badge tone="warning">
                <Lock aria-hidden size={10} /> приватно
              </Badge>
            </li>
            <li className={styles.relRow}>
              <span className={styles.relName}>Гризельда</span>
              <span>— подозревает, что он сбежал из богатой семьи</span>
              <Badge tone="info">её фантом</Badge>
            </li>
          </ul>
        </section>

        <section className={styles.docSection}>
          <h2 className={styles.docH}>
            <Users aria-hidden size={14} /> Что о нём думают
          </h2>
          <div className={styles.perspGrid}>
            <div className={styles.perspCard}>
              <span className={styles.perspWho}>Лира</span> · belief · частично верно
              <br />
              <span className={styles.muted}>
                «Стихи Тобиаса — настоящая магия, которую она хочет превратить в музыку».
              </span>
            </div>
            <div className={styles.perspCard}>
              <span className={styles.perspWho}>Лира</span> · сентимент
              <br />
              <span className={styles.muted}>
                Сильная симпатия и нежность после его смелого поступка.
              </span>
            </div>
          </div>
        </section>

        <section className={styles.docSection}>
          <h2 className={styles.docH}>
            <Bot aria-hidden size={14} /> Агент в сцене
          </h2>
          <div className={styles.agentLine}>
            <Badge tone="success">включён</Badge>
            <span>инициатива: обычная</span>·<span>реплики: обычные</span>·
            <span className={styles.seg} title="Цели агента · не заданы">
              <CircleAlert
                aria-hidden
                className={styles.checkIconWarn}
                size={13}
                style={{ verticalAlign: 'text-bottom' }}
              />{' '}
              цели агента не заданы — задать…
            </span>
          </div>
        </section>
      </article>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Сцена 4: подготовка сцены                                           */
/* ------------------------------------------------------------------ */

function PrepareScene(): JSX.Element {
  return (
    <>
      <div>
        <span className={styles.kicker}>Подготовка · сцена</span>
        <h1 className={styles.pageTitle}>Дождливый вечер в Пёстром Котелке</h1>
        <p className={styles.pageSub}>
          Чек-лист вместо формы: сцена сама говорит, чего ей не хватает до старта.
        </p>
      </div>

      <div className={styles.card}>
        <h2 className={styles.cardTitle}>
          <ClipboardCheck aria-hidden size={16} /> Готовность · 2 из 3
        </h2>
        <div className={styles.checkRow}>
          <CircleCheck aria-hidden className={styles.checkIconOk} size={16} />
          <span className={styles.checkText}>
            <strong>Локация:</strong> Пёстрый Котелок — общий зал, вечер, дождь
          </span>
          <Button variant="ghost">Изменить</Button>
        </div>
        <div className={styles.checkRow}>
          <CircleCheck aria-hidden className={styles.checkIconOk} size={16} />
          <span className={styles.checkText}>
            <strong>Кастинг:</strong> Гризельда, Тобиас, Лира · до 3 реакторов на ход
          </span>
          <Button variant="ghost">Изменить</Button>
        </div>
        <div className={styles.checkRow}>
          <CircleAlert aria-hidden className={styles.checkIconWarn} size={16} />
          <span className={styles.checkText}>
            <strong>Цели актёров:</strong> у Тобиаса не заданы цели агента на сцену
          </span>
          <span className={styles.stepActions}>
            <Button>Задать руками</Button>
            <Button variant="ghost">
              <Sparkles aria-hidden size={13} /> Предложит соавтор
            </Button>
          </span>
        </div>
        <div className={styles.checkRow}>
          <CircleCheck aria-hidden className={styles.checkIconOk} size={16} />
          <span className={styles.checkText}>
            <strong>Опенинг:</strong> задан · тон наследуется из параметров («тёплый, уютный»)
          </span>
          <Button variant="ghost">Изменить</Button>
        </div>
        <div className={styles.prepFooter}>
          <span className={styles.subtle}>Кнопка оживёт, когда чек-лист станет зелёным</span>
          <Button disabled variant="primary">
            <PlayCircle aria-hidden size={15} /> Начать сцену
          </Button>
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Панель соавтора — одна на весь проект, треды-задачи                 */
/* ------------------------------------------------------------------ */

function CopilotPanel({ variant }: { variant: 'default' | 'draft' }): JSX.Element {
  return (
    <aside aria-label="Соавтор" className={styles.copilot}>
      <div className={styles.copilotHead}>
        <div className={styles.copilotTitleRow}>
          <Sparkles aria-hidden size={15} />
          <span className={styles.copilotTitle}>Соавтор</span>
          <Badge tone="info">оркестратор</Badge>
        </div>
        <select
          aria-label="Тред соавтора"
          className={styles.threadSelect}
          defaultValue={variant === 'draft' ? 'thread-draft' : 'thread-1'}
        >
          {variant === 'draft' ? (
            <option value="thread-draft">Тред: Черновик из идеи · активен</option>
          ) : null}
          <option value="thread-1">Тред: Антагонист гильдии · активен</option>
          <option value="thread-2">Тред: Прибраться после плейтеста</option>
          <option value="thread-3">Тред: Тайна Финеаса · закрыт (сводка)</option>
          <option value="new">+ Новый тред…</option>
        </select>
      </div>

      {variant === 'draft' ? <DraftChat /> : <DefaultChat />}

      <div className={styles.copilotComposer}>
        <div className={styles.composerRow}>
          <textarea
            aria-label="Сообщение соавтору"
            className={styles.composerInput}
            placeholder="Спросить, поручить, обсудить…"
            rows={2}
          />
          <Button aria-label="Отправить" variant="primary">
            <Send aria-hidden size={14} />
          </Button>
        </div>
        <span className={styles.modelHint}>
          <Bot aria-hidden size={11} /> диспетчер: qwen3.6-35b · операции: gemma4-26b · LMStudio ·
          контекст: срез проекта + RAG, не история чата
        </span>
      </div>
    </aside>
  );
}

function DraftChat(): JSX.Element {
  return (
    <div className={styles.copilotChat}>
      <div className={`${styles.msg} ${styles.msgUser}`}>
        Разверни идею в полноценный черновик.
      </div>
      <div className={`${styles.msg} ${styles.msgBot}`}>
        Развернул в 5 абзацев: таверна, три ключевые фигуры, кот с секретом. Читай слева — что
        усилить, что переписать?
      </div>
      <div className={`${styles.msg} ${styles.msgUser}`}>
        Мало конфликта. Добавь внешнее давление на таверну.
      </div>
      <div className={`${styles.msg} ${styles.msgBot}`}>
        Добавил абзац: купеческая гильдия утроила аренду и хочет выжить Гризельду с площади. Он
        подсвечен в черновике. Правка текста — как в нынешнем черновике, по кускам:
      </div>
      <div className={styles.msgProp}>
        <div className={styles.msgPropHead}>
          <PenLine aria-hidden size={13} /> Правка черновика · §4 новый абзац
        </div>
        <p className={styles.msgPropList} style={{ listStyle: 'none', paddingLeft: 0 }}>
          <span className={styles.diffNew}>
            «Над таверной сгущается внешняя угроза: купеческая гильдия утроила аренду…»
          </span>
        </p>
        <div className={styles.msgPropFoot}>
          <Button variant="ghost">
            <X aria-hidden size={12} /> Убрать
          </Button>
          <Button>Переписать иначе</Button>
          <Button variant="primary">
            <Check aria-hidden size={12} /> Оставить
          </Button>
        </div>
      </div>
      <div className={`${styles.msg} ${styles.msgBot}`}>
        Когда текст устроит — скажи «извлекай»: я разберу черновик на персонажей, локации, группы и
        связи, покажу план, и в кодекс он попадёт только после твоего подтверждения. Проект соберём
        из проработанного текста, а не из голой идеи.
      </div>
    </div>
  );
}

function DefaultChat(): JSX.Element {
  return (
    <div className={styles.copilotChat}>
      <div className={`${styles.msg} ${styles.msgUser}`}>
        Хочу антагониста, связанного с купеческой гильдией. Не карикатурного злодея — кого-то, кто
        давит на Дорна.
      </div>
      <div className={`${styles.msg} ${styles.msgBot}`}>
        В кодексе уже есть линия «Скрытое разорение Дорна» и Купеческая гильдия. Предлагаю
        ростовщика, который скупил долги Дорна и теперь вежливо диктует условия. Собрал
        предложение — подтверждается прямо здесь:
      </div>
      <div className={styles.msgProp}>
        <div className={styles.msgPropHead}>
          <Sparkles aria-hidden size={13} /> Операция «новый персонаж» · 4 изменения
        </div>
        <ul className={styles.msgPropList}>
          <li>Персонаж: Мастер Корвин — ростовщик, методичный и тихий</li>
          <li>Связь: Корвин → Дорн — «держит его долги» (приватная)</li>
          <li>Связь: Корвин ⇄ Купеческая гильдия — «внештатный кредитор»</li>
          <li>Линия: «Петля Корвина» — открытая</li>
        </ul>
        <div className={styles.msgPropFoot}>
          <Button variant="ghost">Показать диффы</Button>
          <Button>
            <X aria-hidden size={12} /> Отклонить
          </Button>
          <Button variant="primary">
            <Check aria-hidden size={12} /> Принять всё (4)
          </Button>
        </div>
      </div>
      <div className={`${styles.msg} ${styles.msgBot}`}>
        Скрыть его влияние от завсегдатаев? Могу пометить связь с Дорном приватной — тогда в сцене
        её можно будет раскрыть как поворот.
      </div>
    </div>
  );
}
