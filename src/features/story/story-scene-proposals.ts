import {
  parseStorySceneTextList,
  type StoryScenePreparationDraft,
} from '@features/projects/story-scene-preparation-model';
import type { IpcResponse } from '@shared/ipc';
import {
  createStoryEntityReferenceIndex,
  formatStoryEntityRef,
  resolveStoryEntityReference,
} from '@shared/story-entity-refs';
import type { SceneProfilePatchToolCall } from './story-scene-assistant-tools';

type CharacterEntity = IpcResponse<'storyCodex:listEntities'>[number];
type LocationEntity = IpcResponse<'storyCodex:listEntities'>[number];
type SceneRoleMode = StoryScenePreparationDraft['playerRoleMode'];

export type StorySceneForm = StoryScenePreparationDraft & {
  readonly title: string;
};

export type SceneProfileProposal = {
  readonly changes: readonly SceneProfileProposalChange[];
  readonly summary: string;
};

export type SceneProfileProposalChange = {
  readonly displayNextValue?: string | null;
  readonly displayPreviousValue?: string | null;
  readonly field: SceneProposalField;
  readonly id: string;
  readonly label: string;
  readonly nextValue: string | null;
  readonly previousValue: string | null;
  readonly validationError?: string;
};

export type SceneProposalField =
  | 'location'
  | 'npcAgentsText'
  | 'openingSituation'
  | 'participantsText'
  | 'playerRoleEntityId'
  | 'playerRoleInstructions'
  | 'playerRoleLabel'
  | 'playerRoleMode'
  | 'possibleDevelopmentsText'
  | 'softLengthNote'
  | 'softLengthValue'
  | 'title';

const unknownStoryEntityReferenceLabel = 'Неизвестная сущность';

export function createSceneProfileProposal(
  toolCall: SceneProfilePatchToolCall,
  form: StorySceneForm,
  characters: readonly CharacterEntity[] = [],
  locations: readonly LocationEntity[] = [],
): SceneProfileProposal | null {
  const changes: SceneProfileProposalChange[] = [];
  const patch = toolCall.patch;
  const characterIndex = createStoryEntityReferenceIndex(characters);
  const locationIndex = createStoryEntityReferenceIndex(locations);
  const currentRoleCharacter =
    form.playerRoleEntityId === null
      ? null
      : (characters.find((character) => character.id === form.playerRoleEntityId) ?? null);
  const playerRoleProposal = createPlayerRoleProposalValue(
    patch.playerRoleRefSlug,
    characterIndex,
    form.playerRoleEntityId,
  );
  const locationProposal = createLocationProposalValue(
    patch.locationRefSlug,
    patch.location,
    locationIndex,
    form.location,
  );
  const participantsProposal = createReferenceTextProposalValue(
    patch.participantRefSlugs ?? patch.participantsText,
    characterIndex,
  );
  const npcAgentsProposal = createReferenceTextProposalValue(
    patch.npcAgentRefSlugs ?? patch.npcAgentsText,
    characterIndex,
  );

  addProposalChange(changes, {
    field: 'title',
    label: 'Название',
    nextValue: patch.title,
    previousValue: form.title,
  });
  addProposalChange(changes, {
    field: 'location',
    label: 'Место',
    displayNextValue: locationProposal?.displayNextValue,
    nextValue: locationProposal?.nextValue,
    previousValue: form.location,
    validationError: locationProposal?.validationError,
  });
  addProposalChange(changes, {
    field: 'participantsText',
    label: 'Участники',
    displayNextValue: participantsProposal?.displayNextValue,
    displayPreviousValue: createReferenceTextDisplayValue(form.participantsText, characterIndex),
    nextValue: participantsProposal?.nextValue,
    previousValue: form.participantsText,
    validationError: participantsProposal?.validationError,
  });
  addProposalChange(changes, {
    field: 'npcAgentsText',
    label: 'AI-агенты NPC',
    displayNextValue: npcAgentsProposal?.displayNextValue,
    displayPreviousValue: createReferenceTextDisplayValue(form.npcAgentsText, characterIndex),
    nextValue: npcAgentsProposal?.nextValue,
    previousValue: form.npcAgentsText,
    validationError: npcAgentsProposal?.validationError,
  });
  addProposalChange(changes, {
    field: 'openingSituation',
    label: 'Стартовая ситуация',
    nextValue: patch.openingSituation,
    previousValue: form.openingSituation,
  });
  addProposalChange(changes, {
    field: 'possibleDevelopmentsText',
    label: 'Возможные развития',
    nextValue: patch.possibleDevelopmentsText,
    previousValue: form.possibleDevelopmentsText,
  });
  addProposalChange(changes, {
    field: 'softLengthValue',
    label: 'Мягкая длина',
    nextValue: patch.softLengthValue,
    previousValue: form.softLengthValue,
  });
  addProposalChange(changes, {
    field: 'softLengthNote',
    label: 'Заметка по длине',
    nextValue: patch.softLengthNote,
    previousValue: form.softLengthNote,
  });
  addProposalChange(changes, {
    field: 'playerRoleMode',
    label: 'Режим роли',
    nextValue: patch.playerRoleMode,
    previousValue: form.playerRoleMode,
  });
  addProposalChange(changes, {
    field: 'playerRoleEntityId',
    label: 'Персонаж игрока',
    displayNextValue: playerRoleProposal?.displayNextValue,
    displayPreviousValue:
      form.playerRoleEntityId === null
        ? null
        : currentRoleCharacter === null
          ? unknownStoryEntityReferenceLabel
          : formatStoryEntityRef(currentRoleCharacter),
    nextValue: playerRoleProposal?.nextValue,
    previousValue: form.playerRoleEntityId,
    validationError: playerRoleProposal?.validationError,
  });
  addProposalChange(changes, {
    field: 'playerRoleLabel',
    label: 'Название роли',
    nextValue: patch.playerRoleLabel,
    previousValue: form.playerRoleLabel,
  });
  addProposalChange(changes, {
    field: 'playerRoleInstructions',
    label: 'Инструкции роли',
    nextValue: patch.playerRoleInstructions,
    previousValue: form.playerRoleInstructions,
  });

  if (changes.length === 0) {
    return null;
  }

  return {
    changes,
    summary: toolCall.summary,
  };
}

