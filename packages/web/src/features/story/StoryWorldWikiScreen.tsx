import { useEffect, useMemo, useState, type JSX } from 'react';
import { ArrowLeft, BookOpen, Map, Plus, SlidersHorizontal, Sparkles } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, IconButton } from '@shared/ui';
import {
  selectCopilotAppliedSeq,
  useCopilotPanelController,
} from './copilot/copilot-panel-controller';
import { StoryCodexTocPanel } from './StoryEntityWikiScreen';
import { StoryEntityCreateDialog, type StoryCreatedEntity } from './story-entity-create-dialog';
import { buildStoryCodexToc } from './story-entity-wiki-model';
import { storyCodexQueryKeys } from './story-codex-query-keys';
import styles from './StoryEntityWikiScreen.module.css';

type StoryWorldWikiScreenProps = {
  readonly onBackToProject: () => Promise<void> | void;
  readonly onOpenEntity: (entityId: string, kindId: string) => Promise<void> | void;
  readonly onOpenMap: () => void;
  readonly onOpenProfileFields: () => void;
  readonly projectId: string;
};

/**
 * Обзорный вики-экран мира — landing плитки «Мир» на пульте. Плитка ведёт СЮДА, когда в кодексе ещё
 * нет ни одной сущности с вики (иначе она открывает вики первой сущности напрямую — см.
 * resolveStoryWorldCardTarget/StoryProjectHub): без этого экрана «Мир» на пустом проекте фолбэчил на
 * карту, и создать сущности с него было нельзя. Карта осталась отдельной поверхностью — только по
 * кнопке «Карта».
 *
 * Переиспользует StoryCodexTocPanel (тот же список + «+ Создать», что и на вики сущности) — левая
 * колонка листает весь живой кодекс, клик по сущности открывает её вики. Сущности грузятся тем же
 * react-query ключом, что инвалидирует StoryCodexDrawer при создании (storyCodexQueryKeys.entities),
 * поэтому только что созданная сущность появляется в списке без F5; copilot-создание (entity.create/
 * entity.patch) инвалидирует ключ через appliedSeq-подписку ниже.
 */
export function StoryWorldWikiScreen({
  onBackToProject,
  onOpenEntity,
  onOpenMap,
  onOpenProfileFields,
  projectId,
}: StoryWorldWikiScreenProps): JSX.Element {
  const [tocQuery, setTocQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const queryClient = useQueryClient();
  const openCopilotPanel = useCopilotPanelController((state) => state.open);
  const appliedEntityCreateSeq = useCopilotPanelController(
    selectCopilotAppliedSeq('entity.create'),
  );
  const appliedEntityPatchSeq = useCopilotPanelController(selectCopilotAppliedSeq('entity.patch'));
  // Сумма монотонна — единый триггер инвалидации: «Принять» entity.create/patch в панели соавтора
  // должно показать новую/переименованную сущность в списке слева без F5.
  const appliedCodexSeq = appliedEntityCreateSeq + appliedEntityPatchSeq;

  const entitiesQuery = useQuery({
    queryKey: storyCodexQueryKeys.entities(projectId),
    queryFn: () => window.infinity.storyCodex.listEntities({ projectId }),
  });

  const entities = useMemo(() => entitiesQuery.data ?? [], [entitiesQuery.data]);
  const toc = useMemo(() => buildStoryCodexToc(entities, tocQuery), [entities, tocQuery]);
  const hasEntities = entities.length > 0;

  useEffect(() => {
    if (appliedCodexSeq === 0) {
      return;
    }

    void queryClient.invalidateQueries({ queryKey: storyCodexQueryKeys.entities(projectId) });
  }, [appliedCodexSeq, projectId, queryClient]);

  function handleBack(): void {
    void onBackToProject();
  }

  function handleTocSelect(entityId: string, kindId: string): void {
    void onOpenEntity(entityId, kindId);
  }

  function handleCreateEntity(): void {
    setCreateOpen(true);
  }

  function handleEntityCreated(entity: StoryCreatedEntity): void {
    setCreateOpen(false);
    // Свежая сущность в список кодекса + сразу в её вики (создал — редактируешь). Виды пикера все
    // имеют вики-роут, поэтому onOpenEntity не no-op.
    void queryClient.invalidateQueries({ queryKey: storyCodexQueryKeys.entities(projectId) });
    void onOpenEntity(entity.id, entity.kindId);
  }

  function handleDiscussWithCopilot(): void {
    openCopilotPanel({ prompt: 'Извлеки сущности из черновика в кодекс истории.' });
  }

  return (
    <section aria-labelledby="story-world-wiki-title" className={styles.screen}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <BookOpen size={16} aria-hidden="true" />
            Story codex
          </span>
          <h1 id="story-world-wiki-title">Мир</h1>
          <p>Кодекс истории</p>
        </div>
        <div className={styles.actions}>
          <IconButton label="Назад к пульту" onClick={handleBack}>
            <ArrowLeft size={17} aria-hidden="true" />
          </IconButton>
          <Button onClick={onOpenProfileFields}>
            <SlidersHorizontal size={16} aria-hidden="true" />
            Настроить поля
          </Button>
          <Button onClick={onOpenMap}>
            <Map size={16} aria-hidden="true" />
            Карта
          </Button>
        </div>
      </header>

      {entitiesQuery.isError ? (
        <p className={styles.message}>Не удалось загрузить кодекс мира.</p>
      ) : (
        <div className={styles.codex}>
          <StoryCodexTocPanel
            activeEntityId=""
            isWorldActive
            onCreateEntity={handleCreateEntity}
            onQueryChange={setTocQuery}
            onSelect={handleTocSelect}
            projectId={projectId}
            query={tocQuery}
            toc={toc}
          />
          <article className={styles.doc}>
            <section className={styles.docSection}>
              <h2 className={styles.docH}>{hasEntities ? 'Кодекс мира' : 'Мир пока пуст'}</h2>
              <p className={styles.docText}>
                {hasEntities
                  ? 'Выбери сущность в списке слева, чтобы открыть и отредактировать её вики.'
                  : 'Создай первую сущность вручную или извлеки их из черновика через соавтора.'}
              </p>
              <div className={styles.worldWikiActions}>
                <Button onClick={handleCreateEntity} variant="primary">
                  <Plus size={16} aria-hidden="true" />
                  Создать сущность
                </Button>
                {!hasEntities ? (
                  <Button onClick={handleDiscussWithCopilot}>
                    <Sparkles size={16} aria-hidden="true" />
                    Соавтору
                  </Button>
                ) : null}
              </div>
            </section>
          </article>
        </div>
      )}

      {createOpen ? (
        <StoryEntityCreateDialog
          onCancel={() => setCreateOpen(false)}
          onCreated={handleEntityCreated}
          projectId={projectId}
        />
      ) : null}
    </section>
  );
}
