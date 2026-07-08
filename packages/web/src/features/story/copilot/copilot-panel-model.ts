import { mergeMessage, sortMessagesForDisplay, type ChatMessage } from '@features/chat/chat-message-model';
import {
  COPILOT_SURFACE_LABELS,
  copilotAttributeTemplatePayloadSchema,
  copilotBeliefAuthorPayloadSchema,
  copilotDraftPatchPayloadSchema,
  copilotEntityCreatePayloadSchema,
  copilotEntityPatchPayloadSchema,
  copilotParametersPatchPayloadSchema,
  copilotProfileFieldCreatePayloadSchema,
  copilotRelationCreatePayloadSchema,
  copilotScenePatchPayloadSchema,
  copilotSceneProposePayloadSchema,
} from '@shared/story-copilot';
import type {
  CopilotProposalDto,
  CopilotProposalKind,
  CopilotScenePatchPayload,
  CopilotThreadDto,
  CopilotThreadScope,
} from '@shared/story-copilot';
import { STORY_ENTITY_KIND_LABELS, type StoryEntityKindId } from '@shared/story-codex';
import type { CopilotStreamEvent } from '@shared/ipc';

/**
 * Чистая (без React/сети) модель панели соавтора: редьюсер стрим-событий хода, селектор списка
 * тредов для select'а, построение карточки предложения по типу и префилл для чек-листа готовности.
 * Юнит-тестируется без рендера панели.
 */

export type CopilotTurnProgress = {
  readonly step: 'recall' | 'dispatcher' | 'operation';
  readonly label: string;
};

export type CopilotTurnState =
  | { readonly phase: 'idle' }
  | { readonly phase: 'running'; readonly runId: string; readonly progress: readonly CopilotTurnProgress[] }
  | { readonly phase: 'failed'; readonly message: string };

export const copilotTurnIdleState: CopilotTurnState = { phase: 'idle' };

export type ReduceCopilotStreamEventResult = {
  readonly state: CopilotTurnState;
  readonly messages?: readonly ChatMessage[];
  readonly refreshProposals?: boolean;
};

/**
 * Редьюсер одного стрим-события хода соавтора применительно к текущему состоянию хода и текущей
 * ленте сообщений треда. Сообщения ЧУЖОГО runId (не совпадающего с state.runId запущенного хода)
 * игнорируются целиком — они принадлежат другому ходу (например, уже отменённому/устаревшему).
 */
export function reduceCopilotStreamEvent(
  state: CopilotTurnState,
  messages: readonly ChatMessage[],
  event: CopilotStreamEvent,
): ReduceCopilotStreamEventResult {
  if (event.type === 'started') {
    return {
      state: { phase: 'running', runId: event.runId, progress: [] },
      messages: mergeMessage(mergeMessage(messages, event.userMessage), event.assistantMessage),
    };
  }

  if (state.phase !== 'running' || state.runId !== event.runId) {
    return { state };
  }

  if (event.type === 'progress') {
    return {
      state: {
        phase: 'running',
        runId: state.runId,
        progress: [...state.progress, { step: event.step, label: event.label }],
      },
    };
  }

  if (event.type === 'completed') {
    return {
      state: copilotTurnIdleState,
      messages: mergeMessage(messages, event.assistantMessage),
      refreshProposals: event.proposalIds.length > 0,
    };
  }

  return {
    state: { phase: 'failed', message: event.error.message },
  };
}

export type CopilotThreadOption = {
  readonly id: string;
  readonly label: string;
  readonly status: CopilotThreadDto['status'];
  readonly closedSummary: string | null;
};

/**
 * Человекочитаемая строка контекста треда для шапки панели («Контекст: Параметры истории»,
 * «Контекст: карточка «Элидас»») — контекст ЗАМОРОЖЕН на сервере при создании треда (см.
 * `@shared/story-copilot.ts`), здесь только читаем `scope` из DTO и подставляем лейбл. `null`
 * (легаси-тред без scope) не рендерит строку вовсе — не показываем ложное «Контекст: Проект».
 * Для `entity` при известном имени (из `entityLabelById`, наполняемого панелью по всем сущностям
 * проекта) показываем его вместо голого лейбла экрана. Сцены в `entityLabelById` не живут (там только
 * сущности кодекса), поэтому `scene` и прочие surface показывают лейбл экрана — имя сцены в заголовке
 * можно добить отдельным follow-up (догрузка заголовков сессий), это чистая косметика.
 */
