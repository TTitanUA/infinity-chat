import type {
  StoryCompletionCanonFact,
  StoryCompletionCanonFactResult,
  StoryCompletionStorylineResult,
  StoryCompletionStorylineUpdate,
} from '@shared/story-completion';

/**
 * Pure model for the scene-completion review canon-fact (`rule`) and storyline (`quest`) sections:
 * editable field definitions, draft creators, deterministic relation/action labels, and the
 * resolution predicates that mirror `story-scene-completion-codex-apply.ts`. The review screen and
 * `StoryCompletionCodexReviewSection.tsx` stay thin orchestration shells around this module.
 */

type StoryCompletionCodexAction = StoryCompletionCanonFact['action'];
type StoryCompletionDecision = StoryCompletionCanonFact['decision'];

export const canonFactStatusOptions = ['принято', 'секрет', 'гипотеза', 'отклонено'] as const;
export const codexActionOptions = ['create', 'update', 'skip'] as const;

export type CompletionReviewCanonFactDraft = {
  readonly id: string;
  readonly action: StoryCompletionCodexAction;
  readonly decision: StoryCompletionDecision;
  readonly result: StoryCompletionCanonFactResult;
};

export type CompletionReviewStorylineDraft = {
  readonly id: string;
  readonly action: StoryCompletionCodexAction;
  readonly decision: StoryCompletionDecision;
  readonly result: StoryCompletionStorylineResult;
};

export type CodexFieldDefinition<K extends string = string> = {
  readonly key: K;
  readonly label: string;
  readonly rows?: number;
  readonly options?: readonly string[];
};

export type CodexCandidateExistingView = {
  readonly name: string;
  readonly refSlug: string | null;
  readonly detailLabel: string;
  readonly detail: string;
};

export type CodexCandidateRenderItem = {
  readonly id: string;
  readonly action: StoryCompletionCodexAction;
  readonly decision: StoryCompletionDecision;
  readonly values: Record<string, string>;
  readonly relationLabel: string;
  readonly actionLabel: string;
  readonly existing: CodexCandidateExistingView | null;
  readonly locked: boolean;
  readonly canRegenerate: boolean;
  readonly controlLabel: string;
};

type CodexResolutionInput = {
  readonly decision: StoryCompletionDecision;
  readonly action: StoryCompletionCodexAction;
  readonly appliedEntityId?: string | undefined;
};

export const canonFactFieldDefinitions = [
  { key: 'name', label: 'Название' },
  { key: 'label', label: 'Ярлык' },
  { key: 'fact', label: 'Факт', rows: 3 },
  { key: 'status', label: 'Статус', options: canonFactStatusOptions },
  { key: 'summary', label: 'Краткое описание', rows: 2 },
  { key: 'scope', label: 'Область', rows: 2 },
  { key: 'source', label: 'Источник', rows: 2 },
  { key: 'implications', label: 'Последствия', rows: 3 },
  { key: 'contradictions', label: 'Конфликты', rows: 2 },
] as const satisfies readonly CodexFieldDefinition<keyof StoryCompletionCanonFactResult>[];

export const storylineFieldDefinitions = [
  { key: 'name', label: 'Название' },
  { key: 'label', label: 'Ярлык' },
  { key: 'state', label: 'Состояние' },
  { key: 'summary', label: 'Краткое описание', rows: 2 },
  { key: 'dramatic_question', label: 'Драматический вопрос', rows: 2 },
  { key: 'engine', label: 'Движущая сила', rows: 2 },
  { key: 'stakes', label: 'Ставки', rows: 2 },
  { key: 'entry_point', label: 'Точка входа', rows: 2 },
  { key: 'beats', label: 'Биты', rows: 3 },
  { key: 'resolution_options', label: 'Варианты развязки', rows: 3 },
  { key: 'related_entities', label: 'Связанные сущности', rows: 2 },
] as const satisfies readonly CodexFieldDefinition<keyof StoryCompletionStorylineResult>[];

export function createCanonFactDrafts(
  items: readonly StoryCompletionCanonFact[],
): CompletionReviewCanonFactDraft[] {
  return items.map((item) => ({
    id: item.id,
    action: item.action,
    decision: item.decision,
    result: item.result,
  }));
}

export function createStorylineDrafts(
  items: readonly StoryCompletionStorylineUpdate[],
): CompletionReviewStorylineDraft[] {
  return items.map((item) => ({
    id: item.id,
    action: item.action,
    decision: item.decision,
    result: item.result,
  }));
}

