export type StoryProfilePromptJsonValue =
  | boolean
  | null
  | number
  | string
  | readonly StoryProfilePromptJsonValue[]
  | { readonly [key: string]: StoryProfilePromptJsonValue };

export type StoryProfilePromptField = {
  readonly aiEditable?: boolean | null;
  readonly description?: string | null;
  readonly fieldType?: string | null;
  readonly genderScope?: string | null;
  readonly includeInContext?: boolean | null;
  readonly isRequired?: boolean | null;
  readonly key: string;
  readonly label?: string | null;
  readonly promptHint?: string | null;
  readonly settings?: StoryProfilePromptJsonValue | null;
  readonly sortOrder?: number | null;
  readonly valueFormat?: string | null;
};

export function compareStoryProfilePromptFields(
  left: StoryProfilePromptField,
  right: StoryProfilePromptField,
): number {
  return (
    (left.sortOrder ?? 0) - (right.sortOrder ?? 0) ||
    getFieldLabel(left).localeCompare(getFieldLabel(right))
  );
}

export function formatStoryProfileFieldPromptLine(
  field: StoryProfilePromptField,
  options: {
    readonly includeRequired?: boolean;
    readonly includeToolContext?: boolean;
  } = {},
): string {
  const details = [
    `type=${normalizeInlineText(field.fieldType ?? '') || 'unknown'}`,
    `format=${normalizeInlineText(field.valueFormat ?? '') || 'unknown'}`,
    options.includeRequired === true
      ? `required=${field.isRequired === true ? 'true' : 'false'}`
      : '',
    field.genderScope && field.genderScope !== 'all'
      ? `genderScope=${normalizeInlineText(field.genderScope)}`
      : '',
    `settings=${formatStoryProfileFieldSettings(field.settings)}`,
    field.description ? `description=${normalizeInlineText(field.description)}` : '',
    field.promptHint ? `aiHint=${normalizeInlineText(field.promptHint)}` : '',
  ]
    .filter(Boolean)
    .join('; ');

  if (options.includeToolContext === true) {
    const toolFlag = field.aiEditable === false ? 'tool:no' : 'tool:yes';
    const contextFlag = field.includeInContext === false ? 'context:no' : 'context:yes';

    return `- ${field.key} (${toolFlag}, ${contextFlag}): ${details}`;
  }

  return `- ${field.key} (${getFieldLabel(field)}): ${details}`;
}

export function formatStoryProfileFieldPromptBlock(
  fields: readonly StoryProfilePromptField[],
  options: {
    readonly emptyText: string;
    readonly includeRequired?: boolean;
    readonly includeToolContext?: boolean;
  },
): string {
  if (fields.length === 0) {
    return options.emptyText;
  }

  return [...fields]
    .sort(compareStoryProfilePromptFields)
    .map((field) =>
      formatStoryProfileFieldPromptLine(field, {
        ...(options.includeRequired === undefined
          ? {}
          : { includeRequired: options.includeRequired }),
        ...(options.includeToolContext === undefined
          ? {}
          : { includeToolContext: options.includeToolContext }),
      }),
    )
    .join('\n');
}

export function formatStoryProfileFieldSettings(
  settings: StoryProfilePromptJsonValue | null | undefined,
): string {
  if (!isRecord(settings)) {
    return 'none';
  }

  const parts: string[] = [];
  const min = formatScalar(settings.min);
  const max = formatScalar(settings.max);
  const step = formatScalar(settings.step);
  const unit = formatScalar(settings.unit);
  const options = Array.isArray(settings.options)
    ? settings.options.map(formatScalar).filter((value) => value.length > 0)
    : [];
  const separator =
    typeof settings.separator === 'string' ? settings.separator : formatScalar(settings.separator);
  const handledKeys = new Set(['max', 'min', 'options', 'separator', 'step', 'unit']);

  if (min.length > 0) {
    parts.push(`min=${min}`);
  }

  if (max.length > 0) {
    parts.push(`max=${max}`);
  }

  if (step.length > 0) {
    parts.push(`step=${step}`);
  }

  if (unit.length > 0) {
    parts.push(`unit=${unit}`);
  }

  if (options.length > 0) {
    parts.push(`options=[${options.join(' | ')}]`);
  }

  if (separator.length > 0) {
    parts.push(`separator=${JSON.stringify(separator)}`);
  }

  Object.entries(settings)
    .filter(([key]) => !handledKeys.has(key))
    .sort(([left], [right]) => left.localeCompare(right))
    .forEach(([key, value]) => {
      const formatted = formatSettingsValue(value);

      if (formatted.length > 0) {
        parts.push(`${key}=${formatted}`);
      }
    });

  return parts.length === 0 ? 'none' : parts.join(', ');
}

function formatSettingsValue(value: StoryProfilePromptJsonValue): string {
  if (Array.isArray(value)) {
    return `[${value.map(formatScalar).filter(Boolean).join(' | ')}]`;
  }

  if (isRecord(value)) {
    return JSON.stringify(value);
  }

  return formatScalar(value);
}

function formatScalar(value: unknown): string {
  if (typeof value === 'string') {
    return normalizeInlineText(value);
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  return '';
}

function getFieldLabel(field: StoryProfilePromptField): string {
  return normalizeInlineText(field.label ?? '') || field.key;
}

function normalizeInlineText(value: string): string {
  return value.replace(/\s+/gu, ' ').trim();
}

function isRecord(value: unknown): value is Record<string, StoryProfilePromptJsonValue> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