export function describeCopilotThreadScope(
  scope: CopilotThreadScope | null,
  entityLabelById: ReadonlyMap<string, string>,
): string | null {
  if (scope === null) {
    return null;
  }

  const surfaceLabel = COPILOT_SURFACE_LABELS[scope.surface];

  if (scope.surface === 'entity' && scope.entityId !== undefined) {
    const entityLabel = entityLabelById.get(scope.entityId);
    return entityLabel !== undefined ? `Карточка «${entityLabel}»` : surfaceLabel;
  }

  return surfaceLabel;
}

/**
 * Активные треды сверху (свежие первыми — порядок листинга сервера уже такой), затем архивные с
 * пометкой «закрыт» в подписи, чтобы выбор в select'е сразу читался как две группы без <optgroup>.
 */
export function buildCopilotThreadOptions(
  threads: readonly CopilotThreadDto[],
): readonly CopilotThreadOption[] {
  const active = threads.filter((thread) => thread.status === 'active');
  const archived = threads.filter((thread) => thread.status === 'archived');

  return [...active, ...archived].map((thread) => ({
    id: thread.id,
    label: thread.status === 'archived' ? `${thread.title} · закрыт` : thread.title,
    status: thread.status,
    closedSummary: thread.closedSummary,
  }));
}

export type CopilotProposalCardModel = {
  readonly id: string;
  readonly kindLabel: string;
  readonly title: string;
  readonly lines: readonly string[];
  readonly status: CopilotProposalDto['status'];
  readonly error: string | null;
};

const proposalKindLabels: Record<CopilotProposalKind, string> = {
  'entity.create': 'Создание сущности',
  'entity.patch': 'Правка сущности',
  'relation.create': 'Создание связи',
  'scene.propose': 'Черновик сцены',
  'draft.patch': 'Правка черновика',
  'belief.author': 'Убеждение персонажа',
  'parameters.patch': 'Параметры истории',
  'scene.patch': 'Правка сцены',
  'profile-field.create': 'Новое поле профиля',
  'attribute-template.create': 'Новый шаблон атрибута',
};

const ENTITY_PATCH_ATTRIBUTE_LIMIT = 6;

/**
 * Разбирает `proposal.payload` по `proposal.kind` через доменные zod-схемы (не доверяем форме
 * `jsonValueSchema` с транспорта) и строит компактную карточку. При провале разбора — заголовок
 * по kind, но без строк изменений и явная пометка «payload не распознан», чтобы автор видел
 * сломанное предложение, а не молча пустую карточку.
 */
