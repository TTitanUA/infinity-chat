import type { IpcResponse } from '@infinity/shared/ipc';
import { npcNodeLabel, npcPromptChars, type DoctorReport } from './flows';

type MessageTrace = NonNullable<IpcResponse<'messageTraces:get'>>;
type TraceNode = MessageTrace['graph']['nodes'][number];

/** Pretty-prints a `messageTraces:get` result: node statuses, reactors, prompt sizes, errors. */
export function formatTrace(trace: IpcResponse<'messageTraces:get'>): string {
  if (trace === null) {
    return 'Трасса не найдена (сообщение без записанного messageTrace).';
  }

  const lines: string[] = [];
  lines.push(`Трасса ${trace.id} (run ${trace.graph.runId}), сообщение ${trace.assistantMessageId}`);

  const reactors = trace.graph.nodes.filter((node) => node.kind === 'storyNpcAgent');
  if (reactors.length > 0) {
    lines.push('');
    lines.push(`Реакторы (${reactors.length}):`);
    for (const node of reactors) {
      lines.push(`  - ${npcNodeLabel(node)} [${node.status}]${formatPromptSize(node)}`);
    }
  }

  lines.push('');
  lines.push('Узлы:');
  for (const node of trace.graph.nodes) {
    lines.push(`  - [${node.status}] ${node.kind}: ${node.title}${formatPromptSize(node)}`);

    const errorDetail = readErrorDetail(node.details);
    if (errorDetail !== null) {
      lines.push(`      ошибка: ${errorDetail}`);
    }
  }

  return lines.join('\n');
}

/**
 * Renders the NPC prompt size (chars) for a `storyNpcAgent` node from
 * `payload.input.systemPrompt/userPrompt` lengths (via `npcPromptChars`). Empty
 * string for non-NPC nodes or when the payload is absent.
 */
function formatPromptSize(node: TraceNode): string {
  const promptChars = npcPromptChars(node);
  return promptChars === null ? '' : ` (промпт: ${promptChars} симв.)`;
}

function readErrorDetail(details: unknown): string | null {
  if (typeof details !== 'object' || details === null || Array.isArray(details)) {
    return null;
  }

  const record = details as Record<string, unknown>;
  if (typeof record.error === 'string') {
    return record.error;
  }
  if (typeof record.message === 'string' && record.message.length > 0) {
    return record.message;
  }

  return null;
}

/** Pretty-prints a `doctor` config-health report. */
export function formatDoctorReport(report: DoctorReport): string {
  const lines: string[] = [];
  lines.push(report.ok ? 'OK: конфигурация в порядке.' : 'ПРОБЛЕМА: конфигурация неполная.');
  lines.push('');

  for (const check of report.checks) {
    lines.push(`  [${check.ok ? 'OK' : 'FAIL'}] ${check.name}: ${check.detail}`);
  }

  if (report.hint !== undefined) {
    lines.push('');
    lines.push(`Подсказка: ${report.hint}`);
  }

  return lines.join('\n');
}
