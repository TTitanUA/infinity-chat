import type { Repositories } from '@main/db/repositories';

const visionUnavailableWarning = 'Vision недоступен для выбранной модели.';

export type ProjectVisionCapability =
  | {
      readonly available: true;
      readonly warning?: undefined;
    }
  | {
      readonly available: false;
      readonly warning: typeof visionUnavailableWarning;
    };

export async function getProjectVisionCapability(
  repositories: Repositories,
  projectId: string,
): Promise<ProjectVisionCapability> {
  const project = await repositories.projects.getProject(projectId);

  if (project === null) {
    throw new RangeError('Проект не найден.');
  }

  if (project.provider_id === null || project.chat_model_id === null) {
    return unavailableVision();
  }

  const models = await repositories.providers.listModels(project.provider_id);
  const model = models.find((candidate) => candidate.id === project.chat_model_id);

  if (model?.supports_vision === 1 || model?.model_type === 'vision') {
    return { available: true };
  }

  return unavailableVision();
}

function unavailableVision(): ProjectVisionCapability {
  return {
    available: false,
    warning: visionUnavailableWarning,
  };
}
