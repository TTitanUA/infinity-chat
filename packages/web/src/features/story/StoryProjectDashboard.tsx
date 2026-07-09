import { useEffect, useState, type JSX } from 'react';
import {
  Archive,
  BookOpen,
  Brain,
  CircleAlert,
  CircleCheck,
  Map,
  PenLine,
  PlayCircle,
  Settings,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { Badge, Button, IconButton } from '@shared/ui';
import { buildChecklistCopilotPrompt } from './copilot/copilot-panel-model';
import {
  selectCopilotStoryDataAppliedSeq,
  useCopilotPanelController,
} from './copilot/copilot-panel-controller';
import {
  buildStoryDashboardCards,
  buildStoryDashboardLayerStats,
  resolveStoryReadinessChecklistNavigation,
  type StoryDashboardCard,
  type StoryDashboardCardId,
  type StoryDashboardChecklistNavigation,
  type StoryProjectDashboardStorySetup,
  type StoryReadinessChecklistItem,
} from './story-project-dashboard-model';
import type { StoryCodexEntity, StoryHubSession } from './story-project-hub-map-model';
import styles from './StoryProjectDashboard.module.css';

type ReadinessLoadState =
  | { readonly status: 'loading' }
  | { readonly status: 'loaded'; readonly items: readonly StoryReadinessChecklistItem[] }
  | { readonly status: 'error' };

const dashboardCardIcons: Record<StoryDashboardCardId, typeof PenLine> = {
  concept: PenLine,
  world: BookOpen,
  play: PlayCircle,
};

type StoryProjectDashboardProps = {
  readonly entities: readonly StoryCodexEntity[];
  readonly onNavigateChecklistTarget: (navigation: StoryDashboardChecklistNavigation) => void;
  readonly onOpenArchive: () => void;
  readonly onOpenCard: (cardId: StoryDashboardCardId) => void;
  readonly onOpenMap: () => void;
  readonly onOpenMemory: () => void;
  readonly onOpenParameters: () => void;
  readonly onProjectSettingsOpen: () => void;
  readonly projectId: string;
  readonly projectTitle: string;
  // Бамп от пульта (возврат сущности/связи из архива) — идёт вне пути apply соавтора, поэтому
  // отдельным сигналом заставляет перечитать чек-лист заодно с плитками, чтобы «Что дальше» не
  // расходился со свежестью «Мира».
  readonly reloadToken: number;
  readonly sessions: readonly StoryHubSession[];
  readonly storySetup: StoryProjectDashboardStorySetup;
};

export function StoryProjectDashboard({
  entities,
  onNavigateChecklistTarget,
  onOpenArchive,
  onOpenCard,
  onOpenMap,
  onOpenMemory,
  onOpenParameters,
  onProjectSettingsOpen,
  projectId,
  projectTitle,
  reloadToken,
  sessions,
  storySetup,
}: StoryProjectDashboardProps): JSX.Element {
  const [readinessState, setReadinessState] = useState<ReadinessLoadState>({ status: 'loading' });
  const layerStats = buildStoryDashboardLayerStats(entities);
  // «Принять» в панели соавтора меняет готовность проекта (новая сущность без целей, созданная
  // сцена, заполненный черновик) — пересчитываем чек-лист по тому же счётчику, что и плитки пульта.
  const appliedStoryDataSeq = useCopilotPanelController(selectCopilotStoryDataAppliedSeq);

  useEffect(() => {
    let cancelled = false;

    async function loadChecklist(): Promise<void> {
      // Stale-while-revalidate: «Проверяем готовность...» только на первичной загрузке; перезагрузки
      // после «Принять» держат текущий чек-лист видимым, заменяя его атомарно по приходу свежего.
      setReadinessState((previous) => (previous.status === 'loaded' ? previous : { status: 'loading' }));

      try {
        const response = await window.infinity.storyReadiness.getChecklist({ projectId });

        if (!cancelled) {
          setReadinessState({ status: 'loaded', items: response.items });
        }
      } catch {
        if (!cancelled) {
          setReadinessState((previous) => (previous.status === 'loaded' ? previous : { status: 'error' }));
        }
      }
    }

    void loadChecklist();

    return () => {
      cancelled = true;
    };
  }, [projectId, appliedStoryDataSeq, reloadToken]);

  const cards = buildStoryDashboardCards({ layerStats, sessions, storySetup });

  return (
    <div className={styles.dashboard}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>Story Hub</span>
          <h1 id="project-title">{projectTitle}</h1>
        </div>
        <div className={styles.headerActions}>
          <IconButton label="Настройки проекта" onClick={onProjectSettingsOpen}>
            <Settings aria-hidden="true" size={17} />
          </IconButton>
          <IconButton label="Открыть параметры истории" onClick={onOpenParameters}>
            <SlidersHorizontal aria-hidden="true" size={17} />
          </IconButton>
          <IconButton label="Открыть память проекта" onClick={onOpenMemory}>
            <Brain aria-hidden="true" size={17} />
          </IconButton>
          <IconButton label="Открыть архив" onClick={onOpenArchive}>
            <Archive aria-hidden="true" size={17} />
          </IconButton>
          <Button onClick={onOpenMap} variant="secondary">
            <Map aria-hidden="true" size={16} />
            Карта
          </Button>
        </div>
      </header>

      <section aria-label="Что дальше" className={styles.nextCard}>
        <h2 className={styles.cardTitle}>
          <CircleAlert aria-hidden="true" size={16} />
          Что дальше
        </h2>
        <StoryReadinessChecklistBody
          entities={entities}
          onNavigate={onNavigateChecklistTarget}
          state={readinessState}
        />
      </section>

      <div className={styles.activityGrid}>
        {cards.map((card) => (
          <StoryDashboardActivityCard card={card} key={card.id} onOpen={() => onOpenCard(card.id)} />
        ))}
      </div>
    </div>
  );
}

function StoryReadinessChecklistBody({
  entities,
  onNavigate,
  state,
}: {
  readonly entities: readonly StoryCodexEntity[];
  readonly onNavigate: (navigation: StoryDashboardChecklistNavigation) => void;
  readonly state: ReadinessLoadState;
}): JSX.Element {
  if (state.status === 'loading') {
    return <p className={styles.message}>Проверяем готовность проекта...</p>;
  }

  if (state.status === 'error') {
    return <p className={styles.message}>Не удалось загрузить чек-лист готовности.</p>;
  }

  if (state.items.length === 0) {
    return (
      <p className={styles.allGood} role="status">
        <CircleCheck aria-hidden="true" size={16} />
        Всё в порядке — можно играть.
      </p>
    );
  }

  return (
    <ul className={styles.checklist}>
      {state.items.map((item) => (
        <StoryReadinessChecklistRow
          entities={entities}
          item={item}
          key={item.id}
          onNavigate={onNavigate}
        />
      ))}
    </ul>
  );
}

function StoryReadinessChecklistRow({
  entities,
  item,
  onNavigate,
}: {
  readonly entities: readonly StoryCodexEntity[];
  readonly item: StoryReadinessChecklistItem;
  readonly onNavigate: (navigation: StoryDashboardChecklistNavigation) => void;
}): JSX.Element {
  const openCopilotPanel = useCopilotPanelController((state) => state.open);

  function handleAskCopilot(): void {
    openCopilotPanel({ prompt: buildChecklistCopilotPrompt(item) });
  }

  return (
    <li className={styles.checklistRow}>
      <CircleAlert aria-hidden="true" className={styles.checklistIcon} size={16} />
      <div className={styles.checklistText}>
        <strong>{item.title}</strong>
        {item.description.length > 0 ? <span>{item.description}</span> : null}
      </div>
      <div className={styles.checklistActions}>
        <Button onClick={handleAskCopilot} variant="secondary">
          <Sparkles aria-hidden="true" size={14} />
          Соавтору
        </Button>
        <Button
          onClick={() => onNavigate(resolveStoryReadinessChecklistNavigation(item, entities))}
          variant="secondary"
        >
          Исправить
        </Button>
      </div>
    </li>
  );
}

function StoryDashboardActivityCard({
  card,
  onOpen,
}: {
  readonly card: StoryDashboardCard;
  readonly onOpen: () => void;
}): JSX.Element {
  const Icon = dashboardCardIcons[card.id];
  // «Игра и последствия» — единственная плитка нижнего ряда после сноса «Подготовки»: тянем её на
  // обе колонки, чтобы ряд не оставался наполовину пустым.
  const className =
    card.id === 'play' ? `${styles.activityCard} ${styles.activityCardWide}` : styles.activityCard;

  return (
    <button className={className} onClick={onOpen} type="button">
      <span className={styles.activityHead}>
        <Icon aria-hidden="true" size={17} />
        <span className={styles.activityName}>{card.title}</span>
        {card.badge !== null ? <Badge tone={card.badge.tone}>{card.badge.label}</Badge> : null}
      </span>
      <span className={styles.activityMeta}>{card.meta}</span>
    </button>
  );
}
