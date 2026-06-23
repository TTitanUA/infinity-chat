import { useMemo, useState, type JSX } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import { Button, Field, StatusChip, TextInput } from '@shared/ui';
import styles from '../StorySessionScreen.module.css';
import {
  gmAddConditionEdit,
  gmAddGoalEdit,
  gmClearConditionEdit,
  gmCloseGoalEdit,
  gmRevealDefaultValue,
  gmSetPositionEdit,
  type GmSceneEdit,
} from './story-gm-panel-model';

type LiveSceneState = IpcResponse<'storyScenes:getLiveSceneState'>;
type CharacterEntity = IpcResponse<'storyCodex:listEntities'>[number];

const liveStateKey = (sessionId: string): readonly unknown[] => ['story-gm-live-state', sessionId];
const entitiesKey = (projectId: string): readonly unknown[] => ['story-gm-entities', projectId];
const revisionsKey = (projectId: string): readonly unknown[] => ['story-gm-revisions', projectId];

export function StoryGmPanel({
  projectId,
  sessionId,
}: {
  readonly projectId: string;
  readonly sessionId: string;
}): JSX.Element {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const liveStateQuery = useQuery({
    queryFn: () => window.infinity.storyScenes.getLiveSceneState({ projectId, sessionId }),
    queryKey: liveStateKey(sessionId),
  });
  const entitiesQuery = useQuery({
    queryFn: () => window.infinity.storyCodex.listEntities({ projectId, kindId: 'character' }),
    queryKey: entitiesKey(projectId),
  });

  const editMutation = useMutation({
    mutationFn: (edit: GmSceneEdit) =>
      window.infinity.storyScenes.applyGmStateEdit({
        projectId,
        sessionId,
        ...(edit.present === undefined ? {} : { present: [...edit.present] }),
        ...(edit.positions === undefined ? {} : { positions: [...edit.positions] }),
        ...(edit.conditionDeltas === undefined ? {} : { conditionDeltas: [...edit.conditionDeltas] }),
        ...(edit.goalDeltas === undefined ? {} : { goalDeltas: [...edit.goalDeltas] }),
        ...(edit.perceptionReplace === undefined
          ? {}
          : {
              perceptionReplace: Object.fromEntries(
                Object.entries(edit.perceptionReplace).map(([id, entries]) => [
                  id,
                  entries.map((entry) => ({ ...entry })),
                ]),
              ),
            }),
      }),
    onSuccess: (next) => {
      queryClient.setQueryData(liveStateKey(sessionId), next);
    },
  });
  const revealMutation = useMutation({
    mutationFn: (input: Omit<IpcRequest<'storyCodex:revealAttribute'>, 'projectId' | 'sessionId'>) =>
      window.infinity.storyCodex.revealAttribute({ projectId, sessionId, ...input }),
  });

  const live = liveStateQuery.data ?? null;
  const entities = useMemo(() => entitiesQuery.data ?? [], [entitiesQuery.data]);
  const labelOf = useMemo(() => {
    const map = new Map<string, string>();

    for (const entity of live?.entities ?? []) {
      map.set(entity.entityId, entity.label);
    }
    for (const entity of entities) {
      map.set(entity.id, entity.label);
    }

    return (entityId: string): string => map.get(entityId) ?? entityId;
  }, [entities, live]);

  const applyEdit = (edit: GmSceneEdit): void => {
    editMutation.mutate(edit);
  };

  if (liveStateQuery.isPending) {
    return <p className={styles.statusText}>{t('storySession.gmPanel.loading')}</p>;
  }

  if (liveStateQuery.isError || live === null) {
    return (
      <StatusChip dotLabel={t('storySession.gmPanel.error')} role="alert" tone="warning">
        {t('storySession.gmPanel.error')}
      </StatusChip>
    );
  }

  if (live.snapshotId === null) {
    return <p className={styles.statusText}>{t('storySession.gmPanel.noScene')}</p>;
  }

  const busy = editMutation.isPending;

  return (
    <div className={styles.gmPanel}>
      {editMutation.isError ? (
        <StatusChip dotLabel={t('storySession.gmPanel.editError')} role="alert" tone="warning">
          {t('storySession.gmPanel.editError')}
        </StatusChip>
      ) : null}

      <GmPositionsEditor
        busy={busy}
        entities={entities}
        labelOf={labelOf}
        live={live}
        onApply={applyEdit}
      />
      <GmConditionsEditor
        busy={busy}
        entities={entities}
        labelOf={labelOf}
        live={live}
        onApply={applyEdit}
      />
      <GmGoalsEditor
        busy={busy}
        entities={entities}
        labelOf={labelOf}
        live={live}
        onApply={applyEdit}
      />
      <GmRevealEditor
        busy={revealMutation.isPending}
        entities={entities}
        isError={revealMutation.isError}
        onReveal={(input) => revealMutation.mutate(input)}
      />
      <GmRevisionsEditor projectId={projectId} sessionId={sessionId} />
    </div>
  );
}

