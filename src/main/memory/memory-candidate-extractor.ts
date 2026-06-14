import type { CreateMemoryCandidateInput } from '@main/db/repositories';
import type { MemoryCandidateRow, MessageRow } from '@main/db/schema';

const markerRules = [
  { pattern: /^(?:запомни|важно)\s*:\s*(?<content>.+)$/iu, type: 'fact', confidence: 0.78 },
  { pattern: /^предпочтение\s*:\s*(?<content>.+)$/iu, type: 'preference', confidence: 0.82 },
  { pattern: /^правило\s*:\s*(?<content>.+)$/iu, type: 'rule', confidence: 0.84 },
  { pattern: /^заметка\s*:\s*(?<content>.+)$/iu, type: 'note', confidence: 0.72 },
] as const;

type ExtractMemoryCandidatesScope = {
  readonly projectId: string;
  readonly sessionId: string;
};

export type MemoryExtractionKnownItem = {
  readonly source: 'active-memory' | 'pending-candidate';
  readonly type: MemoryCandidateRow['type'];
  readonly content: string;
};

export type MemoryCandidateExtractorInput = {
  readonly messages: readonly MessageRow[];
  readonly scope: ExtractMemoryCandidatesScope;
};

export type MemoryCandidateExtractor = {
  readonly name: string;
  readonly extract: (input: MemoryCandidateExtractorInput) => readonly CreateMemoryCandidateInput[];
};

type ExtractMemoryCandidatesOptions = {
  readonly extractors?: readonly MemoryCandidateExtractor[];
};

type MarkerRule = (typeof markerRules)[number];

const preferenceOverridePattern = /(?:предпочитаю|люблю|не люблю|удобнее)/iu;
const localMockPattern =
  /^mock-memory\[(?<type>fact|preference|rule|note)\]\s*:\s*(?<content>.+)$/iu;
const localMockCandidateTypes = [
  'fact',
  'preference',
  'rule',
  'note',
] as const satisfies readonly MemoryCandidateRow['type'][];

function normalizeCandidateContent(content: string): string {
  return content.trim().replace(/\s+/gu, ' ').toLocaleLowerCase('ru');
}

function markerFromLine(line: string): string {
  return line.slice(0, line.indexOf(':')).trim();
}

function candidateTypeFor(rule: MarkerRule, content: string): MemoryCandidateRow['type'] {
  if (rule.type !== 'rule' && preferenceOverridePattern.test(content)) {
    return 'preference';
  }

  return rule.type;
}

function isLocalMockCandidateType(type: string | undefined): type is MemoryCandidateRow['type'] {
  return localMockCandidateTypes.some((candidateType) => candidateType === type);
}

function extractLineCandidate(
  line: string,
  message: MessageRow,
  scope: ExtractMemoryCandidatesScope,
): CreateMemoryCandidateInput | null {
  for (const rule of markerRules) {
    const match = rule.pattern.exec(line.trim());
    const content = match?.groups?.content?.trim();

    if (content === undefined || content.length === 0) {
      continue;
    }

    return {
      scopeType: 'project',
      projectId: scope.projectId,
      sessionId: scope.sessionId,
      type: candidateTypeFor(rule, content),
      content,
      confidence: rule.confidence,
      sourceType: 'message',
      sourceMessageId: message.id,
      metadata: {
        extractor: 'explicit-marker-v0',
        sourceRole: message.role,
        marker: markerFromLine(line),
      },
    };
  }

  return null;
}

export const explicitMarkerMemoryCandidateExtractor: MemoryCandidateExtractor = {
  name: 'explicit-marker-v0',
  extract: ({ messages, scope }) => {
    const candidates: CreateMemoryCandidateInput[] = [];

    for (const message of messages) {
      if (
        message.status !== 'complete' ||
        (message.role !== 'user' && message.role !== 'assistant')
      ) {
        continue;
      }

      for (const line of message.content.split(/\r?\n/u)) {
        const candidate = extractLineCandidate(line, message, scope);

        if (candidate === null) {
          continue;
        }

        candidates.push(candidate);
      }
    }

    return candidates;
  },
};

// Deterministic test/future-local wiring extractor. It is exported for injection only and
// intentionally excluded from the default production extractor list.
export const localMockMemoryCandidateExtractor: MemoryCandidateExtractor = {
  name: 'local-mock-v0',
  extract: ({ messages, scope }) => {
    const candidates: CreateMemoryCandidateInput[] = [];

    for (const message of messages) {
      if (
        message.status !== 'complete' ||
        (message.role !== 'user' && message.role !== 'assistant')
      ) {
        continue;
      }

      for (const line of message.content.split(/\r?\n/u)) {
        const match = localMockPattern.exec(line.trim());
        const type = match?.groups?.type;
        const content = match?.groups?.content?.trim();

        if (!isLocalMockCandidateType(type) || content === undefined || content.length === 0) {
          continue;
        }

        candidates.push({
          scopeType: 'project',
          projectId: scope.projectId,
          sessionId: scope.sessionId,
          type,
          content,
          confidence: 0.7,
          sourceType: 'message',
          sourceMessageId: message.id,
          metadata: {
            extractor: 'local-mock-v0',
            sourceRole: message.role,
            marker: 'mock-memory',
          },
        });
      }
    }

    return candidates;
  },
};

function dedupeCandidates(
  candidatesToDedupe: readonly CreateMemoryCandidateInput[],
): CreateMemoryCandidateInput[] {
  const seen = new Set<string>();
  const candidates: CreateMemoryCandidateInput[] = [];

  for (const candidate of candidatesToDedupe) {
    const normalized = normalizeCandidateContent(candidate.content);

    if (seen.has(normalized)) {
      continue;
    }

    seen.add(normalized);
    candidates.push(candidate);
  }

  return candidates;
}

function stampExtractorName(
  candidate: CreateMemoryCandidateInput,
  extractor: MemoryCandidateExtractor,
): CreateMemoryCandidateInput {
  return {
    ...candidate,
    metadata: withExtractorMetadata(candidate.metadata, extractor.name),
  };
}

function withExtractorMetadata(metadata: unknown, extractor: string): Record<string, unknown> {
  if (metadata !== null && typeof metadata === 'object' && !Array.isArray(metadata)) {
    return {
      ...metadata,
      extractor,
    };
  }

  return { extractor };
}

export function extractMemoryCandidatesFromMessages(
  messages: readonly MessageRow[],
  scope: ExtractMemoryCandidatesScope,
  options?: ExtractMemoryCandidatesOptions,
): CreateMemoryCandidateInput[] {
  const extractors = options?.extractors ?? [explicitMarkerMemoryCandidateExtractor];
  const candidates: CreateMemoryCandidateInput[] = [];

  for (const extractor of extractors) {
    for (const candidate of extractor.extract({ messages, scope })) {
      candidates.push(stampExtractorName(candidate, extractor));
    }
  }

  return dedupeCandidates(candidates);
}
