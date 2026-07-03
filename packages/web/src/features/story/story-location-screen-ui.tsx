import type { FormEventHandler, JSX } from 'react';
import { Archive, Bot, Eye } from 'lucide-react';
import type { StoryEntityVisibility } from '@shared/story-codex';
import {
  Button,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalFooter,
  ModalHeader,
  TextInput,
} from '@shared/ui';
import styles from './StoryCharacterScreen.module.css';
import {
  describeVisibility,
  type LocationAttributesDraft,
  type LocationEntity,
  type LocationForm,
  type LocationProfileFieldDefinition,
} from './story-location-screen-model';

export function StoryLocationScreenContent({
  activeProfileFieldDefinitions,
  entity,
  form,
  onAttributesChange,
  onFormChange,
  onSubmit,
  screenTitle,
}: {
  readonly activeProfileFieldDefinitions: readonly LocationProfileFieldDefinition[];
  readonly entity: LocationEntity | null;
  readonly form: LocationForm;
  readonly onAttributesChange: (patch: Partial<LocationAttributesDraft>) => void;
  readonly onFormChange: (patch: Partial<LocationForm>) => void;
  readonly onSubmit: FormEventHandler<HTMLFormElement>;
  readonly screenTitle: string;
}): JSX.Element {
  return (
    <main className={styles.layout}>
      <form className={styles.form} onSubmit={onSubmit}>
        <section className={styles.block}>
          <header>
            <h2>Карточка</h2>
            <p>Минимальная шапка локации: название и описание.</p>
          </header>
          <div className={styles.twoColumns}>
            <label className={styles.field}>
              <span>Название</span>
              <TextInput
                aria-label="Название"
                onChange={(event) => onFormChange({ name: event.currentTarget.value })}
                value={form.name}
              />
            </label>
          </div>
          <div className={styles.twoColumns}>
            <label className={styles.field}>
              <span>Видимость</span>
              <select
                aria-label="Видимость"
                onChange={(event) =>
                  onFormChange({ visibility: event.currentTarget.value as StoryEntityVisibility })
                }
                value={form.visibility}
              >
                <option value="assistant-visible">Видно AI</option>
                <option value="user-visible">Видно пользователю</option>
                <option value="private">Приватно</option>
              </select>
            </label>
          </div>
          <label className={styles.field}>
            <span>Описание</span>
            <textarea
              aria-label="Описание"
              onChange={(event) => onFormChange({ summary: event.currentTarget.value })}
              rows={5}
              value={form.summary}
            />
          </label>
        </section>

        <section className={styles.block}>
          <header>
            <h2>Профиль</h2>
            <p>
              Поля локации. Визуальные блоки пишутся compact tag-list через «; », чтобы лучше
              работать в промптах и SD-подобных описаниях.
            </p>
          </header>
          {activeProfileFieldDefinitions.map((field) => (
            <label className={styles.field} key={field.key}>
              <span>{field.label}</span>
              <small>{field.description}</small>
              <textarea
                aria-label={field.key}
                onChange={(event) =>
                  onAttributesChange({
                    [field.key]: event.currentTarget.value,
                  } as Partial<LocationAttributesDraft>)
                }
                rows={field.rows ?? 2}
                value={form.attributes[field.key] ?? ''}
              />
            </label>
          ))}
        </section>
      </form>

      <LocationSummarySidebar
        form={form}
        isCodexEntity={entity !== null}
        screenTitle={screenTitle}
      />
    </main>
  );
}

export function DeleteLocationDialog({
  errorMessage,
  isDeleting,
  locationTitle,
  onCancel,
  onConfirm,
}: {
  readonly errorMessage: string;
  readonly isDeleting: boolean;
  readonly locationTitle: string;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}): JSX.Element {
  return (
    <ModalBackdrop>
      <ModalDialog labelledBy="delete-location-title">
        <ModalHeader
          closeLabel="Закрыть"
          onClose={onCancel}
          title="Вывести локацию из игры?"
          titleId="delete-location-title"
        />
        <ModalBody>
          <p>
            Локация <strong>{locationTitle}</strong> будет архивирована и исчезнет из активной карты
            истории.
          </p>
          {errorMessage.length > 0 ? (
            <p role="alert" className={styles.saveError}>
              {errorMessage}
            </p>
          ) : null}
        </ModalBody>
        <ModalFooter>
          <Button disabled={isDeleting} onClick={onCancel} variant="ghost">
            Отмена
          </Button>
          <Button disabled={isDeleting} onClick={onConfirm} variant="primary">
            <Archive size={16} aria-hidden="true" />
            {isDeleting ? 'Вывожу...' : 'Вывести из игры'}
          </Button>
        </ModalFooter>
      </ModalDialog>
    </ModalBackdrop>
  );
}

export function LocationSummarySidebar({
  form,
  isCodexEntity,
  screenTitle,
}: {
  readonly form: LocationForm;
  readonly isCodexEntity: boolean;
  readonly screenTitle: string;
}): JSX.Element {
  return (
    <aside aria-label="Сводка локации" className={styles.sidebar}>
      <section className={styles.sideBlock}>
        <span className={styles.kicker}>
          <Eye size={15} aria-hidden="true" />
          Snapshot
        </span>
        <h2>{screenTitle}</h2>
        <dl className={styles.summaryList}>
          <SummaryRow label="Тип" value={form.attributes.type || 'не задано'} />
          <SummaryRow label="Функция" value={form.attributes.function || 'не задано'} />
          <SummaryRow label="Видимость" value={describeVisibility(form.visibility)} />
          <SummaryRow
            label="Источник"
            value={isCodexEntity ? 'кодекс истории' : 'кандидат карты'}
          />
        </dl>
      </section>

      <section className={styles.sideBlock}>
        <span className={styles.kicker}>
          <Bot size={15} aria-hidden="true" />
          AI
        </span>
        <h2>Ассистент локации</h2>
        <p>{form.summary || 'Описание локации пока не задано.'}</p>
      </section>

      <section className={styles.sideBlock}>
        <h2>Связи</h2>
        <p>{form.attributes.relations_summary || 'Связи пока не заданы.'}</p>
      </section>
    </aside>
  );
}

function SummaryRow({
  label,
  value,
}: {
  readonly label: string;
  readonly value: string;
}): JSX.Element {
  return (
    <div className={styles.summaryRow}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