function GmRevisionsEditor({
  projectId,
  sessionId,
}: {
  readonly projectId: string;
  readonly sessionId: string;
}): JSX.Element {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState<string | null>(null);
  const revisionsQuery = useQuery({
    queryFn: () => window.infinity.storyScenes.listSceneRevisions({ projectId }),
    queryKey: revisionsKey(projectId),
  });
  const revertMutation = useMutation({
    mutationFn: (sceneKey: string) =>
      window.infinity.storyScenes.revertScene({ projectId, sceneKey }),
    onSuccess: async () => {
      setConfirming(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: revisionsKey(projectId) }),
        queryClient.invalidateQueries({ queryKey: entitiesKey(projectId) }),
        queryClient.invalidateQueries({ queryKey: liveStateKey(sessionId) }),
      ]);
    },
  });
  const scenes = revisionsQuery.data?.scenes ?? [];

  return (
    <section className={styles.gmSection}>
      <h4 className={styles.gmSectionTitle}>{t('storySession.gmPanel.revisions')}</h4>
      <p className={styles.statusText}>{t('storySession.gmPanel.revisionsHint')}</p>
      {revertMutation.isError ? (
        <StatusChip dotLabel={t('storySession.gmPanel.revertError')} role="alert" tone="warning">
          {t('storySession.gmPanel.revertError')}
        </StatusChip>
      ) : null}
      <ul className={styles.gmList}>
        {scenes.map((scene) => (
          <li key={scene.sceneKey}>
            {scene.sceneKey} — {t('storySession.gmPanel.revisionCount', { count: scene.revisionCount })}
            {confirming === scene.sceneKey ? (
              <>
                <Button
                  disabled={revertMutation.isPending}
                  onClick={() => revertMutation.mutate(scene.sceneKey)}
                  variant="primary"
                >
                  {t('storySession.gmPanel.revertConfirm')}
                </Button>
                <Button
                  disabled={revertMutation.isPending}
                  onClick={() => setConfirming(null)}
                  variant="ghost"
                >
                  {t('storySession.gmPanel.revertCancel')}
                </Button>
              </>
            ) : (
              <Button
                disabled={revertMutation.isPending}
                onClick={() => setConfirming(scene.sceneKey)}
                variant="ghost"
              >
                {t('storySession.gmPanel.revert')}
              </Button>
            )}
          </li>
        ))}
        {scenes.length === 0 ? <li>{t('storySession.gmPanel.revisionsEmpty')}</li> : null}
      </ul>
    </section>
  );
}

type EditorProps = {
  readonly busy: boolean;
  readonly entities: readonly CharacterEntity[];
  readonly labelOf: (entityId: string) => string;
  readonly live: LiveSceneState;
  readonly onApply: (edit: GmSceneEdit) => void;
};

function GmPositionsEditor({ busy, entities, labelOf, live, onApply }: EditorProps): JSX.Element {
  const { t } = useTranslation();
  const [entityId, setEntityId] = useState('');
  const [where, setWhere] = useState('');
  const [pose, setPose] = useState('');
  const canSubmit = entityId.length > 0 && where.trim().length > 0 && !busy;

  return (
    <section className={styles.gmSection}>
      <h4 className={styles.gmSectionTitle}>{t('storySession.gmPanel.positions')}</h4>
      <ul className={styles.gmList}>
        {live.positions.map((position) => (
          <li key={position.entityId}>
            {labelOf(position.entityId)}: {position.where}
            {position.pose ? ` (${position.pose})` : ''}
          </li>
        ))}
        {live.positions.length === 0 ? <li>{t('storySession.gmPanel.empty')}</li> : null}
      </ul>
      <div className={styles.gmForm}>
        <EntitySelect
          entities={entities}
          onChange={setEntityId}
          placeholder={t('storySession.gmPanel.pickEntity')}
          value={entityId}
        />
        <TextInput
          aria-label={t('storySession.gmPanel.positionWhere')}
          onChange={(event) => setWhere(event.target.value)}
          placeholder={t('storySession.gmPanel.positionWhere')}
          value={where}
        />
        <TextInput
          aria-label={t('storySession.gmPanel.positionPose')}
          onChange={(event) => setPose(event.target.value)}
          placeholder={t('storySession.gmPanel.positionPose')}
          value={pose}
        />
        <Button
          disabled={!canSubmit}
          onClick={() => {
            onApply(gmSetPositionEdit(entityId, where, pose));
            setWhere('');
            setPose('');
          }}
        >
          {t('storySession.gmPanel.set')}
        </Button>
      </div>
    </section>
  );
}

