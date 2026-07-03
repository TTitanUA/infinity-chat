import type { IpcResponse } from '@shared/ipc';

export type ProviderListItem = IpcResponse<'providers:list'>[number];
export type ProviderModelListItem = IpcResponse<'providers:listModels'>[number];
export type ProjectTitleValidationError = 'required';

export type DefaultModels = {
  readonly chatModelId: string | null;
};

export function parseTagsInput(value: string): string[] {
  const seenTags = new Set<string>();
  const tags: string[] = [];

  for (const tag of value.split(',')) {
    const normalizedTag = tag.trim();

    if (normalizedTag.length === 0 || seenTags.has(normalizedTag)) {
      continue;
    }

    seenTags.add(normalizedTag);
    tags.push(normalizedTag);
  }

  return tags;
}

export function validateProjectTitle(value: string): ProjectTitleValidationError | null {
  return value.trim().length === 0 ? 'required' : null;
}

export function getEnabledProviders(providers: readonly ProviderListItem[]): ProviderListItem[] {
  return providers.filter((provider) => provider.enabled);
}

export function findDefaultModels(models: readonly ProviderModelListItem[]): DefaultModels {
  return {
    chatModelId: models.find((model) => model.modelType === 'chat')?.id ?? null,
  };
}

const SIMPLE_START_TITLE_MAX_LENGTH = 50;
const SIMPLE_START_FALLBACK_TITLE = 'Новая история';

// Ф8: заголовок симпл-старта, когда автор не указал его сам — первые ~50 символов идеи ДО границы
// слова (не разрывая слово посередине), с многоточием, если пришлось обрезать. Пустая идея даёт
// нейтральный fallback-заголовок вместо пустой строки.
export function buildSimpleStartTitle(idea: string): string {
  const trimmedIdea = idea.trim();

  if (trimmedIdea.length === 0) {
    return SIMPLE_START_FALLBACK_TITLE;
  }

  if (trimmedIdea.length <= SIMPLE_START_TITLE_MAX_LENGTH) {
    return trimmedIdea;
  }

  const cutAtLimit = trimmedIdea.slice(0, SIMPLE_START_TITLE_MAX_LENGTH);
  const lastSpaceIndex = cutAtLimit.lastIndexOf(' ');
  // Ни одного пробела в пределах лимита (одно длинное "слово") — обрезаем по самому лимиту, а не
  // возвращаем более длинный кусок целиком: жёсткий потолок длины важнее сохранения целого слова.
  const cutText = lastSpaceIndex > 0 ? cutAtLimit.slice(0, lastSpaceIndex) : cutAtLimit;

  return `${cutText.trimEnd()}…`;
}

// Ф8: промпт автоотправки в тред «Черновик из идеи» — идея подставляется как есть (без обрезки:
// лимит текста уже задан на уровне поля идеи в мастере, здесь дополнительно резать нечего).
export function buildSimpleStartPrompt(idea: string): string {
  return `Разверни идею в черновик истории на 4–6 абзацев: ${idea.trim()}`;
}
