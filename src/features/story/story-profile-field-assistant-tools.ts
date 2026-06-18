import type { StoryProfileField } from './story-profile-fields-screen-model';
import {
  createEmptyProfileFieldSettingsForm,
  createProfileFieldFormWithFieldType,
  getValueFormatOptionsForFieldType,
  isProfileFieldKey,
  type NewProfileFieldForm,
} from './story-profile-fields-screen-model';

export const PROFILE_FIELD_CREATE_TOOL_NAME = 'profile_field.propose_create';

export type ProfileFieldCreateProposal = {
  readonly defaultVisibility?: StoryProfileField['defaultVisibility'];
  readonly description?: string;
  readonly fieldType?: StoryProfileField['fieldType'];
  readonly genderScope?: StoryProfileField['genderScope'];
  readonly includeInContext?: boolean;
  readonly isRequired?: boolean;
  readonly key?: string;
  readonly label?: string;
  readonly promptHint?: string;
  readonly settings?: {
    readonly max?: number;
    readonly min?: number;
    readonly options?: readonly string[];
    readonly separator?: string;
    readonly step?: number;
    readonly unit?: string;
  };
  readonly valueFormat?: StoryProfileField['valueFormat'];
};

export type ProfileFieldCreateToolCall = {
  readonly proposal: ProfileFieldCreateProposal;
  readonly summary: string;
};

const fieldTypeValues = ['short_text', 'tag_list', 'number', 'select'] as const;
const genderScopeValues = ['all', 'male', 'female'] as const;
const defaultVisibilityValues = ['public', 'private'] as const;

export function parseProfileFieldCreateToolCall(
  content: string,
): ProfileFieldCreateToolCall | null {
  for (const candidate of getJsonCandidates(content)) {
    const parsed = parseJson(candidate);
    const toolCall = readProfileFieldCreateToolCall(parsed);

    if (toolCall !== null) {
      return toolCall;
    }
  }

  return null;
}

export function applyProfileFieldCreateProposalToForm(
  currentForm: NewProfileFieldForm,
  proposal: ProfileFieldCreateProposal,
): NewProfileFieldForm {
  const fieldType = proposal.fieldType ?? currentForm.fieldType;
  const typedForm = createProfileFieldFormWithFieldType(currentForm, fieldType);
  const valueFormat =
    normalizeValueFormat(fieldType, proposal.valueFormat) ?? typedForm.valueFormat;
  const settings = {
    ...typedForm.settings,
    ...proposalSettingsToFormSettings(fieldType, proposal.settings),
  };

  return {
    ...typedForm,
    ...(proposal.defaultVisibility === undefined
      ? {}
      : { defaultVisibility: proposal.defaultVisibility }),
    ...(proposal.description === undefined ? {} : { description: proposal.description }),
    ...(proposal.genderScope === undefined ? {} : { genderScope: proposal.genderScope }),
    ...(proposal.includeInContext === undefined
      ? {}
      : { includeInContext: proposal.includeInContext }),
    ...(proposal.isRequired === undefined ? {} : { isRequired: proposal.isRequired }),
    ...(proposal.key === undefined ? {} : { key: proposal.key }),
    ...(proposal.label === undefined ? {} : { label: proposal.label }),
    ...(proposal.promptHint === undefined ? {} : { promptHint: proposal.promptHint }),
    settings,
    valueFormat,
  };
}

function readProfileFieldCreateToolCall(value: unknown): ProfileFieldCreateToolCall | null {
  if (!isRecord(value)) {
    return null;
  }

  const toolName = readString(value.tool) ?? readString(value.name);

  if (toolName !== PROFILE_FIELD_CREATE_TOOL_NAME) {
    return null;
  }

  const argumentsValue = firstRecord(value.arguments, value.input, value.parameters, value);
  const proposalRecord = firstRecord(
    argumentsValue.field,
    argumentsValue.proposal,
    argumentsValue.patch,
    argumentsValue,
  );
  const proposal = readProfileFieldCreateProposal(proposalRecord);

  if (proposal === null) {
    return null;
  }

  return {
    proposal,
    summary:
      readTrimmedString(argumentsValue.summary, 500) ??
      readTrimmedString(proposalRecord.summary, 500) ??
      'Предложено новое поле профиля.',
  };
}

function readProfileFieldCreateProposal(
  value: Record<string, unknown>,
): ProfileFieldCreateProposal | null {
  const fieldType = readFieldType(value.fieldType);
  const effectiveFieldType = fieldType ?? 'tag_list';
  const proposal: MutableProfileFieldCreateProposal = {};
  const label = readTrimmedString(value.label, 160);
  const key = readProfileFieldKey(value.key);
  const description = readTrimmedString(value.description, 2000);
  const promptHint = readTrimmedString(value.promptHint, 4000);
  const genderScope = readGenderScope(value.genderScope);
  const defaultVisibility = readDefaultVisibility(value.defaultVisibility);
  const valueFormat = normalizeValueFormat(effectiveFieldType, readString(value.valueFormat));
  const settings = readProfileFieldSettings(value.settings, effectiveFieldType);

  if (label !== undefined) {
    proposal.label = label;
  }

  if (key !== undefined) {
    proposal.key = key;
  }

  if (description !== undefined) {
    proposal.description = description;
  }

  if (promptHint !== undefined) {
    proposal.promptHint = promptHint;
  }

  if (genderScope !== undefined) {
    proposal.genderScope = genderScope;
  }

  if (defaultVisibility !== undefined) {
    proposal.defaultVisibility = defaultVisibility;
  }

  if (fieldType !== undefined) {
    proposal.fieldType = fieldType;
  }

  if (valueFormat !== undefined) {
    proposal.valueFormat = valueFormat;
  }

  if (settings !== undefined) {
    proposal.settings = settings;
  }

  for (const keyName of ['includeInContext', 'isRequired'] as const) {
    if (typeof value[keyName] === 'boolean') {
      proposal[keyName] = value[keyName];
    }
  }

  return Object.keys(proposal).length > 0 ? proposal : null;
}