function GmConditionsEditor({ busy, entities, labelOf, live, onApply }: EditorProps): JSX.Element {
  const { t } = useTranslation();
  const [entityId, setEntityId] = useState('');
  const [tag, setTag] = useState('');
  const [severity, setSeverity] = useState('');
  const canSubmit = entityId.length > 0 && tag.trim().length > 0 && !busy;

  return (
    <section className={styles.gmSection}>
      <h4 className={styles.gmSectionTitle}>{t('storySession.gmPanel.conditions')}</h4>
      <ul className={styles.gmList}>
        {Object.entries(live.conditions).flatMap(([holderId, conditions]) =>
          conditions.map((condition) => (
            <li key={`${holderId}:${condition.tag}`}>
              {labelOf(holderId)}: {condition.tag}
              {condition.severity ? ` (${condition.severity})` : ''}
              <Button
                disabled={busy}
                onClick={() => onApply(gmClearConditionEdit(holderId, condition.tag))}
                variant="ghost"
              >
                {t('storySession.gmPanel.clear')}
              </Button>
            </li>
          )),
        )}
        {Object.keys(live.conditions).length === 0 ? (
          <li>{t('storySession.gmPanel.empty')}</li>
        ) : null}
      </ul>
      <div className={styles.gmForm}>
        <EntitySelect
          entities={entities}
          onChange={setEntityId}
          placeholder={t('storySession.gmPanel.pickEntity')}
          value={entityId}
        />
        <TextInput
          aria-label={t('storySession.gmPanel.conditionTag')}
          onChange={(event) => setTag(event.target.value)}
          placeholder={t('storySession.gmPanel.conditionTag')}
          value={tag}
        />
        <TextInput
          aria-label={t('storySession.gmPanel.conditionSeverity')}
          onChange={(event) => setSeverity(event.target.value)}
          placeholder={t('storySession.gmPanel.conditionSeverity')}
          value={severity}
        />
        <Button
          disabled={!canSubmit}
          onClick={() => {
            onApply(gmAddConditionEdit(entityId, tag, severity));
            setTag('');
            setSeverity('');
          }}
        >
          {t('storySession.gmPanel.add')}
        </Button>
      </div>
    </section>
  );
}

function GmGoalsEditor({ busy, entities, labelOf, live, onApply }: EditorProps): JSX.Element {
  const { t } = useTranslation();
  const [entityId, setEntityId] = useState('');
  const [text, setText] = useState('');
  const canSubmit = entityId.length > 0 && text.trim().length > 0 && !busy;

  return (
    <section className={styles.gmSection}>
      <h4 className={styles.gmSectionTitle}>{t('storySession.gmPanel.goals')}</h4>
      <ul className={styles.gmList}>
        {Object.entries(live.goals).flatMap(([holderId, goals]) =>
          goals.map((goal) => (
            <li key={goal.id}>
              {labelOf(holderId)}: {goal.text}
              {goal.status === 'active' ? '' : ` [${goal.status}]`}
              <Button
                disabled={busy}
                onClick={() => onApply(gmCloseGoalEdit(holderId, goal.id))}
                variant="ghost"
              >
                {t('storySession.gmPanel.close')}
              </Button>
            </li>
          )),
        )}
        {Object.keys(live.goals).length === 0 ? <li>{t('storySession.gmPanel.empty')}</li> : null}
      </ul>
      <div className={styles.gmForm}>
        <EntitySelect
          entities={entities}
          onChange={setEntityId}
          placeholder={t('storySession.gmPanel.pickEntity')}
          value={entityId}
        />
        <TextInput
          aria-label={t('storySession.gmPanel.goalText')}
          onChange={(event) => setText(event.target.value)}
          placeholder={t('storySession.gmPanel.goalText')}
          value={text}
        />
        <Button
          disabled={!canSubmit}
          onClick={() => {
            onApply(gmAddGoalEdit(entityId, text));
            setText('');
          }}
        >
          {t('storySession.gmPanel.add')}
        </Button>
      </div>
    </section>
  );
}

