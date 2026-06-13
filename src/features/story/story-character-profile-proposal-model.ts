import type { StoryEntityVisibility } from '@shared/story-codex';
import type {
  CharacterAgentPatchToolCall,
  CharacterProfilePatchToolCall,
} from './story-character-assistant-tools';
import type {
  CharacterForm,
  CharacterProfileFieldDefinition,
  CharacterProfileStatus,
} from './story-character-profile-model';
import {
  extractAgeTokenFromAppearance,
  isCharacterProfileFieldKey,
  normalizeImportanceInput,
  stripAgeFromAppearance,
  type CharacterProfileFieldKey,
} from './story-character-profile-primitives';

export type CharacterProfileProposal = {
  readonly changes: readonly CharacterProfileProposalChange[];
  readonly summary: string;
};

export type CharacterProfileProposalChange = {
  readonly field: CharacterProposalField;
  readonly id: string;
  readonly label: string;
  readonly nextValue: string;
  readonly previousValue: string;
};

export type CharacterAgentProposal = {
  readonly changes: readonly CharacterAgentProposalChange[];
  readonly summary: string;
};

export type CharacterAgentProposalChange = {
  readonly field: CharacterAgentProposalField;
  readonly id: string;
  readonly label: string;
  readonly nextValue: string;
  readonly previousValue: string;
};

export type CharacterAgentProposalField =
  | 'boundariesText'
  | 'displayName'
  | 'enabled'
  | 'goalsText'
  | 'privateNotes'
  | 'publicPersona';

export type CharacterProposalField =
  | 'importance'
  | 'name'
  | 'status'
  | 'summary'
  | 'visibility'
  | CharacterProfileFieldKey;

export function createCharacterProfileProposal(
  toolCall: CharacterProfilePatchToolCall,
  form: CharacterForm,
  profileDefinitions: readonly CharacterProfileFieldDefinition[],
): CharacterProfileProposal | null {
  const changes: CharacterProfileProposalChange[] = [];
  const patch = toolCall.patch;
  const activeFieldKeys = profileDefinitions
    .filter((field) => field.aiEditable !== false)
    .map((field) => field.key);

  addProposalChange(changes, {
    field: 'name',
    label: 'Имя',
    nextValue: patch.name,
    previousValue: form.name,
  });
  addProposalChange(changes, {
    field: 'summary',
    label: 'Описание',
    nextValue: patch.description,
    previousValue: form.summary,
  });
  addProposalChange(changes, {
    field: 'visibility',
    label: 'Видимость',
    nextValue: normalizeVisibilityPatch(patch.visibility),
    previousValue: form.visibility,
  });
  addProposalChange(changes, {
    field: 'status',
    label: 'Статус',
    nextValue: normalizeProfileStatusPatch(patch.status),
    previousValue: form.attributes.status,
  });
  addProposalChange(changes, {
    field: 'importance',
    label: 'Важность',
    nextValue: patch.importance ? normalizeImportanceInput(patch.importance) : undefined,
    previousValue: form.attributes.importance,
  });

  const profilePatch = patch.profile ?? {};
  const explicitAge = getPatchProfileValue(profilePatch, 'age');
  const appearancePatch = getPatchProfileValue(profilePatch, 'appearance');
  const extractedAge =
    explicitAge === undefined && activeFieldKeys.includes('age')
      ? extractAgeTokenFromAppearance(appearancePatch)
      : null;

  if (extractedAge !== null) {
    addProposalChange(changes, {
      field: 'age',
      label: 'age',
      nextValue: extractedAge,
      previousValue: form.attributes.age ?? '',
    });
  }

  activeFieldKeys.forEach((fieldKey) => {
    const patchValue = getPatchProfileValue(profilePatch, fieldKey);

    if (patchValue === undefined) {
      return;
    }

    addProposalChange(changes, {
      field: fieldKey,
      label: fieldKey,
      nextValue:
        fieldKey === 'appearance'
          ? stripAgeFromAppearance(
              patchValue,
              explicitAge ?? extractedAge ?? form.attributes.age ?? '',
            )
          : patchValue,
      previousValue: form.attributes[fieldKey] ?? '',
    });
  });

  if (changes.length === 0) {
    return null;
  }

  return {
    changes,
    summary: toolCall.summary,
  };
}

