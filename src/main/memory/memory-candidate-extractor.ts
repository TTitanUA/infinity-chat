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

type MarkerRule = (typeof markerRules)[number];

const preferenceOverridePattern = /(?:предпочитаю|люблю|не люблю|удобнее)/iu;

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

export function extractMemoryCandidatesFromMessages(
  messages: readonly MessageRow[],
  scope: ExtractMemoryCandidatesScope,
): CreateMemoryCandidateInput[] {
  const seen = new Set<string>();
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

      const normalized = normalizeCandidateContent(candidate.content);

      if (seen.has(normalized)) {
        continue;
      }

      seen.add(normalized);
      candidates.push(candidate);
    }
  }

  return candidates;
}
