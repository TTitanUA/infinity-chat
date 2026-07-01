import { describe, expect, it } from 'vitest';
import { formatDoctorReport, formatTrace } from '../../packages/story-cli/src/format';
import type { DoctorReport } from '../../packages/story-cli/src/flows';

describe('formatTrace', () => {
  it('renders null traces with a clear message', () => {
    expect(formatTrace(null)).toMatch(/не найдена/u);
  });

  it('renders reactors and prompt sizes from a real sample trace', () => {
    // Node shape mirrors packages/server/src/story/story-runtime-narrator-trace.ts:
    // clean label in details.label, prompt size derived from payload.input lengths.
    const systemPrompt = 'Ты — Алина, хозяйка кафе.';
    const userPrompt = 'Марк вошёл поздним вечером.';
    const expectedSize = systemPrompt.length + userPrompt.length;

    const trace = {
      id: 'trace-1',
      projectId: 'proj-1',
      sessionId: 'sess-1',
      assistantMessageId: 'assistant-1',
      createdAt: '2026-07-01T00:00:00.000Z',
      graph: {
        version: 1 as const,
        runId: 'run-1',
        projectId: 'proj-1',
        sessionId: 'sess-1',
        assistantMessageId: 'assistant-1',
        createdAt: '2026-07-01T00:00:00.000Z',
        nodes: [
          {
            id: 'n1',
            kind: 'storyNpcAgent' as const,
            title: 'НПС-агент: Алина',
            status: 'success' as const,
            details: { agentStatus: 'ok', entityId: 'char-alina', label: 'Алина', topK: 5 },
            payload: {
              input: { query: 'Марк вошёл', systemPrompt, topK: 5, userPrompt },
              output: { private: {}, public: {}, rawResponse: null },
            },
          },
          {
            id: 'n2',
            kind: 'storyNpcAgent' as const,
            title: 'НПС-агент: Марк',
            status: 'error' as const,
            details: {
              agentStatus: 'degraded',
              entityId: 'char-mark',
              label: 'Марк',
              topK: 5,
              error: 'timeout',
            },
          },
          {
            id: 'n3',
            kind: 'storyWriter' as const,
            title: 'Писатель',
            status: 'success' as const,
            details: {},
          },
        ],
        edges: [],
      },
    };

    const output = formatTrace(trace);

    expect(expectedSize).toBeGreaterThan(0);
    expect(output).toContain('Реакторы (2)');
    // Clean label (no "НПС-агент: " prefix) in the reactors block.
    expect(output).toContain('- Алина [success]');
    expect(output).toContain(`промпт: ${expectedSize} симв.`);
    expect(output).toContain('- Марк [error]');
    expect(output).toContain('ошибка: timeout');
    expect(output).toContain('storyWriter');
  });
});

describe('formatDoctorReport', () => {
  it('renders passing and failing checks with a hint', () => {
    const report: DoctorReport = {
      ok: false,
      checks: [
        { name: 'server', ok: true, detail: 'overall=ok' },
        { name: 'rerankerModel', ok: false, detail: 'reranker-модель не выбрана' },
      ],
      hint: 'Настрой модели по умолчанию.',
    };

    const output = formatDoctorReport(report);

    expect(output).toContain('ПРОБЛЕМА');
    expect(output).toContain('[OK] server');
    expect(output).toContain('[FAIL] rerankerModel');
    expect(output).toContain('Настрой модели по умолчанию.');
  });

  it('renders an all-green report without a hint line', () => {
    const report: DoctorReport = {
      ok: true,
      checks: [{ name: 'server', ok: true, detail: 'overall=ok' }],
    };

    const output = formatDoctorReport(report);

    expect(output).toContain('OK: конфигурация в порядке.');
    expect(output).not.toContain('Подсказка');
  });
});