function GmRevealEditor({
  busy,
  entities,
  isError,
  onReveal,
}: {
  readonly busy: boolean;
  readonly entities: readonly CharacterEntity[];
  readonly isError: boolean;
  readonly onReveal: (
    input: Omit<IpcRequest<'storyCodex:revealAttribute'>, 'projectId' | 'sessionId'>,
  ) => void;
}): JSX.Element {
  const { t } = useTranslation();
  const [holderEntityId, setHolderEntityId] = useState('');
  const [targetEntityId, setTargetEntityId] = useState('');
  const [attributeKey, setAttributeKey] = useState('');
  const [value, setValue] = useState('');

  const target = entities.find((entity) => entity.id === targetEntityId);
  const targetAttributes = asAttributeRecord(target?.attributes);
  const attributeKeys = useMemo(() => Object.keys(targetAttributes).sort(), [targetAttributes]);
  const canSubmit =
    holderEntityId.length > 0 &&
    targetEntityId.length > 0 &&
    holderEntityId !== targetEntityId &&
    attributeKey.length > 0 &&
    !busy;

  const prefillFromTruth = (key: string): void => {
    setAttributeKey(key);
    setValue(gmRevealDefaultValue(targetAttributes, key));
  };

  return (
    <section className={styles.gmSection}>
      <h4 className={styles.gmSectionTitle}>{t('storySession.gmPanel.reveal')}</h4>
      <p className={styles.statusText}>{t('storySession.gmPanel.revealHint')}</p>
      {isError ? (
        <StatusChip dotLabel={t('storySession.gmPanel.revealError')} role="alert" tone="warning">
          {t('storySession.gmPanel.revealError')}
        </StatusChip>
      ) : null}
      <div className={styles.gmForm}>
        <Field label={t('storySession.gmPanel.revealHolder')}>
          <EntitySelect
            entities={entities}
            onChange={setHolderEntityId}
            placeholder={t('storySession.gmPanel.pickEntity')}
            value={holderEntityId}
          />
        </Field>
        <Field label={t('storySession.gmPanel.revealTarget')}>
          <EntitySelect
            entities={entities}
            onChange={(next) => {
              setTargetEntityId(next);
              setAttributeKey('');
              setValue('');
            }}
            placeholder={t('storySession.gmPanel.pickEntity')}
            value={targetEntityId}
          />
        </Field>
        <Field label={t('storySession.gmPanel.revealAttribute')}>
          <select
            aria-label={t('storySession.gmPanel.revealAttribute')}
            className={styles.gmSelect}
            disabled={target === undefined}
            onChange={(event) => prefillFromTruth(event.target.value)}
            value={attributeKey}
          >
            <option value="">{t('storySession.gmPanel.pickAttribute')}</option>
            {attributeKeys.map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('storySession.gmPanel.revealValue')}>
          <TextInput
            aria-label={t('storySession.gmPanel.revealValue')}
            onChange={(event) => setValue(event.target.value)}
            value={value}
          />
        </Field>
        <div className={styles.gmRevealActions}>
          <Button
            disabled={!canSubmit || value.trim().length === 0}
            onClick={() =>
              onReveal({ holderEntityId, targetEntityId, attributeKey, op: 'reveal', value })
            }
            variant="primary"
          >
            {t('storySession.gmPanel.revealAction')}
          </Button>
          <Button
            disabled={!canSubmit}
            onClick={() =>
              onReveal({ holderEntityId, targetEntityId, attributeKey, op: 'hide', value: '' })
            }
            variant="ghost"
          >
            {t('storySession.gmPanel.hideAction')}
          </Button>
        </div>
      </div>
    </section>
  );
}

function asAttributeRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function EntitySelect({
  entities,
  onChange,
  placeholder,
  value,
}: {
  readonly entities: readonly CharacterEntity[];
  readonly onChange: (entityId: string) => void;
  readonly placeholder: string;
  readonly value: string;
}): JSX.Element {
  return (
    <select
      aria-label={placeholder}
      className={styles.gmSelect}
      onChange={(event) => onChange(event.target.value)}
      value={value}
    >
      <option value="">{placeholder}</option>
      {entities.map((entity) => (
        <option key={entity.id} value={entity.id}>
          {entity.label}
        </option>
      ))}
    </select>
  );
}
