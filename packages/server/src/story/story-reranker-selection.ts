import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { ProjectRow, ProviderModelRow } from '@main/db/schema';
import { providerModelRerankerSettingsInputSchema } from '@shared/ipc';
import { looksLikeRerankerModel } from '@shared/lib/model-classification';
import type { StoryRerankerSelection } from './story-reranker';

/**
 * Резолв реранкера сцены из конфига проекта (reranker_model_id → endpoint/model).
 *
 * Тот же паттерн, что и в chat (`resolveProjectRerankerSelection`), но возвращает строгий
 * StoryRerankerSelection: если endpoint/model не сконфигурированы — undefined, и дальше сработает
 * fail-loud precheck (`assertStoryRerankerSelection`) на входе хода.
 */
export async function resolveStoryRerankerSelection(
  repositories: Pick<Repositories, 'providers'>,
  project: ProjectRow,
): Promise<StoryRerankerSelection | undefined> {
  const rerankerModelId = project.reranker_model_id ?? null;

  if (rerankerModelId === null || project.provider_id === null) {
    return undefined;
  }

  const model = await repositories.providers.getModel(rerankerModelId);

  if (
    model === null ||
    model.provider_id !== project.provider_id ||
    !storyModelSupportsReranker(model)
  ) {
    return undefined;
  }

  const settings = parseStoryRerankerSettings(model.settings_json);

  if (settings === null) {
    return undefined;
  }

  return {
    modelId: model.id,
    endpoint: settings.endpoint,
    model: settings.model,
    ...(settings.apiKey.length > 0 ? { apiKey: settings.apiKey } : {}),
  };
}

function storyModelSupportsReranker(model: ProviderModelRow): boolean {
  return (
    model.model_type === 'reranker' ||
    (model.model_type === 'embedding' &&
      looksLikeRerankerModel(model.provider_model_id, model.display_name, model.name))
  );
}

function parseStoryRerankerSettings(
  value: ProviderModelRow['settings_json'],
): { readonly endpoint: string; readonly apiKey: string; readonly model: string } | null {
  const decoded = decodeJson<unknown>(value);

  if (
    decoded === null ||
    typeof decoded !== 'object' ||
    Array.isArray(decoded) ||
    !('reranker' in decoded)
  ) {
    return null;
  }

  const parsed = providerModelRerankerSettingsInputSchema.safeParse(
    (decoded as { readonly reranker?: unknown }).reranker,
  );

  return parsed.success ? parsed.data : null;
}