export function buildCanonFactRenderItems(
  draft: readonly CompletionReviewCanonFactDraft[],
  source: readonly StoryCompletionCanonFact[],
): readonly CodexCandidateRenderItem[] {
  return draft.map((item, index) => {
    const candidate = source.find((entry) => entry.id === item.id);
    const values: Record<string, string> = {};

    for (const field of canonFactFieldDefinitions) {
      values[field.key] = item.result[field.key];
    }

    const existingEntity = candidate?.existingEntity ?? null;

    return {
      id: item.id,
      action: item.action,
      decision: item.decision,
      values,
      relationLabel: formatCanonFactRelation(candidate?.relation ?? 'new'),
      actionLabel: formatCodexAction(item.action),
      existing:
        existingEntity === null
          ? null
          : {
              name: existingEntity.name.trim() || existingEntity.label,
              refSlug: existingEntity.refSlug,
              detailLabel: 'Текущий факт',
              detail: existingEntity.fact,
            },
      locked: candidate?.appliedEntityId !== undefined,
      canRegenerate: canRegenerateCandidate(candidate),
      controlLabel: codexControlLabel(item.result.name, item.result.label, index),
    };
  });
}

export function buildStorylineRenderItems(
  draft: readonly CompletionReviewStorylineDraft[],
  source: readonly StoryCompletionStorylineUpdate[],
): readonly CodexCandidateRenderItem[] {
  return draft.map((item, index) => {
    const candidate = source.find((entry) => entry.id === item.id);
    const values: Record<string, string> = {};

    for (const field of storylineFieldDefinitions) {
      values[field.key] = item.result[field.key];
    }

    const existingEntity = candidate?.existingEntity ?? null;

    return {
      id: item.id,
      action: item.action,
      decision: item.decision,
      values,
      relationLabel: formatStorylineRelation(candidate?.relation ?? 'new'),
      actionLabel: formatCodexAction(item.action),
      existing:
        existingEntity === null
          ? null
          : {
              name: existingEntity.name.trim() || existingEntity.label,
              refSlug: existingEntity.refSlug,
              detailLabel: 'Текущее состояние',
              detail: existingEntity.state,
            },
      locked: candidate?.appliedEntityId !== undefined,
      canRegenerate: canRegenerateCandidate(candidate),
      controlLabel: codexControlLabel(item.result.name, item.result.label, index),
    };
  });
}

export function formatCanonFactRelation(relation: StoryCompletionCanonFact['relation']): string {
  switch (relation) {
    case 'new':
      return 'новый факт';
    case 'refinement':
      return 'уточнение';
    case 'duplicate':
      return 'дубликат';
    case 'conflict':
      return 'конфликт';
  }
}

export function formatStorylineRelation(
  relation: StoryCompletionStorylineUpdate['relation'],
): string {
  switch (relation) {
    case 'new':
      return 'новая линия';
    case 'refinement':
      return 'уточнение';
    case 'evolution':
      return 'развитие';
    case 'duplicate':
      return 'дубликат';
    case 'conflict':
      return 'конфликт';
  }
}

export function formatCodexAction(action: StoryCompletionCodexAction): string {
  switch (action) {
    case 'create':
      return 'создать';
    case 'update':
      return 'обновить';
    case 'skip':
      return 'пропустить';
  }
}

export function isCodexCandidateResolved(item: CodexResolutionInput): boolean {
  return (
    item.decision === 'rejected' || item.action === 'skip' || item.appliedEntityId !== undefined
  );
}

export function isCodexCandidateApplicable(item: CodexResolutionInput): boolean {
  return (
    item.decision === 'approved' && item.action !== 'skip' && item.appliedEntityId === undefined
  );
}

export function isCodexSectionComplete(
  items: readonly CodexResolutionInput[],
  hasDraftChanges: boolean,
): boolean {
  return !hasDraftChanges && items.every(isCodexCandidateResolved);
}

export function getCodexSectionStatus(input: {
  readonly items: readonly CodexResolutionInput[];
  readonly hasDraftChanges: boolean;
  readonly appliedLabel: string;
}): string {
  if (input.hasDraftChanges) {
    return 'Есть несохранённые правки';
  }

  if (input.items.length === 0) {
    return 'Нет предложений';
  }

  return isCodexSectionComplete(input.items, false) ? input.appliedLabel : 'Ожидает применения';
}

function canRegenerateCandidate(candidate: CodexResolutionInput | undefined): boolean {
  return (
    candidate !== undefined &&
    candidate.appliedEntityId === undefined &&
    candidate.decision !== 'rejected'
  );
}

function codexControlLabel(name: string, label: string, index: number): string {
  return name.trim() || label.trim() || `вариант ${index + 1}`;
}
