import type { IpcRequest, IpcResponse } from '@shared/ipc';
import type { StoryEntityVisibility } from '@shared/story-codex';

export type StoryCodexCharacterEntity = IpcResponse<'storyCodex:listEntities'>[number];
export type StoryCodexEvent = IpcResponse<'storyCodex:listEvents'>[number];
export type StoryCodexRelation = IpcResponse<'storyCodex:listRelations'>[number];
export type StoryCodexCharacterAgent = IpcResponse<'storyCharacterAgents:list'>[number];
export type StoryCodexActiveTab = 'characters' | 'events' | 'relations';

export type StoryCodexEventLinkDraft = {
  readonly entityId: string;
  readonly role: string;
};

export type StoryCodexEntityDraft = {
  readonly id: string | null;
  readonly label: string;
  readonly summary: string;
  readonly visibility: StoryEntityVisibility;
};

export type StoryCodexEventDraft = {
  readonly entityLinks: readonly StoryCodexEventLinkDraft[];
  readonly id: string | null;
  readonly sceneKey: string;
  readonly status: StoryCodexEvent['status'];
  readonly storyTime: string;
  readonly summary: string;
};

export type StoryCodexRelationDraft = {
  readonly id: string | null;
  readonly relationType: string;
  readonly sourceEntityId: string;
  readonly strength: string;
  readonly targetEntityId: string;
  readonly visibility: StoryEntityVisibility;
};

export type StoryCodexEntitySaveInput =
  | {
      readonly action: 'create';
      readonly input: IpcRequest<'storyCodex:createEntity'>;
    }
  | {
      readonly action: 'update';
      readonly input: IpcRequest<'storyCodex:updateEntity'>;
    };

export type StoryCodexEventSaveInput =
  | {
      readonly action: 'create';
      readonly input: IpcRequest<'storyCodex:createEvent'>;
    }
  | {
      readonly action: 'update';
      readonly input: IpcRequest<'storyCodex:updateEvent'>;
    };

export type StoryCodexRelationSaveInput =
  | {
      readonly action: 'create';
      readonly input: IpcRequest<'storyCodex:createRelation'>;
    }
  | {
      readonly action: 'update';
      readonly input: IpcRequest<'storyCodex:updateRelation'>;
    };

export const emptyStoryCodexEntityDraft: StoryCodexEntityDraft = {
  id: null,
  label: '',
  summary: '',
  visibility: 'assistant-visible',
};

export const emptyStoryCodexEventDraft: StoryCodexEventDraft = {
  entityLinks: [],
  id: null,
  sceneKey: '',
  status: 'canon',
  storyTime: '',
  summary: '',
};

export function createStoryCodexEntityDraft(
  entity: StoryCodexCharacterEntity,
): StoryCodexEntityDraft {
  return {
    id: entity.id,
    label: entity.label,
    summary: entity.summary,
    visibility: entity.visibility,
  };
}

export function createStoryCodexEventDraft(event: StoryCodexEvent): StoryCodexEventDraft {
  return {
    entityLinks: event.entityLinks.map((link) => ({
      entityId: link.entityId,
      role: link.role,
    })),
    id: event.id,
    sceneKey: event.sceneKey ?? '',
    status: event.status,
    storyTime: event.storyTime ?? '',
    summary: event.summary,
  };
}

export function createStoryCodexRelationDraft(
  characters: readonly StoryCodexCharacterEntity[],
): StoryCodexRelationDraft {
  return {
    id: null,
    relationType: '',
    sourceEntityId: characters[0]?.id ?? '',
    strength: '0',
    targetEntityId: characters[1]?.id ?? characters[0]?.id ?? '',
    visibility: 'assistant-visible',
  };
}

export function createStoryCodexRelationEditDraft(
  relation: StoryCodexRelation,
): StoryCodexRelationDraft {
  return {
    id: relation.id,
    relationType: relation.relationType,
    sourceEntityId: relation.sourceEntityId,
    strength: String(relation.strength),
    targetEntityId: relation.targetEntityId,
    visibility: relation.visibility,
  };
}

