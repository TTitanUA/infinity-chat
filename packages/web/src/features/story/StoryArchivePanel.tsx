import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArchiveRestore } from 'lucide-react';
import type { JSX } from 'react';
import {
  Badge,
  Button,
  EmptyState,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
} from '@shared/ui';
import { storyCodexQueryKeys } from './story-codex-query-keys';
import { buildStoryArchiveView } from './story-archive-panel-model';
import styles from './StoryArchivePanel.module.css';

type StoryArchivePanelProps = {
  readonly projectId: string;
  readonly onClose: () => void;
  // Вызывается после успешного возврата в игру — чтобы хаб перезагрузил карту/списки.
  readonly onRestored: () => void;
};

export function StoryArchivePanel({
  projectId,
  onClose,
  onRestored,
}: StoryArchivePanelProps): JSX.Element {
  const queryClient = useQueryClient();

  const entitiesQuery = useQuery({
    queryKey: [...storyCodexQueryKeys.entities(projectId), 'include-archived'],
    queryFn: () => window.infinity.storyCodex.listEntities({ projectId, includeArchived: true }),
  });
  const relationsQuery = useQuery({
    queryKey: [...storyCodexQueryKeys.relations(projectId), 'include-archived'],
    queryFn: () => window.infinity.storyCodex.listRelations({ projectId, includeArchived: true }),
  });

  async function handleRestored(): Promise<void> {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['story-codex', projectId] }),
      entitiesQuery.refetch(),
      relationsQuery.refetch(),
    ]);
    onRestored();
  }

  const restoreEntityMutation = useMutation({
    mutationFn: (id: string) =>
      window.infinity.storyCodex.updateEntity({ projectId, id, status: 'active' }),
    onSuccess: handleRestored,
  });
  const restoreRelationMutation = useMutation({
    mutationFn: (id: string) =>
      window.infinity.storyCodex.updateRelation({ projectId, id, status: 'active' }),
    onSuccess: handleRestored,
  });

  const isLoading = entitiesQuery.isLoading || relationsQuery.isLoading;
  const isRestoring = restoreEntityMutation.isPending || restoreRelationMutation.isPending;
  const view = buildStoryArchiveView({
    entities: entitiesQuery.data ?? [],
    relations: relationsQuery.data ?? [],
  });

  const errorMessage =
    entitiesQuery.isError || relationsQuery.isError
      ? 'Не удалось загрузить архив.'
      : restoreEntityMutation.isError || restoreRelationMutation.isError
        ? 'Не удалось вернуть в игру.'
        : null;

  return (
    <ModalBackdrop>
      <ModalDialog className={styles.dialog} labelledBy="story-archive-title">
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onClose}
          title="Архив"
          titleId="story-archive-title"
        />
        <ModalBody className={styles.body}>
          <p className={styles.hint}>
            Выведенные из игры сущности и связи сохранены в проекте, но не участвуют в сценах,
            списках и контексте рассказчика. Верните их в игру, чтобы снова использовать.
          </p>
          {errorMessage !== null ? (
            <p className={styles.error} role="alert">
              {errorMessage}
            </p>
          ) : null}
          {isLoading ? (
            <EmptyState title="Загрузка архива" />
          ) : view.isEmpty ? (
            <EmptyState title="Архив пуст" />
          ) : (
            <div className={styles.groups}>
              {view.entityGroups.map((group) => (
                <section className={styles.group} key={group.kindId}>
                  <h3 className={styles.groupTitle}>
                    {group.kindLabel}
                    <Badge tone="info">{group.items.length}</Badge>
                  </h3>
                  <ol className={styles.list}>
                    {group.items.map((item) => (
                      <li className={styles.row} key={item.id}>
                        <div className={styles.rowBody}>
                          <h4>{item.label}</h4>
                          <p>{item.summary || 'Описание не задано'}</p>
                        </div>
                        <Button
                          disabled={isRestoring}
                          onClick={() => restoreEntityMutation.mutate(item.id)}
                          variant="secondary"
                        >
                          <ArchiveRestore aria-hidden="true" size={16} />
                          Вернуть в игру
                        </Button>
                      </li>
                    ))}
                  </ol>
                </section>
              ))}
              {view.relations.length > 0 ? (
                <section className={styles.group}>
                  <h3 className={styles.groupTitle}>
                    Связи
                    <Badge tone="info">{view.relations.length}</Badge>
                  </h3>
                  <ol className={styles.list}>
                    {view.relations.map((relation) => (
                      <li className={styles.row} key={relation.id}>
                        <div className={styles.rowBody}>
                          <h4>{relation.text}</h4>
                        </div>
                        <Button
                          disabled={isRestoring}
                          onClick={() => restoreRelationMutation.mutate(relation.id)}
                          variant="secondary"
                        >
                          <ArchiveRestore aria-hidden="true" size={16} />
                          Вернуть в игру
                        </Button>
                      </li>
                    ))}
                  </ol>
                </section>
              ) : null}
            </div>
          )}
        </ModalBody>
        <ModalFooter>
          <Button onClick={onClose} variant="ghost">
            Закрыть
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}