export function applySceneProposalChange(
  form: StorySceneForm,
  change: SceneProfileProposalChange,
): StorySceneForm {
  if (change.validationError !== undefined) {
    return form;
  }

  if (change.field === 'playerRoleEntityId') {
    return {
      ...form,
      playerRoleEntityId: change.nextValue === null || change.nextValue === '' ? null : change.nextValue,
    };
  }

  if (change.field === 'playerRoleMode') {
    const nextMode = normalizeRoleMode(change.nextValue);

    return nextMode === null ? form : { ...form, playerRoleMode: nextMode };
  }

  return {
    ...form,
    [change.field]: change.nextValue ?? '',
  };
}

function addProposalChange(
  changes: SceneProfileProposalChange[],
  {
    displayNextValue,
    displayPreviousValue,
    field,
    label,
    nextValue,
    previousValue,
    validationError,
  }: {
    readonly displayNextValue?: string | null | undefined;
    readonly displayPreviousValue?: string | null | undefined;
    readonly field: SceneProposalField;
    readonly label: string;
    readonly nextValue: string | null | undefined;
    readonly previousValue: string | null;
    readonly validationError?: string | undefined;
  },
): void {
  if (nextValue === undefined && validationError === undefined) {
    return;
  }

  const normalizedNext = nextValue === undefined || nextValue === null ? null : nextValue.trim();
  const normalizedPrevious = previousValue === null ? null : previousValue.trim();

  if (normalizedNext === normalizedPrevious && validationError === undefined) {
    return;
  }

  const change = {
    field,
    id: `${field}-${changes.length}`,
    label,
    nextValue: normalizedNext,
    previousValue: normalizedPrevious,
  };

  changes.push({
    ...change,
    ...(displayNextValue === undefined ? {} : { displayNextValue }),
    ...(displayPreviousValue === undefined ? {} : { displayPreviousValue }),
    ...(validationError === undefined ? {} : { validationError }),
  });
}