type MutableProfileFieldCreateProposal = {
  -readonly [Key in keyof ProfileFieldCreateProposal]: ProfileFieldCreateProposal[Key];
};

function readProfileFieldSettings(
  value: unknown,
  fieldType: StoryProfileField['fieldType'],
): ProfileFieldCreateProposal['settings'] | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  if (fieldType === 'select') {
    const options = readStringList(value.options, 60);

    return options.length > 0 ? { options } : undefined;
  }

  if (fieldType === 'number') {
    return compactSettings({
      max: readFiniteNumber(value.max),
      min: readFiniteNumber(value.min),
      step: readFiniteNumber(value.step),
      unit: readTrimmedString(value.unit, 80),
    });
  }

  if (fieldType === 'tag_list') {
    const separator = readTrimmedString(value.separator, 12);

    return separator === undefined ? undefined : { separator };
  }

  return undefined;
}

function proposalSettingsToFormSettings(
  fieldType: StoryProfileField['fieldType'],
  settings: ProfileFieldCreateProposal['settings'],
): NewProfileFieldForm['settings'] {
  const formSettings = createEmptyProfileFieldSettingsForm();

  if (settings === undefined) {
    return formSettings;
  }

  if (fieldType === 'select') {
    return {
      ...formSettings,
      selectOptionsText: uniqueNonEmpty(settings.options ?? []).join('\n'),
    };
  }

  if (fieldType === 'number') {
    return {
      ...formSettings,
      numberMax: numberToInput(settings.max),
      numberMin: numberToInput(settings.min),
      numberStep: numberToInput(settings.step),
      numberUnit: settings.unit ?? '',
    };
  }

  if (fieldType === 'tag_list') {
    return {
      ...formSettings,
      tagSeparator: settings.separator ?? formSettings.tagSeparator,
    };
  }

  return formSettings;
}

function readFieldType(value: unknown): StoryProfileField['fieldType'] | undefined {
  return typeof value === 'string' && fieldTypeValues.includes(value as never)
    ? (value as StoryProfileField['fieldType'])
    : undefined;
}

function readGenderScope(value: unknown): StoryProfileField['genderScope'] | undefined {
  return typeof value === 'string' && genderScopeValues.includes(value as never)
    ? (value as StoryProfileField['genderScope'])
    : undefined;
}

function readDefaultVisibility(
  value: unknown,
): StoryProfileField['defaultVisibility'] | undefined {
  return typeof value === 'string' && defaultVisibilityValues.includes(value as never)
    ? (value as StoryProfileField['defaultVisibility'])
    : undefined;
}

function normalizeValueFormat(
  fieldType: StoryProfileField['fieldType'],
  value: unknown,
): StoryProfileField['valueFormat'] | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const allowedValues = new Set(
    getValueFormatOptionsForFieldType(fieldType).map((option) => option.value),
  );

  return allowedValues.has(value as StoryProfileField['valueFormat'])
    ? (value as StoryProfileField['valueFormat'])
    : undefined;
}

function readProfileFieldKey(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const normalized = value.trim();

  return isProfileFieldKey(normalized) ? normalized : undefined;
}

function readTrimmedString(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const normalized = value.trim();

  return normalized.length > 0 ? normalized.slice(0, maxLength) : undefined;
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function readStringList(value: unknown, maxItems: number): readonly string[] {
  const rawItems =
    typeof value === 'string' ? value.split(/[,;\n]/gu) : Array.isArray(value) ? value : [];

  return uniqueNonEmpty(rawItems.filter((item): item is string => typeof item === 'string')).slice(
    0,
    maxItems,
  );
}

function readFiniteNumber(value: unknown): number | undefined {
  if (typeof value !== 'number') {
    return undefined;
  }

  return Number.isFinite(value) ? value : undefined;
}

function numberToInput(value: number | undefined): string {
  return value === undefined ? '' : String(value);
}

function compactSettings(
  settings: Record<string, number | string | undefined>,
): ProfileFieldCreateProposal['settings'] | undefined {
  const compact = Object.fromEntries(
    Object.entries(settings).filter((entry): entry is [string, number | string] => {
      const value = entry[1];

      return typeof value === 'number' || typeof value === 'string';
    }),
  );

  return Object.keys(compact).length > 0 ? compact : undefined;
}

function getJsonCandidates(content: string): string[] {
  const trimmed = content.trim();
  const candidates = trimmed.length === 0 ? [] : [trimmed];
  const fencedBlockPattern = /```(?:json)?\s*([\s\S]*?)```/giu;
  let fencedBlock = fencedBlockPattern.exec(content);

  while (fencedBlock !== null) {
    const fencedJson = fencedBlock[1];

    if (fencedJson !== undefined) {
      candidates.push(fencedJson.trim());
    }

    fencedBlock = fencedBlockPattern.exec(content);
  }

  const firstBrace = content.indexOf('{');
  const lastBrace = content.lastIndexOf('}');

  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(content.slice(firstBrace, lastBrace + 1));
  }

  return candidates;
}

function parseJson(candidate: string): unknown {
  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}

function firstRecord(...values: readonly unknown[]): Record<string, unknown> {
  return values.find(isRecord) ?? {};
}

function uniqueNonEmpty(values: readonly string[]): readonly string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