export function buildStoryCodexEntitySaveInput(
  projectId: string,
  draft: StoryCodexEntityDraft,
): StoryCodexEntitySaveInput | null {
  const label = draft.label.trim();

  if (label.length === 0) {
    return null;
  }

  if (draft.id === null) {
    return {
      action: 'create',
      input: {
        projectId,
        kindId: 'character',
        label,
        summary: draft.summary.trim(),
        visibility: draft.visibility,
        attributes: { name: label },
      },
    };
  }

  return {
    action: 'update',
    input: {
      projectId,
      id: draft.id,
      label,
      summary: draft.summary.trim(),
      visibility: draft.visibility,
    },
  };
}

export function buildStoryCodexEventSaveInput(
  projectId: string,
  sessionId: string | null,
  draft: StoryCodexEventDraft,
): StoryCodexEventSaveInput | null {
  const summary = draft.summary.trim();
  const sceneKey = draft.sceneKey.trim();
  const storyTime = draft.storyTime.trim();
  const entityLinks = normalizeStoryCodexEventLinks(draft.entityLinks);

  if (summary.length === 0) {
    return null;
  }

  if (draft.id === null) {
    return {
      action: 'create',
      input: {
        projectId,
        ...(sessionId === null ? {} : { sessionId }),
        summary,
        status: draft.status,
        entityLinks,
        ...(sceneKey.length === 0 ? {} : { sceneKey }),
        ...(storyTime.length === 0 ? {} : { storyTime }),
      },
    };
  }

  return {
    action: 'update',
    input: {
      projectId,
      id: draft.id,
      summary,
      status: draft.status,
      sceneKey: sceneKey.length === 0 ? null : sceneKey,
      storyTime: storyTime.length === 0 ? null : storyTime,
      entityLinks,
    },
  };
}

export function buildStoryCodexRelationSaveInput(
  projectId: string,
  draft: StoryCodexRelationDraft,
): StoryCodexRelationSaveInput | null {
  const relationType = draft.relationType.trim();
  const strength = toStoryCodexStrength(draft.strength);

  if (
    relationType.length === 0 ||
    draft.sourceEntityId.length === 0 ||
    draft.targetEntityId.length === 0
  ) {
    return null;
  }

  if (draft.id === null) {
    return {
      action: 'create',
      input: {
        projectId,
        sourceEntityId: draft.sourceEntityId,
        targetEntityId: draft.targetEntityId,
        relationType,
        strength,
        visibility: draft.visibility,
      },
    };
  }

  return {
    action: 'update',
    input: {
      projectId,
      id: draft.id,
      relationType,
      strength,
      visibility: draft.visibility,
    },
  };
}

export function buildStoryCodexEnableAgentInput(
  projectId: string,
  entity: StoryCodexCharacterEntity,
): IpcRequest<'storyCharacterAgents:update'> {
  return {
    projectId,
    entityId: entity.id,
    config: {
      boundaries: [],
      displayName: entity.label,
      enabled: true,
      goals: [],
      privateNotes: '',
      publicPersona: entity.summary,
    },
  };
}

export function describeStoryCodexVisibility(visibility: StoryEntityVisibility): string {
  if (visibility === 'private') {
    return 'Приватно';
  }

  if (visibility === 'user-visible') {
    return 'Видно игроку';
  }

  return 'Видно ассистенту';
}

export function firstPresentStoryCodexError(messages: readonly (string | null)[]): string | null {
  return messages.find((message): message is string => message !== null) ?? null;
}

export function normalizeStoryCodexEventLinks(
  links: readonly StoryCodexEventLinkDraft[],
): IpcRequest<'storyCodex:createEvent'>['entityLinks'] {
  return links.map((link) => ({
    entityId: link.entityId,
    role: link.role.trim() || 'participant',
  }));
}

function toStoryCodexStrength(value: string): number {
  const parsed = Number.parseInt(value, 10);

  if (!Number.isFinite(parsed)) {
    return 0;
  }

  return Math.max(-100, Math.min(100, parsed));
}
