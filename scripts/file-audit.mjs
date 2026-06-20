import { readdir, readFile } from 'node:fs/promises';
import { dirname, extname, join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const fileAuditThresholds = {
  warning: 600,
  splitPlan: 1200,
  critical: 2000,
};

const DEFAULT_ROOTS = ['src', 'packages', 'tests', '00docs', '00plans', '00wiki', 'scripts'];
const DEFAULT_EXTENSIONS = new Set(['.css', '.json', '.md', '.mjs', '.ts', '.tsx']);
const SKIPPED_DIRECTORIES = new Set([
  '.cache',
  '.git',
  'backups',
  'coverage',
  'dist',
  'node_modules',
  'out',
  'playwright-report',
  'test-results',
]);
const STORY_PATH_PATTERNS = [
  /^packages\/web\/src\/features\/story\//u,
  /^packages\/server\/src\/story\//u,
  /^packages\/server\/src\/services\/story-/u,
  /^packages\/shared\/src\/story-/u,
  /^tests\/app\/story-/u,
  /^tests\/e2e\/ai-interactive-story/u,
  /^tests\/main\/services\/story-/u,
  /^tests\/main\/story\//u,
  /^tests\/shared\/story-/u,
  /^00docs\/ai-interactive-story/u,
  /^00plans\/.*story/u,
  /^00wiki\/ai-interactive-story\.md$/u,
];

export function classifyLineCount(lineCount) {
  if (lineCount >= fileAuditThresholds.critical) {
    return 'critical';
  }

  if (lineCount >= fileAuditThresholds.splitPlan) {
    return 'split-plan';
  }

  if (lineCount >= fileAuditThresholds.warning) {
    return 'warning';
  }

  return 'ok';
}

export function normalizeAuditPath(path) {
  return path.replaceAll('\\', '/').replace(/^\.\//u, '');
}

export function isStoryScopedPath(path) {
  const normalizedPath = normalizeAuditPath(path);

  return STORY_PATH_PATTERNS.some((pattern) => pattern.test(normalizedPath));
}

export async function collectFileAudit(input = {}) {
  const root = input.root ?? dirname(fileURLToPath(new URL('../package.json', import.meta.url)));
  const roots = input.roots ?? DEFAULT_ROOTS;
  const rows = [];

  for (const auditRoot of roots) {
    const absoluteRoot = join(root, auditRoot);

    rows.push(...(await collectDirectoryRows({ absoluteRoot, root, storyOnly: input.storyOnly })));
  }

  return rows.sort((left, right) => {
    if (right.lineCount !== left.lineCount) {
      return right.lineCount - left.lineCount;
    }

    return left.path.localeCompare(right.path);
  });
}

async function collectDirectoryRows(input) {
  const rows = [];
  let entries;

  try {
    entries = await readdir(input.absoluteRoot, { withFileTypes: true });
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return rows;
    }

    throw error;
  }

  for (const entry of entries) {
    const absolutePath = join(input.absoluteRoot, entry.name);
    const relativePath = normalizeAuditPath(
      relative(input.root, absolutePath).split(sep).join('/'),
    );

    if (entry.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry.name)) {
        rows.push(
          ...(await collectDirectoryRows({
            absoluteRoot: absolutePath,
            root: input.root,
            storyOnly: input.storyOnly,
          })),
        );
      }
      continue;
    }

    if (!entry.isFile() || !DEFAULT_EXTENSIONS.has(extname(entry.name))) {
      continue;
    }

    if (input.storyOnly && !isStoryScopedPath(relativePath)) {
      continue;
    }

    const content = await readFile(absolutePath, 'utf8');
    const lineCount = countLines(content);

    rows.push({
      lineCount,
      path: relativePath,
      severity: classifyLineCount(lineCount),
    });
  }

  return rows;
}

export function countLines(content) {
  if (content.length === 0) {
    return 0;
  }

  return content.split(/\r\n|\r|\n/u).length;
}

export function formatAuditMarkdown(rows, input = {}) {
  const limit = input.limit ?? 30;
  const visibleRows = rows.slice(0, limit);
  const lines = [
    '| Severity | Lines | Path |',
    '| --- | ---: | --- |',
    ...visibleRows.map((row) => `| ${row.severity} | ${row.lineCount} | ${row.path} |`),
  ];

  if (rows.length > visibleRows.length) {
    lines.push(`\nShowing ${visibleRows.length} of ${rows.length} files.`);
  }

  return `${lines.join('\n')}\n`;
}

export function parseFileAuditCliArgs(argv) {
  const parsed = {
    failOn: 'none',
    limit: 30,
    storyOnly: false,
  };

  for (const arg of argv) {
    if (arg === '--story') {
      parsed.storyOnly = true;
      continue;
    }

    if (arg.startsWith('--limit=')) {
      parsed.limit = Number.parseInt(arg.slice('--limit='.length), 10);
      continue;
    }

    if (arg.startsWith('--fail-on=')) {
      parsed.failOn = arg.slice('--fail-on='.length);
      continue;
    }

    throw new Error(`Unknown file audit option "${arg}".`);
  }

  if (!Number.isInteger(parsed.limit) || parsed.limit < 1) {
    throw new Error('--limit must be a positive integer.');
  }

  if (!['none', 'warning', 'split-plan', 'critical'].includes(parsed.failOn)) {
    throw new Error('--fail-on must be one of: none, warning, split-plan, critical.');
  }

  return parsed;
}

function shouldFail(rows, failOn) {
  if (failOn === 'none') {
    return false;
  }

  const severityRank = {
    ok: 0,
    warning: 1,
    'split-plan': 2,
    critical: 3,
  };

  return rows.some((row) => severityRank[row.severity] >= severityRank[failOn]);
}

function isCliEntrypoint() {
  return import.meta.url === pathToFileURL(process.argv[1]).href;
}

if (isCliEntrypoint()) {
  try {
    const options = parseFileAuditCliArgs(process.argv.slice(2));
    const rows = await collectFileAudit({ storyOnly: options.storyOnly });

    process.stdout.write(formatAuditMarkdown(rows, { limit: options.limit }));
    process.exitCode = shouldFail(rows, options.failOn) ? 1 : 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
