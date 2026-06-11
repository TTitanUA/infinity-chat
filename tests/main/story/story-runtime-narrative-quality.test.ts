import { describe, expect, it } from 'vitest';
import { evaluateStoryNarrativeQuality } from '@main/story/story-runtime-narrative-quality';

describe('evaluateStoryNarrativeQuality', () => {
  it('returns ok for rich scene prose', () => {
    expect(
      evaluateStoryNarrativeQuality(
        'Анна задержала дыхание у окна, пока дождь шуршал по карнизу, и наконец сказала герою правду о письме.',
      ),
    ).toEqual({ status: 'ok', signals: [] });
  });

  it('flags one or two very short words as too short', () => {
    expect(evaluateStoryNarrativeQuality('Да.').signals).toEqual([
      expect.objectContaining({ id: 'too-short', severity: 'info' }),
    ]);
  });

  it('flags assistant chat framing at the start', () => {
    expect(evaluateStoryNarrativeQuality('Конечно, я могу продолжить сцену...').signals).toEqual([
      expect.objectContaining({ id: 'chatty-assistant', severity: 'warning' }),
    ]);
  });

  it('allows in-scene quoted dialogue that starts with chat framing words', () => {
    expect(evaluateStoryNarrativeQuality('«Конечно», сказала Анна, открывая дверь.')).toEqual({
      status: 'ok',
      signals: [],
    });
    expect(evaluateStoryNarrativeQuality('"Sure," Mira said, keeping watch by the door.')).toEqual({
      status: 'ok',
      signals: [],
    });
    expect(
      evaluateStoryNarrativeQuality('"Of course," Mira said, keeping watch by the door.'),
    ).toEqual({
      status: 'ok',
      signals: [],
    });
  });

  it('flags model identity or inability meta commentary', () => {
    expect(
      evaluateStoryNarrativeQuality(
        'Как языковая модель, я не могу прожить эту сцену за персонажа.',
      ).signals,
    ).toEqual([expect.objectContaining({ id: 'meta-commentary', severity: 'warning' })]);
  });

  it('allows ordinary character inability dialogue without model identity', () => {
    expect(evaluateStoryNarrativeQuality('Я не могу открыть дверь.')).toEqual({
      status: 'ok',
      signals: [],
    });
    expect(evaluateStoryNarrativeQuality('I cannot open the door.')).toEqual({
      status: 'ok',
      signals: [],
    });
  });

  it('keeps status ok for info-only signals', () => {
    expect(evaluateStoryNarrativeQuality('Да.')).toEqual({
      status: 'ok',
      signals: [expect.objectContaining({ id: 'too-short', severity: 'info' })],
    });
  });

  it('flags private instruction echoes', () => {
    expect(
      evaluateStoryNarrativeQuality(
        'Анна шепчет герою: не печатай choices/scene-state/debug metadata в ответе.',
      ).signals,
    ).toEqual([expect.objectContaining({ id: 'instruction-echo', severity: 'warning' })]);
  });

  it('deduplicates multiple signals and orders them by first detection', () => {
    const diagnostics = evaluateStoryNarrativeQuality(
      'Конечно, scene-state/debug: как языковая модель, я не могу. keep choices out.',
    );

    expect(diagnostics.status).toBe('warning');
    expect(diagnostics.signals.map((signal) => signal.id)).toEqual([
      'chatty-assistant',
      'instruction-echo',
      'meta-commentary',
    ]);
  });
});