function createPlayerRoleProposalValue(
  playerRoleRefSlug: string | null | undefined,
  characterIndex: ReturnType<typeof createStoryEntityReferenceIndex<CharacterEntity>>,
  previousValue: string | null,
):
  | {
      readonly displayNextValue?: string | null;
      readonly nextValue: string | null;
      readonly validationError?: string;
    }
  | undefined {
  if (playerRoleRefSlug === undefined) {
    return undefined;
  }

  if (playerRoleRefSlug === null) {
    return { displayNextValue: null, nextValue: null };
  }

  const entity = resolveStoryEntityReference(playerRoleRefSlug, characterIndex);

  if (entity === null) {
    return {
      displayNextValue: unknownStoryEntityReferenceLabel,
      nextValue: previousValue,
      validationError: 'Неизвестная ссылка на сущность истории.',
    };
  }

  return {
    displayNextValue: formatStoryEntityRef(entity),
    nextValue: entity.id,
  };
}

function createLocationProposalValue(
  locationRefSlug: string | undefined,
  location: string | undefined,
  locationIndex: ReturnType<typeof createStoryEntityReferenceIndex<LocationEntity>>,
  previousValue: string,
):
  | {
      readonly displayNextValue?: string | null;
      readonly nextValue: string;
      readonly validationError?: string;
    }
  | undefined {
  const explicitReference = locationRefSlug?.trim();

  if (explicitReference !== undefined && explicitReference.length > 0) {
    const entity = resolveStoryEntityReference(explicitReference, locationIndex);

    if (entity === null) {
      return {
        displayNextValue: unknownStoryEntityReferenceLabel,
        nextValue: previousValue,
        validationError: 'Неизвестная ссылка на сущность истории.',
      };
    }

    return {
      displayNextValue: formatStoryEntityRef(entity),
      nextValue: entity.label,
    };
  }

  if (location === undefined) {
    return undefined;
  }

  const trimmedLocation = location.trim();
  const entity = resolveStoryEntityReference(trimmedLocation, locationIndex);

  if (entity !== null) {
    return {
      displayNextValue: formatStoryEntityRef(entity),
      nextValue: entity.label,
    };
  }

  return {
    nextValue: location,
  };
}

function createReferenceTextProposalValue(
  value: readonly string[] | string | undefined,
  characterIndex: ReturnType<typeof createStoryEntityReferenceIndex<CharacterEntity>>,
):
  | {
      readonly displayNextValue: string;
      readonly nextValue: string;
      readonly validationError?: string;
    }
  | undefined {
  if (value === undefined) {
    return undefined;
  }

  const referenceText = normalizeReferenceTextInput(value);
  const hasUnknownReference = parseStorySceneTextList(referenceText).some(
    (reference) => resolveStoryEntityReference(reference, characterIndex) === null,
  );

  return {
    displayNextValue: createReferenceTextDisplayValue(referenceText, characterIndex),
    nextValue: referenceText,
    ...(hasUnknownReference ? { validationError: 'Неизвестная ссылка на сущность истории.' } : {}),
  };
}

function normalizeReferenceTextInput(value: readonly string[] | string): string {
  return typeof value === 'string' ? value : value.join('\n');
}

function createReferenceTextDisplayValue(
  value: string,
  characterIndex: ReturnType<typeof createStoryEntityReferenceIndex<CharacterEntity>>,
): string {
  return parseStorySceneTextList(value)
    .map((reference) => {
      const entity = resolveStoryEntityReference(reference, characterIndex);

      return entity === null ? unknownStoryEntityReferenceLabel : formatStoryEntityRef(entity);
    })
    .join('\n');
}

function normalizeRoleMode(value: string | null): SceneRoleMode | null {
  if (value === 'character' || value === 'custom' || value === 'director' || value === 'observer') {
    return value;
  }

  return null;
}