export function applyCharacterProposalChange(
  form: CharacterForm,
  change: CharacterProfileProposalChange,
): CharacterForm {
  if (change.field === 'name') {
    return { ...form, name: change.nextValue };
  }

  if (change.field === 'summary') {
    return { ...form, summary: change.nextValue };
  }

  if (change.field === 'visibility') {
    const visibility = normalizeVisibilityPatch(change.nextValue);

    return visibility === undefined ? form : { ...form, visibility };
  }

  if (change.field === 'status') {
    const status = normalizeProfileStatusPatch(change.nextValue);

    return status === undefined ? form : { ...form, attributes: { ...form.attributes, status } };
  }

  if (change.field === 'importance') {
    return {
      ...form,
      attributes: {
        ...form.attributes,
        importance: normalizeImportanceInput(change.nextValue),
      },
    };
  }

  if (isCharacterProfileFieldKey(change.field)) {
    return {
      ...form,
      attributes: {
        ...form.attributes,
        [change.field]:
          change.field === 'appearance'
            ? stripAgeFromAppearance(change.nextValue, form.attributes.age ?? '')
            : change.nextValue,
      },
    };
  }

  return form;
}

export function createCharacterAgentProposal(
  toolCall: CharacterAgentPatchToolCall,
  form: CharacterForm,
): CharacterAgentProposal | null {
  const changes: CharacterAgentProposalChange[] = [];
  const patch = toolCall.patch;

  addAgentProposalChange(changes, {
    field: 'enabled',
    label: 'Состояние агента',
    nextValue: patch.enabled === undefined ? undefined : formatAgentEnabled(patch.enabled),
    previousValue: formatAgentEnabled(form.agent.enabled),
  });
  addAgentProposalChange(changes, {
    field: 'displayName',
    label: 'Отображаемое имя',
    nextValue: patch.displayName,
    previousValue: form.agent.displayName,
  });
  addAgentProposalChange(changes, {
    field: 'publicPersona',
    label: 'Публичная персона',
    nextValue: patch.publicPersona,
    previousValue: form.agent.publicPersona,
  });
  addAgentProposalChange(changes, {
    field: 'goalsText',
    label: 'Цели агента',
    nextValue: patch.goals,
    previousValue: form.agent.goalsText,
  });
  addAgentProposalChange(changes, {
    field: 'boundariesText',
    label: 'Ограничения агента',
    nextValue: patch.boundaries,
    previousValue: form.agent.boundariesText,
  });
  addAgentProposalChange(changes, {
    field: 'privateNotes',
    label: 'Приватные заметки',
    nextValue: patch.privateNotes,
    previousValue: form.agent.privateNotes,
  });

  if (changes.length === 0) {
    return null;
  }

  return {
    changes,
    summary: toolCall.summary,
  };
}

export function applyCharacterAgentProposalChange(
  form: CharacterForm,
  change: CharacterAgentProposalChange,
): CharacterForm {
  const nextValue = change.nextValue.trim();

  if (change.field === 'enabled') {
    return {
      ...form,
      agent: {
        ...form.agent,
        enabled: nextValue === formatAgentEnabled(true),
      },
    };
  }

  return {
    ...form,
    agent: {
      ...form.agent,
      [change.field]: nextValue,
    },
  };
}

function addProposalChange(
  changes: CharacterProfileProposalChange[],
  {
    field,
    label,
    nextValue,
    previousValue,
  }: {
    readonly field: CharacterProposalField;
    readonly label: string;
    readonly nextValue: string | undefined;
    readonly previousValue: string;
  },
): void {
  if (nextValue === undefined) {
    return;
  }

  const normalizedNextValue = nextValue.trim();

  if (normalizedNextValue === previousValue.trim()) {
    return;
  }

  changes.push({
    field,
    id: field,
    label,
    nextValue: normalizedNextValue,
    previousValue,
  });
}

function addAgentProposalChange(
  changes: CharacterAgentProposalChange[],
  {
    field,
    label,
    nextValue,
    previousValue,
  }: {
    readonly field: CharacterAgentProposalField;
    readonly label: string;
    readonly nextValue: string | undefined;
    readonly previousValue: string;
  },
): void {
  if (nextValue === undefined) {
    return;
  }

  const normalizedNextValue = nextValue.trim();

  if (normalizedNextValue === previousValue.trim()) {
    return;
  }

  changes.push({
    field,
    id: field,
    label,
    nextValue: normalizedNextValue,
    previousValue,
  });
}

function formatAgentEnabled(value: boolean): string {
  return value ? 'Включен' : 'Выключен';
}

function normalizeProfileStatusPatch(
  value: string | undefined,
): CharacterProfileStatus | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (value === 'confirmed' || value === 'Подтверждено') {
    return 'confirmed';
  }

  if (value === 'candidate' || value === 'Кандидат') {
    return 'candidate';
  }

  if (value === 'draft' || value === 'Черновик') {
    return 'draft';
  }

  return undefined;
}

function normalizeVisibilityPatch(value: string | undefined): StoryEntityVisibility | undefined {
  if (value === 'assistant-visible' || value === 'user-visible' || value === 'private') {
    return value;
  }

  return undefined;
}

function getPatchProfileValue(
  profilePatch: Readonly<Record<string, string>>,
  key: CharacterProfileFieldKey,
): string | undefined {
  return profilePatch[key] ?? profilePatch[key.replace('_', '-')];
}
