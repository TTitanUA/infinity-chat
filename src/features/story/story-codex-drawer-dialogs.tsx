import { Save } from 'lucide-react';
import type { FormEvent, JSX, ReactNode } from 'react';
import type { StoryEntityVisibility, StoryEventStatus } from '@shared/story-codex';
import { formatStoryEntityRef } from '@shared/story-entity-refs';
import {
  Button,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  TextInput,
} from '@shared/ui';
import styles from './StoryCodexDrawer.module.css';
import {
  getStoryCodexEventStatusOptionLabel,
  getStoryCodexVisibilityOptionLabel,
  type StoryCodexCharacterEntity,
  type StoryCodexEntityDraft,
  type StoryCodexEventDraft,
  type StoryCodexEventLinkDraft,
  type StoryCodexRelationDraft,
} from './story-codex-drawer-model';

export function EntityDraftDialog({
  draft,
  isPending,
  onCancel,
  onChange,
  onSubmit,
}: {
  readonly draft: StoryCodexEntityDraft;
  readonly isPending: boolean;
  readonly onCancel: () => void;
  readonly onChange: (patch: Partial<StoryCodexEntityDraft>) => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}): JSX.Element {
  const formId = 'story-codex-entity-form';

  return (
    <CodexModal
      footer={
        <SaveFooter disabled={isPending || draft.label.trim().length === 0} formId={formId} />
      }
      labelledBy="story-codex-entity-title"
      onClose={onCancel}
      title={draft.id === null ? 'Новый персонаж' : 'Редактирование персонажа'}
    >
      <form className={styles.form} id={formId} onSubmit={onSubmit}>
        <label className={styles.field}>
          <span>Название</span>
          <TextInput
            aria-label="Название"
            disabled={isPending}
            onChange={(event) => onChange({ label: event.currentTarget.value })}
            value={draft.label}
          />
        </label>
        <label className={styles.field}>
          <span>Краткое описание</span>
          <textarea
            aria-label="Краткое описание"
            disabled={isPending}
            onChange={(event) => onChange({ summary: event.currentTarget.value })}
            value={draft.summary}
          />
        </label>
        <VisibilityField
          disabled={isPending}
          onChange={(visibility) => onChange({ visibility })}
          value={draft.visibility}
        />
      </form>
    </CodexModal>
  );
}

export function EventDraftDialog({
  characters,
  draft,
  isPending,
  onCancel,
  onChange,
  onSubmit,
}: {
  readonly characters: readonly StoryCodexCharacterEntity[];
  readonly draft: StoryCodexEventDraft;
  readonly isPending: boolean;
  readonly onCancel: () => void;
  readonly onChange: (patch: Partial<StoryCodexEventDraft>) => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}): JSX.Element {
  const formId = 'story-codex-event-form';

  return (
    <CodexModal
      footer={
        <SaveFooter disabled={isPending || draft.summary.trim().length === 0} formId={formId} />
      }
      labelledBy="story-codex-event-title"
      onClose={onCancel}
      title={draft.id === null ? 'Новое событие' : 'Редактирование события'}
    >
      <form className={styles.form} id={formId} onSubmit={onSubmit}>
        <label className={styles.field}>
          <span>Краткое описание</span>
          <textarea
            aria-label="Краткое описание"
            disabled={isPending}
            onChange={(event) => onChange({ summary: event.currentTarget.value })}
            value={draft.summary}
          />
        </label>
        <div className={styles.fieldPair}>
          <label className={styles.field}>
            <span>Время</span>
            <TextInput
              aria-label="Время"
              disabled={isPending}
              onChange={(event) => onChange({ storyTime: event.currentTarget.value })}
              value={draft.storyTime}
            />
          </label>
          <label className={styles.field}>
            <span>Сцена</span>
            <TextInput
              aria-label="Сцена"
              disabled={isPending}
              onChange={(event) => onChange({ sceneKey: event.currentTarget.value })}
              value={draft.sceneKey}
            />
          </label>
        </div>
        <label className={styles.field}>
          <span>Статус</span>
          <select
            aria-label="Статус"
            disabled={isPending}
            onChange={(event) =>
              onChange({ status: event.currentTarget.value as StoryEventStatus })
            }
            value={draft.status}
          >
            <option value="draft">{getStoryCodexEventStatusOptionLabel('draft')}</option>
            <option value="canon">{getStoryCodexEventStatusOptionLabel('canon')}</option>
            <option value="alternate">{getStoryCodexEventStatusOptionLabel('alternate')}</option>
            <option value="archived">{getStoryCodexEventStatusOptionLabel('archived')}</option>
          </select>
        </label>
        <EventLinksField
          characters={characters}
          disabled={isPending}
          links={draft.entityLinks}
          onChange={(entityLinks) => onChange({ entityLinks })}
        />
      </form>
    </CodexModal>
  );
}

