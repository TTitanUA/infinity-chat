export type StoryNarrativeQualitySignalId =
  | 'too-short'
  | 'chatty-assistant'
  | 'meta-commentary'
  | 'instruction-echo';

export type StoryNarrativeQualitySignal = {
  readonly id: StoryNarrativeQualitySignalId;
  readonly severity: 'info' | 'warning';
  readonly message: string;
};

export type StoryNarrativeQualityDiagnostics = {
  readonly status: 'ok' | 'warning';
  readonly signals: readonly StoryNarrativeQualitySignal[];
};

type SignalDetection = {
  readonly index: number;
  readonly signal: StoryNarrativeQualitySignal;
};

const SIGNALS: Record<StoryNarrativeQualitySignalId, StoryNarrativeQualitySignal> = {
  'too-short': {
    id: 'too-short',
    severity: 'info',
    message: 'Narrator prose is very short.',
  },
  'chatty-assistant': {
    id: 'chatty-assistant',
    severity: 'warning',
    message: 'Narrator prose starts with assistant or chat framing.',
  },
  'meta-commentary': {
    id: 'meta-commentary',
    severity: 'warning',
    message: 'Narrator prose mentions model identity or inability instead of staying in scene.',
  },
  'instruction-echo': {
    id: 'instruction-echo',
    severity: 'warning',
    message: 'Narrator prose appears to echo private prompt or debug instructions.',
  },
};

const CHAT_START_PATTERNS: readonly RegExp[] = [
  /^["'«“„([]*\s*конечно(?=$|[\s,!.:;…-])/u,
  /^["'«“„([]*\s*как помощник(?=$|[\s,!.:;…-])/u,
  /^["'«“„([]*\s*я могу продолжить(?=$|[\s,!.:;…-])/u,
  /^["'«“„([]*\s*of course(?=$|[\s,!.:;…-])/u,
  /^["'«“„([]*\s*sure(?=$|[\s,!.:;…-])/u,
  /^["'«“„([]*\s*as an assistant(?=$|[\s,!.:;…-])/u,
  /^["'«“„([]*\s*i can continue(?=$|[\s,!.:;…-])/u,
];

const QUOTED_CHAT_ACKNOWLEDGEMENT_PATTERN =
  /^\s*(?:«\s*(?:конечно|of course|sure)\s*(?:[,!.:;…-]\s*)?»|["'“„]\s*(?:конечно|of course|sure)\s*(?:[,!.:;…-]\s*)?["'”])(?=$|[\s,!.:;…-])/u;

const META_PHRASES: readonly string[] = [
  'как языковая модель',
  'языковая модель',
  'как ии',
  'как искусственный интеллект',
  'as a language model',
  'language model',
  'as an ai',
];

const INSTRUCTION_ECHO_PHRASES: readonly string[] = [
  'choices/scene-state/debug metadata',
  'scene-state/debug',
  'keep choices out',
];

export function evaluateStoryNarrativeQuality(content: string): StoryNarrativeQualityDiagnostics {
  const trimmed = content.trim();
  const normalized = trimmed.toLocaleLowerCase('ru-RU');
  const detections: SignalDetection[] = [];

  if (isTooShort(trimmed)) {
    detections.push({ index: 0, signal: SIGNALS['too-short'] });
  }

  if (isChattyAssistantStart(normalized)) {
    detections.push({ index: 0, signal: SIGNALS['chatty-assistant'] });
  }

  const instructionEchoIndex = firstPhraseIndex(normalized, INSTRUCTION_ECHO_PHRASES);
  if (instructionEchoIndex >= 0) {
    detections.push({ index: instructionEchoIndex, signal: SIGNALS['instruction-echo'] });
  }

  const metaCommentaryIndex = firstPhraseIndex(normalized, META_PHRASES);
  if (metaCommentaryIndex >= 0) {
    detections.push({ index: metaCommentaryIndex, signal: SIGNALS['meta-commentary'] });
  }

  const signals = detections
    .sort((left, right) => left.index - right.index)
    .filter(
      (detection, index, sorted) =>
        sorted.findIndex((candidate) => candidate.signal.id === detection.signal.id) === index,
    )
    .map((detection) => detection.signal);

  const status = signals.some((signal) => signal.severity === 'warning') ? 'warning' : 'ok';

  return { status, signals };
}

function isTooShort(trimmed: string): boolean {
  if (trimmed.length === 0) {
    return true;
  }

  const words = trimmed.split(/\s+/u).filter(Boolean);
  return words.length < 4 || (words.length < 5 && trimmed.length < 24);
}

function firstPhraseIndex(content: string, phrases: readonly string[]): number {
  return phrases.reduce((firstIndex, phrase) => {
    const index = content.indexOf(phrase);
    if (index < 0) {
      return firstIndex;
    }

    return firstIndex < 0 ? index : Math.min(firstIndex, index);
  }, -1);
}

function isChattyAssistantStart(normalized: string): boolean {
  if (QUOTED_CHAT_ACKNOWLEDGEMENT_PATTERN.test(normalized)) {
    return false;
  }

  return CHAT_START_PATTERNS.some((pattern) => pattern.test(normalized));
}
