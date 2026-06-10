// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { validateStoryNarratorOutput } from '@main/story/story-runtime-narrator-output-guardrails';

describe('story runtime narrator output guardrails', () => {
  it('accepts normal prose', () => {
    expect(validateStoryNarratorOutput('Анна смотрит на дверь и делает вдох.')).toEqual({
      ok: true,
    });
  });

  it('rejects whitespace as empty', () => {
    expect(validateStoryNarratorOutput(' \n\t ')).toEqual({
      ok: false,
      reason: 'empty',
      message: 'Нарратор вернул пустой ответ.',
    });
  });

  it('rejects JSON-like objects as structured output', () => {
    expect(validateStoryNarratorOutput('{"choices":[{"label":"Постучать"}]}')).toEqual({
      ok: false,
      reason: 'json-object',
      message: 'Нарратор вернул JSON вместо прозы сцены.',
    });
  });

  it('rejects fenced code before JSON object checks', () => {
    expect(validateStoryNarratorOutput('```json\n{"choices":[]}\n```')).toEqual({
      ok: false,
      reason: 'fenced-code',
      message: 'Нарратор вернул служебный блок вместо прозы сцены.',
    });
  });

  it('rejects inline choice headers', () => {
    expect(validateStoryNarratorOutput('Choices:\n1. Постучать')).toEqual({
      ok: false,
      reason: 'inline-choices',
      message: 'Нарратор вернул варианты действий внутри прозы.',
    });
  });

  it('rejects inline choice headers after prose', () => {
    expect(
      validateStoryNarratorOutput('Анна смотрит на дверь.\n\nВарианты действий:\n1. Открыть дверь'),
    ).toEqual({
      ok: false,
      reason: 'inline-choices',
      message: 'Нарратор вернул варианты действий внутри прозы.',
    });
  });

  it('rejects debug metadata markers', () => {
    expect(validateStoryNarratorOutput('scene-state/debug metadata: {"mood":"tense"}')).toEqual({
      ok: false,
      reason: 'debug-metadata',
      message: 'Нарратор вернул служебные debug/state данные вместо прозы.',
    });
  });

  it('accepts ordinary prose mentioning a choice', () => {
    expect(validateStoryNarratorOutput('Она вспоминает выбор: постучать или уйти.')).toEqual({
      ok: true,
    });
  });
});
