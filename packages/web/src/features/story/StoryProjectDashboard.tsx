import { useEffect, useState, type JSX } from 'react';
import {
  BookOpen,
  CircleAlert,
  CircleCheck,
  ClipboardCheck,
  Map,
  PenLine,
  PlayCircle,
} from 'lucide-react';
import { Badge, Button } from '@shared/ui';
import {
  buildStoryDashboardCards,
  resolveStoryReadinessChecklistNavigation,
  type StoryDashboardCard,
  type StoryDashboardCardId,
  type StoryDashboardChecklistNavigation,
  type StoryDashboardLayerStat,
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
  preparation: ClipboardCheck,
  play: PlayCircle,
};

type StoryProjectDashboardProps = {
  readonly entities: readonly StoryCodexEntity[];
  readonly layerStats: readonly StoryDashboardLayerStat[];
  readonly onNavigateChecklistTarget: (navigation: StoryDashboardChecklistNavigation) => void;
  readonly onOpenCard: (cardId: StoryDashboardCardId) => void;
  readonly onOpenMap: () => void;
  readonly projectId: string;
  readonly projectTitle: string;
  readonly sessions: readonly StoryHubSession[];
  readonly storySetup: StoryProjectDashboardStorySetup;
};

export function StoryProjectDashboard({
  entities,
  layerStats,
  onNavigateChecklistTarget,
  onOpenCard,
  onOpenMap,
  projectId,
  projectTitle,
  sessions,
  storySetup,
}: StoryProjectDashboardProps): JSX.Element {
  const [readinessState, setReadinessState] = useState<ReadinessLoadState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;

    async function loadChecklist(): Promise<void> {
      setReadinessState({ status: 'loading' });

      try {
        const response = await window.infinity.storyReadiness.getChecklist({ projectId });

        if (!cancelled) {
          setReadinessState({ status: 'loaded', items: response.items });
        }
      } catch {
        if (!cancelled) {
          setReadinessState({ status: 'error' });
        }
      }
    }

    void loadChecklist();

    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const cards = buildStoryDashboardCards({ layerStats, sessions, storySetup });

  return (
    <div className={styles.dashboard}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>Story Hub</span>
          <h1 id="project-title">{projectTitle}</h1>
        </div>
        <Button onClick={onOpenMap} variant="secondary">
          <Map aria-hidden="true" size={16} />
          Карта
        </Button>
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
        <li className={styles.checklistRow} key={item.id}>
          <CircleAlert aria-hidden="true" className={styles.checklistIcon} size={16} />
          <div className={styles.checklistText}>
            <strong>{item.title}</strong>
            {item.description.length > 0 ? <span>{item.description}</span> : null}
          </div>
          <Button
            onClick={() => onNavigate(resolveStoryReadinessChecklistNavigation(item, entities))}
            variant="secondary"
          >
            Исправить
          </Button>
        </li>
      ))}
    </ul>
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

  return (
    <button className={styles.activityCard} onClick={onOpen} type="button">
      <span className={styles.activityHead}>
        <Icon aria-hidden="true" size={17} />
        <span className={styles.activityName}>{card.title}</span>
        {card.badge !== null ? <Badge tone={card.badge.tone}>{card.badge.label}</Badge> : null}
      </span>
      <span className={styles.activityMeta}>{card.meta}</span>
    </button>
  );
}
