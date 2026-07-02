/**
 * Концепт-прототип нового интерфейса автора (обсуждение редизайна, 2026-07-02).
 * Все данные статичны, никаких вызовов window.infinity — это кликабельный макет
 * для выбора направления: дашборд деятельности, кодекс-как-вики, подготовка,
 * inbox предложений, сквозная панель соавтора, симпл/мануал старт.
 * См. 00docs/story-author-copilot-design.md.
 */
import { useMemo, useState } from 'react';
import type { JSX, ReactNode } from 'react';
import {
  BookOpen,
  Bot,
  Check,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  ClipboardCheck,
  Feather,
  Inbox,
  Link2,
  Lock,
  Map,
  MapPin,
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

type SceneId = 'start' | 'dashboard' | 'codex' | 'prepare' | 'inbox';

type StartMode = 'simple' | 'manual';

type Proposal = {
  readonly id: string;
  readonly kind: string;
  readonly title: string;
  readonly provenance: string;
  readonly provenanceGroup: 'scene' | 'draft' | 'copilot';
  readonly body: ReactNode;
};

const SCENE_SEGMENTS = [
  { id: 'start', label: '0 · Старт' },
  { id: 'dashboard', label: '1 · Проект' },
  { id: 'codex', label: '2 · Кодекс' },
  { id: 'prepare', label: '3 · Подготовка' },
  { id: 'inbox', label: '4 · Inbox' },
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

const COPILOT_PLAN = [
  { kind: 'Параметры', text: 'Жанр: слайс-оф-лайф + городское фэнтези · тон тёплый · подача размеренная' },
  { kind: 'Персонаж', text: 'Гризельда — хозяйка таверны, отставная авантюристка; держит место в узде' },
  { kind: 'Персонаж', text: 'Тобиас — городской писарь; застенчив, тайно влюблён в бардессу' },
  { kind: 'Персонаж', text: 'Лира — бардесса; собирает истории постояльцев в песни' },
  { kind: 'Локация', text: 'Таверна «Пёстрый Котелок» — сцена почти всех событий' },
  { kind: 'Связи', text: '3 связи: Гризельда⇄Тобиас, Тобиас→Лира (приватная), Лира⇄Гризельда' },
  { kind: 'Сцена', text: '«Дождливый вечер» — стартовая сцена с тремя НПС' },
] as const;

const PROPOSALS: readonly Proposal[] = [
  {
    id: 'p1',
    kind: 'Изменение поля',
    title: 'Тобиас · связи',
    provenance: 'сцена «Утро забот», ход 14',
    provenanceGroup: 'scene',
    body: (
      <>
        <span className={styles.diffOld}>дружит с Лирой; робеет в её присутствии</span>
        <br />
        <span className={styles.diffNew}>
          дружит с Лирой; робеет; Лира теперь знает о его стихах
        </span>
      </>
    ),
  },
  {
    id: 'p2',
    kind: 'Новый фантом',
    title: 'Лира → Тобиас',
    provenance: 'сцена «Утро забот», ход 17',
    provenanceGroup: 'scene',
    body: 'Лира воспринимает стихи Тобиаса как настоящую магию и видит в нём источник вдохновения.',
  },
  {
    id: 'p3',
    kind: 'Изменение поля',
    title: 'Гризельда · манеры',
    provenance: 'сцена «Утро забот», ход 21',
    provenanceGroup: 'scene',
    body: (
      <>
        <span className={styles.diffOld}>ворчит; протирает кружки до скрипа</span>
        <br />
        <span className={styles.diffNew}>
          ворчит; протирает кружки до скрипа; смягчается при упоминании старого отряда
        </span>
      </>
    ),
  },
  {
    id: 'p4',
    kind: 'Новая память',
    title: 'Финеас · видел',
    provenance: 'сцена «Утро забот», ход 9',
    provenanceGroup: 'scene',
    body: 'Финеас видел, как купец Дорн прятал письмо под стойку, пока Гризельда отвернулась.',
  },
  {
    id: 'p5',
    kind: 'Новая локация',
    title: 'Рыночная площадь',
    provenance: 'черновик, §3 «Ярмарка»',
    provenanceGroup: 'draft',
    body: 'Мощёная площадь у ратуши Тихого Брода; в ярмарочные дни — сердце города и слухов.',
  },
  {
    id: 'p6',
    kind: 'Новая связь',
    title: 'Мадам Роза ⇄ Купеческая гильдия',
    provenance: 'черновик, §5',
    provenanceGroup: 'draft',
    body: '«Поставляет сплетни» — Роза обменивает слухи завсегдатаев на скидки гильдии.',
  },
  {
    id: 'p7',
    kind: 'Новый персонаж',
    title: 'Мастер Корвин',
    provenance: 'соавтор, тред «Антагонист гильдии»',
    provenanceGroup: 'copilot',
    body: 'Ростовщик, скупивший долги Дорна. Вежлив, методичен, никогда не повышает голос. + 2 связи, + 1 линия.',
  },
];

const INBOX_FILTERS = [
  { id: 'all', label: 'Все' },
  { id: 'scene', label: 'После сцены' },
  { id: 'draft', label: 'Из черновика' },
  { id: 'copilot', label: 'От соавтора' },
] as const;

export function AuthorConceptScreen(): JSX.Element {
  const [scene, setScene] = useState<SceneId>('start');

  return (
    <section aria-label="Концепт интерфейса автора" className={styles.screen}>
      <div className={styles.protoBar}>
        <span className={styles.protoLabel}>Концепт-прототип</span>
        <span className={styles.protoHint}>
          Данные статичны · сцены переключаются вручную, в реальном UI это один экран проекта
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
        <StartScene />
      ) : (
        <div className={styles.layout}>
          <div className={styles.main}>
            {scene === 'dashboard' ? <DashboardScene onOpenScene={setScene} /> : null}
            {scene === 'codex' ? <CodexScene /> : null}
            {scene === 'prepare' ? <PrepareScene /> : null}
            {scene === 'inbox' ? <InboxScene /> : null}
          </div>
          <CopilotPanel />
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Сцена 0: старт — симпл (идея) и мануал (руками), переключаемые     */
/* ------------------------------------------------------------------ */

function StartScene(): JSX.Element {
  const [mode, setMode] = useState<StartMode>('simple');
  const [idea, setIdea] = useState(
    'Уютная таверна в маленьком городе, где еда чуть-чуть волшебная. Хозяйка — отставная авантюристка, вокруг — завсегдатаи со своими тайнами.',
  );
  const [planVisible, setPlanVisible] = useState(false);
  const [trusted, setTrusted] = useState(true);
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
        <>
          <div className={styles.card}>
            <h2 className={styles.cardTitle}>
              <Sparkles aria-hidden size={16} /> Расскажи, о чём история
            </h2>
            <p className={styles.cardSub}>
              Пары предложений достаточно. Соавтор соберёт стартовый проект, дальше уточните вместе.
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
              <label className={styles.trustToggle}>
                <input
                  checked={trusted}
                  onChange={(event) => setTrusted(event.target.checked)}
                  type="checkbox"
                />
                Доверенный режим: применять сразу, без inbox (проект пустой — цена ошибки ноль)
              </label>
              <Button onClick={() => setPlanVisible(true)} variant="primary">
                <Wand2 aria-hidden size={14} /> Собрать проект
              </Button>
            </div>
          </div>

          {planVisible ? (
            <div className={`${styles.card} ${styles.planCard}`}>
              <h2 className={styles.cardTitle}>
                <Bot aria-hidden size={16} /> План соавтора
              </h2>
              <p className={styles.planIntro}>
                Понял: уютное городское фэнтези в таверне, тёплый тон, камерный состав. Вот что я
                создам — вычеркни лишнее или попроси иначе:
              </p>
              <ul className={styles.planList}>
                {COPILOT_PLAN.map((item) => (
                  <li className={styles.planItem} key={item.text}>
                    <Check aria-hidden className={styles.checkIconOk} size={15} />
                    <span className={styles.planItemText}>
                      <span className={styles.planItemKind}>{item.kind}</span>
                      <br />
                      {item.text}
                    </span>
                  </li>
                ))}
              </ul>
              <div className={styles.planFooter}>
                <span className={styles.subtle}>
                  {trusted
                    ? 'Доверенный режим: всё уйдёт сразу в кодекс, откат — через журнал'
                    : 'Всё уйдёт в inbox предложений, применишь сам'}
                </span>
                <Button>Пересобрать</Button>
                <Button variant="primary">Создать проект</Button>
              </div>
            </div>
          ) : null}
        </>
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
/* Сцена 1: дашборд деятельности                                       */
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
        <div className={styles.stepRow}>
          <Inbox aria-hidden size={16} />
          <span className={styles.stepText}>
            <strong>7 предложений</strong> ждут разбора после сцены «Утро забот» и правок черновика
          </span>
          <span className={styles.stepActions}>
            <Button onClick={() => onOpenScene('inbox')} variant="primary">
              Разобрать inbox
            </Button>
          </span>
        </div>
      </div>

      <div className={styles.activityGrid}>
        <button className={styles.activityCard} onClick={() => onOpenScene('dashboard')} type="button">
          <span className={styles.activityHead}>
            <PenLine aria-hidden size={17} />
            <span className={styles.activityName}>Замысел</span>
            <Badge tone="warning">2 не разобрано</Badge>
          </span>
          <span className={styles.activityMeta}>
            Черновик · 14 абзацев · правился вчера. Два новых абзаца про ярмарку ещё не разнесены в
            кодекс.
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

        <button className={styles.activityCard} onClick={() => onOpenScene('inbox')} type="button">
          <span className={styles.activityHead}>
            <PlayCircle aria-hidden size={17} />
            <span className={styles.activityName}>Игра и последствия</span>
            <Badge tone="info">7 в inbox</Badge>
          </span>
          <span className={styles.activityMeta}>
            Последняя сессия — «Утро забот», вчера. Сцена завершена: мир предлагает измениться в 7
            местах.
          </span>
          <span className={styles.activityFoot}>
            Разобрать предложения <ChevronRight aria-hidden size={13} />
          </span>
        </button>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Сцена 2: кодекс — сущность как вики-страница                        */
/* ------------------------------------------------------------------ */

function CodexScene(): JSX.Element {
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
            <span className={`${styles.seg} ${styles.subtle}`} title="Одежда · не задано">
              + одежда…
            </span>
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
/* Сцена 3: подготовка сцены                                           */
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
/* Сцена 4: inbox предложений                                          */
/* ------------------------------------------------------------------ */

function InboxScene(): JSX.Element {
  const [filter, setFilter] = useState<string>('all');
  const [resolved, setResolved] = useState<ReadonlySet<string>>(new Set());

  const visible = useMemo(
    () =>
      PROPOSALS.filter((proposal) => filter === 'all' || proposal.provenanceGroup === filter),
    [filter],
  );
  const pendingCount = PROPOSALS.length - resolved.size;

  function resolveOne(id: string): void {
    setResolved((current) => new Set([...current, id]));
  }

  function resolveAll(): void {
    setResolved(new Set(PROPOSALS.map((proposal) => proposal.id)));
  }

  return (
    <>
      <div>
        <span className={styles.kicker}>Inbox · единый стейджинг</span>
        <h1 className={styles.pageTitle}>Предложения</h1>
        <p className={styles.pageSub}>
          Всё машинное — после сцены, из черновика, от соавтора — попадает сюда. Accept переносит в
          кодекс как канон; в кодексе полуфабрикатов не бывает.
        </p>
      </div>

      <div className={styles.inboxFilters}>
        {INBOX_FILTERS.map((item) => (
          <button
            className={`${styles.chip} ${filter === item.id ? styles.chipActive : ''}`}
            key={item.id}
            onClick={() => setFilter(item.id)}
            type="button"
          >
            {item.label}
            {item.id === 'all' ? ` · ${PROPOSALS.length}` : ''}
          </button>
        ))}
      </div>

      {visible.map((proposal) => {
        const isResolved = resolved.has(proposal.id);

        return (
          <div
            className={`${styles.propCard} ${isResolved ? styles.propAccepted : ''}`}
            key={proposal.id}
          >
            <div className={styles.propHead}>
              <Badge tone={proposal.provenanceGroup === 'copilot' ? 'info' : 'default'}>
                {proposal.kind}
              </Badge>
              <span className={styles.propTitle}>{proposal.title}</span>
              <span className={styles.propProv}>
                {proposal.provenanceGroup === 'scene' ? (
                  <PlayCircle aria-hidden size={13} />
                ) : proposal.provenanceGroup === 'draft' ? (
                  <Feather aria-hidden size={13} />
                ) : (
                  <Sparkles aria-hidden size={13} />
                )}
                {proposal.provenance}
              </span>
            </div>
            <div className={styles.diffBlock}>{proposal.body}</div>
            <div className={styles.propActions}>
              {isResolved ? (
                <Badge tone="success">Принято · в кодексе</Badge>
              ) : (
                <>
                  <Button variant="ghost">Открыть</Button>
                  <Button>
                    <X aria-hidden size={13} /> Отклонить
                  </Button>
                  <Button onClick={() => resolveOne(proposal.id)} variant="primary">
                    <Check aria-hidden size={13} /> Принять
                  </Button>
                </>
              )}
            </div>
          </div>
        );
      })}

      <div className={styles.batchBar}>
        <span className={styles.batchText}>
          {pendingCount > 0 ? (
            <>
              <strong>{pendingCount}</strong> предложений ждут решения
            </>
          ) : (
            'Всё разобрано — кодекс синхронизирован с игрой'
          )}
        </span>
        <span className={styles.batchActions}>
          <Button disabled={pendingCount === 0}>Отклонить все</Button>
          <Button disabled={pendingCount === 0} onClick={resolveAll} variant="primary">
            <Check aria-hidden size={13} /> Принять все ({pendingCount})
          </Button>
        </span>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Панель соавтора — одна на весь проект, треды-задачи                 */
/* ------------------------------------------------------------------ */

function CopilotPanel(): JSX.Element {
  return (
    <aside aria-label="Соавтор" className={styles.copilot}>
      <div className={styles.copilotHead}>
        <div className={styles.copilotTitleRow}>
          <Sparkles aria-hidden size={15} />
          <span className={styles.copilotTitle}>Соавтор</span>
          <Badge tone="info">оркестратор</Badge>
        </div>
        <select aria-label="Тред соавтора" className={styles.threadSelect} defaultValue="thread-1">
          <option value="thread-1">Тред: Антагонист гильдии · активен</option>
          <option value="thread-2">Тред: Прибраться после плейтеста</option>
          <option value="thread-3">Тред: Тайна Финеаса · закрыт (сводка)</option>
          <option value="new">+ Новый тред…</option>
        </select>
      </div>

      <div className={styles.copilotChat}>
        <div className={`${styles.msg} ${styles.msgUser}`}>
          Хочу антагониста, связанного с купеческой гильдией. Не карикатурного злодея — кого-то, кто
          давит на Дорна.
        </div>
        <div className={`${styles.msg} ${styles.msgBot}`}>
          В кодексе уже есть линия «Скрытое разорение Дорна» и Купеческая гильдия. Предлагаю
          ростовщика, который скупил долги Дорна и теперь вежливо диктует условия. Собрал
          предложение:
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
            <Badge tone="info">
              <Inbox aria-hidden size={10} /> в inbox · ждёт решения
            </Badge>
            <Button variant="ghost">Открыть в inbox</Button>
          </div>
        </div>
        <div className={`${styles.msg} ${styles.msgBot}`}>
          Скрыть его влияние от завсегдатаев? Могу пометить связь с Дорном приватной — тогда в сцене
          её можно будет раскрыть как поворот.
        </div>
      </div>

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