function EventLinksField({
  characters,
  disabled,
  links,
  onChange,
}: {
  readonly characters: readonly StoryCodexCharacterEntity[];
  readonly disabled: boolean;
  readonly links: readonly StoryCodexEventLinkDraft[];
  readonly onChange: (links: readonly StoryCodexEventLinkDraft[]) => void;
}): JSX.Element | null {
  const linksByEntityId = new Map(links.map((link) => [link.entityId, link]));

  if (characters.length === 0) {
    return null;
  }

  function setLinked(entityId: string, linked: boolean): void {
    if (linked) {
      onChange([...links, { entityId, role: 'participant' }]);
      return;
    }

    onChange(links.filter((link) => link.entityId !== entityId));
  }

  function setRole(entityId: string, role: string): void {
    onChange(links.map((link) => (link.entityId === entityId ? { ...link, role } : link)));
  }

  return (
    <section aria-label="Участники события" className={styles.linkPanel}>
      {characters.map((entity) => {
        const link = linksByEntityId.get(entity.id);
        const isLinked = link !== undefined;

        return (
          <div className={styles.linkRow} key={entity.id}>
            <label className={styles.checkField}>
              <input
                aria-label={`Связать ${formatStoryEntityRef(entity)}`}
                checked={isLinked}
                disabled={disabled}
                onChange={(event) => setLinked(entity.id, event.currentTarget.checked)}
                type="checkbox"
              />
              <span>{formatStoryEntityRef(entity)}</span>
            </label>
            <TextInput
              aria-label={`Роль ${formatStoryEntityRef(entity)}`}
              disabled={disabled || !isLinked}
              onChange={(event) => setRole(entity.id, event.currentTarget.value)}
              value={link?.role ?? ''}
            />
          </div>
        );
      })}
    </section>
  );
}

export function RelationDraftDialog({
  characters,
  draft,
  isPending,
  onCancel,
  onChange,
  onSubmit,
}: {
  readonly characters: readonly StoryCodexCharacterEntity[];
  readonly draft: StoryCodexRelationDraft;
  readonly isPending: boolean;
  readonly onCancel: () => void;
  readonly onChange: (patch: Partial<StoryCodexRelationDraft>) => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}): JSX.Element {
  const formId = 'story-codex-relation-form';
  const disabled = isPending || characters.length < 2;

  return (
    <CodexModal
      footer={
        <SaveFooter disabled={disabled || draft.relationType.trim().length === 0} formId={formId} />
      }
      labelledBy="story-codex-relation-title"
      onClose={onCancel}
      title={draft.id === null ? 'Новая связь' : 'Редактирование связи'}
    >
      <form className={styles.form} id={formId} onSubmit={onSubmit}>
        {draft.id === null ? (
          <div className={styles.fieldPair}>
            <EntitySelect
              disabled={disabled}
              label="Источник"
              onChange={(sourceEntityId) => onChange({ sourceEntityId })}
              options={characters}
              value={draft.sourceEntityId}
            />
            <EntitySelect
              disabled={disabled}
              label="Цель"
              onChange={(targetEntityId) => onChange({ targetEntityId })}
              options={characters}
              value={draft.targetEntityId}
            />
          </div>
        ) : null}
        <label className={styles.field}>
          <span>Тип связи</span>
          <TextInput
            aria-label="Тип связи"
            disabled={disabled}
            onChange={(event) => onChange({ relationType: event.currentTarget.value })}
            value={draft.relationType}
          />
        </label>
        <label className={styles.field}>
          <span>Сила</span>
          <input
            aria-label="Сила"
            disabled={disabled}
            max={100}
            min={-100}
            onChange={(event) => onChange({ strength: event.currentTarget.value })}
            type="number"
            value={draft.strength}
          />
        </label>
        <VisibilityField
          disabled={disabled}
          onChange={(visibility) => onChange({ visibility })}
          value={draft.visibility}
        />
      </form>
    </CodexModal>
  );
}

function EntitySelect({
  disabled,
  label,
  onChange,
  options,
  value,
}: {
  readonly disabled: boolean;
  readonly label: string;
  readonly onChange: (value: string) => void;
  readonly options: readonly StoryCodexCharacterEntity[];
  readonly value: string;
}): JSX.Element {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <select
        aria-label={label}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.value)}
        value={value}
      >
        {options.map((entity) => (
          <option key={entity.id} value={entity.id}>
            {formatStoryEntityRef(entity)}
          </option>
        ))}
      </select>
    </label>
  );
}

function VisibilityField({
  disabled,
  onChange,
  value,
}: {
  readonly disabled: boolean;
  readonly onChange: (visibility: StoryEntityVisibility) => void;
  readonly value: StoryEntityVisibility;
}): JSX.Element {
  return (
    <label className={styles.field}>
      <span>Видимость</span>
      <select
        aria-label="Видимость"
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.value as StoryEntityVisibility)}
        value={value}
      >
        <option value="assistant-visible">
          {getStoryCodexVisibilityOptionLabel('assistant-visible')}
        </option>
        <option value="user-visible">{getStoryCodexVisibilityOptionLabel('user-visible')}</option>
        <option value="private">{getStoryCodexVisibilityOptionLabel('private')}</option>
      </select>
    </label>
  );
}

function SaveFooter({
  disabled,
  formId,
}: {
  readonly disabled: boolean;
  readonly formId: string;
}): JSX.Element {
  return (
    <Button disabled={disabled} form={formId} type="submit" variant="primary">
      <Save aria-hidden="true" size={16} />
      Сохранить
    </Button>
  );
}

function CodexModal({
  children,
  footer,
  labelledBy,
  onClose,
  title,
}: {
  readonly children: ReactNode;
  readonly footer: ReactNode;
  readonly labelledBy: string;
  readonly onClose: () => void;
  readonly title: string;
}): JSX.Element {
  return (
    <ModalBackdrop className={styles.modalBackdrop}>
      <ModalDialog className={styles.modalDialog} labelledBy={labelledBy}>
        <ModalHeader closeLabel="Закрыть" onClose={onClose} title={title} titleId={labelledBy} />
        <ModalBody>{children}</ModalBody>
        <ModalFooter>{footer}</ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}