export function describeCopilotProposal(
  proposal: CopilotProposalDto,
  entityLabelById: ReadonlyMap<string, string>,
): CopilotProposalCardModel {
  const kindLabel = proposalKindLabels[proposal.kind];
  const base = {
    id: proposal.id,
    kindLabel,
    status: proposal.status,
    error: proposal.error,
  };

  if (proposal.kind === 'entity.patch') {
    const parsed = copilotEntityPatchPayloadSchema.safeParse(proposal.payload);

    if (!parsed.success) {
      return { ...base, title: kindLabel, lines: [] };
    }

    const { data } = parsed;
    const title = entityLabelById.get(data.entityId) ?? data.entityId;
    const lines: string[] = [];

    if (data.attributes) {
      const entries = Object.entries(data.attributes).slice(0, ENTITY_PATCH_ATTRIBUTE_LIMIT);
      for (const [key, value] of entries) {
        lines.push(`${key}: ${value}`);
      }
    }

    if (data.summary !== undefined) {
      lines.push(`Описание: ${data.summary}`);
    }

    return { ...base, title, lines };
  }

  if (proposal.kind === 'entity.create') {
    const parsed = copilotEntityCreatePayloadSchema.safeParse(proposal.payload);

    if (!parsed.success) {
      return { ...base, title: kindLabel, lines: [] };
    }

    const { data } = parsed;
    const title = data.label ?? data.name;
    const attributeLines = Object.entries(data.attributes)
      .slice(0, ENTITY_PATCH_ATTRIBUTE_LIMIT)
      .map(([key, value]) => `${key}: ${value}`);
    const relationLines = (data.relations ?? []).map(
      (relation) =>
        `${relation.relationType} → ${entityLabelById.get(relation.targetEntityId) ?? relation.targetEntityId}`,
    );
    // Политика «всё извлечённое приватно» (extracted-attributes.ts): честно предупреждаем автора
    // прямо в карточке, что применённые атрибуты не будут видны другим персонажам.
    const visibilityValues = Object.values(data.attributeVisibility ?? {});
    const visibilityLines =
      visibilityValues.length > 0 && visibilityValues.every((value) => value === 'private')
        ? ['Атрибуты будут приватными: их видит только сама сущность.']
        : [];

    // Вид сущности — в шапку карточки: без него автор не видел, ЧТО именно извлекается (персонаж?
    // группа? факт канона?), а на «Враг» с type: Магическая раса это критично.
    const entityKindLabel = STORY_ENTITY_KIND_LABELS[data.kindId as StoryEntityKindId] ?? data.kindId;

    return {
      ...base,
      kindLabel: `${kindLabel} · ${entityKindLabel}`,
      title,
      lines: [...attributeLines, ...visibilityLines, ...relationLines],
    };
  }

  if (proposal.kind === 'relation.create') {
    const parsed = copilotRelationCreatePayloadSchema.safeParse(proposal.payload);

    if (!parsed.success) {
      return { ...base, title: kindLabel, lines: [] };
    }

    const { data } = parsed;
    const sourceLabel = entityLabelById.get(data.sourceEntityId) ?? data.sourceEntityId;
    const targetLabel = entityLabelById.get(data.targetEntityId) ?? data.targetEntityId;

    return {
      ...base,
      title: kindLabel,
      lines: [`${sourceLabel} → ${data.relationType} → ${targetLabel}`],
    };
  }

  if (proposal.kind === 'scene.propose') {
    const parsed = copilotSceneProposePayloadSchema.safeParse(proposal.payload);

    if (!parsed.success) {
      return { ...base, title: kindLabel, lines: [] };
    }

    const { data } = parsed;
    const participantLines = data.participantEntityIds.map(
      (entityId) => entityLabelById.get(entityId) ?? entityId,
    );
    const lines = [
      ...(data.location ? [`Место: ${data.location}`] : []),
      `Участники: ${participantLines.join(', ')}`,
    ];

    return { ...base, title: data.title, lines };
  }

  if (proposal.kind === 'draft.patch') {
    const parsed = copilotDraftPatchPayloadSchema.safeParse(proposal.payload);

    if (!parsed.success) {
      return { ...base, title: kindLabel, lines: [] };
    }

    const { data } = parsed;

    return { ...base, title: kindLabel, lines: [data.summary] };
  }

  if (proposal.kind === 'belief.author') {
    const parsed = copilotBeliefAuthorPayloadSchema.safeParse(proposal.payload);

    if (!parsed.success) {
      return { ...base, title: kindLabel, lines: [] };
    }

    const { data } = parsed;
    const holderLabel = entityLabelById.get(data.holderEntityId) ?? data.holderEntityId;
    const targetLabel = entityLabelById.get(data.targetEntityId) ?? data.targetEntityId;
    const lines = [
      `${holderLabel} → ${targetLabel}`,
      data.belief,
      ...(data.aboutAttribute === undefined ? [] : [`Атрибут: ${data.aboutAttribute}`]),
    ];

    return { ...base, title: `Убеждение: ${holderLabel}`, lines };
  }

  if (proposal.kind === 'parameters.patch') {
    const parsed = copilotParametersPatchPayloadSchema.safeParse(proposal.payload);

    if (!parsed.success) {
      return { ...base, title: kindLabel, lines: [] };
    }

    const { data } = parsed;
    const lines = Object.entries(data.patch).map(([key, value]) =>
      Array.isArray(value) ? `${key}: ${value.join(', ')}` : `${key}: ${value}`,
    );

    return { ...base, title: 'Параметры', lines };
  }

  if (proposal.kind === 'scene.patch') {
    const parsed = copilotScenePatchPayloadSchema.safeParse(proposal.payload);

    if (!parsed.success) {
      return { ...base, title: kindLabel, lines: [] };
    }

    const { data } = parsed;
    const lines = buildScenePatchLines(data, entityLabelById);
    // Название сцены недоступно карточке (сцены — сессии, а не сущности кодекса → их нет в
    // entityLabelById). Не показываем сырой sceneSessionId-UUID: имя сцены автор и так видит в
    // реплике соавтора над карточкой. Заголовок — НОВОЕ имя, если патч переименовывает сцену,
    // иначе нейтральный лейбл вида (как draft.patch/parameters.patch, а не голый id).
    const title = data.title ?? kindLabel;

    return {
      ...base,
      title,
      lines: lines.length > 0 ? lines : ['Изменённые поля не распознаны.'],
    };
  }

  if (proposal.kind === 'profile-field.create') {
    const parsed = copilotProfileFieldCreatePayloadSchema.safeParse(proposal.payload);

    if (!parsed.success) {
      return { ...base, title: kindLabel, lines: [] };
    }

    const { data } = parsed;

    return { ...base, title: data.label, lines: [`Ключ: ${data.key}`, `Вид сущности: ${data.kindId}`] };
  }

  const parsed = copilotAttributeTemplatePayloadSchema.safeParse(proposal.payload);

  if (!parsed.success) {
    return { ...base, title: kindLabel, lines: [] };
  }

  const { data } = parsed;

  return {
    ...base,
    title: data.template.label,
    lines: [`Ключ: ${data.template.key}`, `Вид сущности: ${data.template.kindId}`],
  };
}

