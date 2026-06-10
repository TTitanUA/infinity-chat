export type StoryNarratorOutputGuardrailReason =
  | 'empty'
  | 'json-object'
  | 'fenced-code'
  | 'inline-choices'
  | 'debug-metadata';

export type StoryNarratorOutputGuardrailResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly reason: StoryNarratorOutputGuardrailReason;
      readonly message: string;
    };

export function validateStoryNarratorOutput(content: string): StoryNarratorOutputGuardrailResult {
  const trimmed = content.trim();

  if (trimmed.length === 0) {
    return reject('empty', 'Нарратор вернул пустой ответ.');
  }

  if (trimmed.startsWith('```')) {
    return reject('fenced-code', 'Нарратор вернул служебный блок вместо прозы сцены.');
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return reject('json-object', 'Нарратор вернул JSON вместо прозы сцены.');
  }

  if (startsWithInlineChoicesHeader(trimmed)) {
    return reject('inline-choices', 'Нарратор вернул варианты действий внутри прозы.');
  }

  if (includesDebugMetadataMarker(trimmed)) {
    return reject('debug-metadata', 'Нарратор вернул служебные debug/state данные вместо прозы.');
  }

  return { ok: true };
}

function reject(
  reason: StoryNarratorOutputGuardrailReason,
  message: string,
): StoryNarratorOutputGuardrailResult {
  return { ok: false, reason, message };
}

function startsWithInlineChoicesHeader(content: string): boolean {
  return /(^|\n)\s*(choices|варианты\s+действи[яй]|варианты)\s*:/iu.test(content);
}

function includesDebugMetadataMarker(content: string): boolean {
  const lowerContent = content.toLocaleLowerCase('en-US');

  return (
    lowerContent.includes('scene-state/debug metadata') ||
    lowerContent.includes('scene-state') ||
    lowerContent.includes('debug metadata')
  );
}
