export type DraftDiffHunkStatus = 'accepted' | 'pending' | 'rejected';

export type DraftDiffHunk = {
  readonly id: string;
  readonly newLines: readonly string[];
  readonly newStart: number;
  readonly oldLines: readonly string[];
  readonly oldStart: number;
  readonly status: DraftDiffHunkStatus;
};

export type DraftChangeProposal = {
  readonly baseMarkdown: string;
  readonly hunks: readonly DraftDiffHunk[];
  readonly id: string;
  readonly revisedMarkdown: string;
  readonly summary: string;
};

type DiffOperation =
  | {
      readonly line: string;
      readonly type: 'equal';
    }
  | {
      readonly line: string;
      readonly type: 'insert';
    }
  | {
      readonly line: string;
      readonly type: 'delete';
    };

type MutableHunk = {
  newLines: string[];
  newStart: number;
  oldLines: string[];
  oldStart: number;
};

export function createDraftChangeProposal({
  baseMarkdown,
  revisedMarkdown,
  summary,
}: {
  readonly baseMarkdown: string;
  readonly revisedMarkdown: string;
  readonly summary: string;
}): DraftChangeProposal {
  return {
    baseMarkdown,
    hunks: createDiffHunks(splitLines(baseMarkdown), splitLines(revisedMarkdown)),
    id: `draft-proposal-${Date.now()}`,
    revisedMarkdown,
    summary,
  };
}

export function updateDraftHunkStatus(
  proposal: DraftChangeProposal,
  hunkId: string,
  status: DraftDiffHunkStatus,
): DraftChangeProposal {
  return {
    ...proposal,
    hunks: proposal.hunks.map((hunk) => (hunk.id === hunkId ? { ...hunk, status } : hunk)),
  };
}

export function updateAllDraftHunksStatus(
  proposal: DraftChangeProposal,
  status: DraftDiffHunkStatus,
): DraftChangeProposal {
  return {
    ...proposal,
    hunks: proposal.hunks.map((hunk) => ({ ...hunk, status })),
  };
}

export function hasPendingDraftHunks(proposal: DraftChangeProposal): boolean {
  return proposal.hunks.some((hunk) => hunk.status === 'pending');
}

export function applyDraftProposal(proposal: DraftChangeProposal): string {
  const baseLines = splitLines(proposal.baseMarkdown);
  const output: string[] = [];
  let cursor = 0;

  for (const hunk of proposal.hunks) {
    output.push(...baseLines.slice(cursor, hunk.oldStart));
    output.push(...(hunk.status === 'accepted' ? hunk.newLines : hunk.oldLines));
    cursor = hunk.oldStart + hunk.oldLines.length;
  }

  output.push(...baseLines.slice(cursor));

  return output.join('\n');
}

function createDiffHunks(
  baseLines: readonly string[],
  revisedLines: readonly string[],
): DraftDiffHunk[] {
  const hunks: DraftDiffHunk[] = [];
  let currentHunk: MutableHunk | null = null;
  let oldIndex = 0;
  let newIndex = 0;

  function ensureHunk(): MutableHunk {
    currentHunk ??= {
      newLines: [],
      newStart: newIndex,
      oldLines: [],
      oldStart: oldIndex,
    };

    return currentHunk;
  }

  function flushHunk(): void {
    if (currentHunk === null) {
      return;
    }

    hunks.push({
      ...currentHunk,
      id: `hunk-${hunks.length + 1}`,
      status: 'pending',
    });
    currentHunk = null;
  }

  for (const operation of createDiffOperations(baseLines, revisedLines)) {
    if (operation.type === 'equal') {
      flushHunk();
      oldIndex += 1;
      newIndex += 1;
      continue;
    }

    const hunk = ensureHunk();

    if (operation.type === 'delete') {
      hunk.oldLines.push(operation.line);
      oldIndex += 1;
      continue;
    }

    hunk.newLines.push(operation.line);
    newIndex += 1;
  }

  flushHunk();

  return hunks;
}

function createDiffOperations(
  baseLines: readonly string[],
  revisedLines: readonly string[],
): DiffOperation[] {
  const longestCommonSubsequence = createLongestCommonSubsequenceMatrix(baseLines, revisedLines);
  const operations: DiffOperation[] = [];
  let oldIndex = 0;
  let newIndex = 0;

  while (oldIndex < baseLines.length && newIndex < revisedLines.length) {
    const baseLine = readLine(baseLines, oldIndex);
    const revisedLine = readLine(revisedLines, newIndex);

    if (baseLine === revisedLine) {
      operations.push({ line: baseLine, type: 'equal' });
      oldIndex += 1;
      newIndex += 1;
      continue;
    }

    if (
      readMatrixValue(longestCommonSubsequence, oldIndex + 1, newIndex) >=
      readMatrixValue(longestCommonSubsequence, oldIndex, newIndex + 1)
    ) {
      operations.push({ line: baseLine, type: 'delete' });
      oldIndex += 1;
      continue;
    }

    operations.push({ line: revisedLine, type: 'insert' });
    newIndex += 1;
  }

  while (oldIndex < baseLines.length) {
    operations.push({ line: readLine(baseLines, oldIndex), type: 'delete' });
    oldIndex += 1;
  }

  while (newIndex < revisedLines.length) {
    operations.push({ line: readLine(revisedLines, newIndex), type: 'insert' });
    newIndex += 1;
  }

  return operations;
}

function createLongestCommonSubsequenceMatrix(
  baseLines: readonly string[],
  revisedLines: readonly string[],
): number[][] {
  const matrix = Array.from({ length: baseLines.length + 1 }, () =>
    Array.from({ length: revisedLines.length + 1 }, () => 0),
  );

  for (let oldIndex = baseLines.length - 1; oldIndex >= 0; oldIndex -= 1) {
    for (let newIndex = revisedLines.length - 1; newIndex >= 0; newIndex -= 1) {
      const row = matrix[oldIndex];

      if (row === undefined) {
        continue;
      }

      row[newIndex] =
        readLine(baseLines, oldIndex) === readLine(revisedLines, newIndex)
          ? readMatrixValue(matrix, oldIndex + 1, newIndex + 1) + 1
          : Math.max(
              readMatrixValue(matrix, oldIndex + 1, newIndex),
              readMatrixValue(matrix, oldIndex, newIndex + 1),
            );
    }
  }

  return matrix;
}

function readMatrixValue(
  matrix: readonly (readonly number[])[],
  row: number,
  column: number,
): number {
  return matrix[row]?.[column] ?? 0;
}

function readLine(lines: readonly string[], index: number): string {
  return lines[index] ?? '';
}

function splitLines(markdown: string): string[] {
  return markdown.split('\n');
}