/**
 * Строки карточки правки сцены (scene.patch): показываем СОДЕРЖИМОЕ каждого меняемого поля, а не
 * только их имена — автор должен видеть, что именно предлагает соавтор (полный текст опенинга,
 * участников по именам, направление, актёров), прежде чем принять. Пустые/отсутствующие поля
 * пропускаем — в патче только реально меняющееся.
 */
function buildScenePatchLines(
  data: CopilotScenePatchPayload,
  entityLabelById: ReadonlyMap<string, string>,
): string[] {
  const lines: string[] = [];

  if (data.title !== undefined) {
    lines.push(`Название: ${data.title}`);
  }

  if (data.location !== undefined && data.location.length > 0) {
    lines.push(`Место: ${data.location}`);
  }

  if (data.participantEntityIds !== undefined && data.participantEntityIds.length > 0) {
    const labels = data.participantEntityIds.map((id) => entityLabelById.get(id) ?? id);
    lines.push(`Участники: ${labels.join(', ')}`);
  }

  if (data.openingSituation !== undefined && data.openingSituation.length > 0) {
    lines.push(`Опенинг: ${data.openingSituation}`);
  }

  if (data.possibleDevelopments !== undefined && data.possibleDevelopments.length > 0) {
    lines.push(`Возможные развития: ${data.possibleDevelopments.join('; ')}`);
  }

  if (data.direction !== undefined) {
    const parts: string[] = [];

    if (data.direction.tempo !== undefined) {
      parts.push(`темп ${data.direction.tempo}`);
    }

    if (data.direction.toneTags !== undefined && data.direction.toneTags.length > 0) {
      parts.push(`тон ${data.direction.toneTags.join(', ')}`);
    }

    if (data.direction.maxReactors !== undefined) {
      parts.push(`реакторов ≤ ${data.direction.maxReactors}`);
    }

    if (data.direction.notes !== undefined && data.direction.notes.length > 0) {
      parts.push(`заметка: ${data.direction.notes}`);
    }

    if (parts.length > 0) {
      lines.push(`Направление: ${parts.join(', ')}`);
    }
  }

  if (data.actors !== undefined) {
    for (const actor of data.actors) {
      const label = entityLabelById.get(actor.entityId) ?? actor.entityId;
      const parts: string[] = [];

      if (actor.roleLabel !== undefined && actor.roleLabel.length > 0) {
        parts.push(`роль «${actor.roleLabel}»`);
      }

      if (actor.goals !== undefined && actor.goals.length > 0) {
        parts.push(`цели: ${actor.goals.join('; ')}`);
      }

      if (actor.conditions !== undefined && actor.conditions.length > 0) {
        parts.push(`состояние: ${actor.conditions.join('; ')}`);
      }

      if (actor.position !== undefined && actor.position.length > 0) {
        parts.push(`поза: ${actor.position}`);
      }

      if (actor.instructions !== undefined && actor.instructions.length > 0) {
        parts.push(`заметка: ${actor.instructions}`);
      }

      lines.push(`Актёр ${label}${parts.length > 0 ? `: ${parts.join(', ')}` : ''}`);
    }
  }

  return lines;
}

/**
 * Короткий префилл композера для кнопки «Соавтору» в чек-листе готовности (Ф2) — не отправляется
 * автоматически, автор видит и правит перед отправкой.
 */
export function buildChecklistCopilotPrompt(item: {
  readonly title: string;
  readonly description: string;
}): string {
  const description = item.description.trim();

  return description.length > 0
    ? `Помоги с пунктом чек-листа: ${item.title}. ${description}`
    : `Помоги с пунктом чек-листа: ${item.title}.`;
}

export { sortMessagesForDisplay };
export type { ChatMessage };
