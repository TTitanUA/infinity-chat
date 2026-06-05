import { describe, expect, it } from 'vitest';
import { splitStoryAgenticInput } from '@shared/story-agentic-input';

describe('story agentic input split', () => {
  it('keeps plain text as player action', () => {
    expect(splitStoryAgenticInput('Я ставлю чашку на стол.')).toEqual({
      rawInput: 'Я ставлю чашку на стол.',
      playerAction: 'Я ставлю чашку на стол.',
      playerSelfReport: '',
      oocDirective: '',
    });
  });

  it('extracts a pure OOC directive', () => {
    expect(splitStoryAgenticInput('(OOC: Сделай сцену тише.)')).toEqual({
      rawInput: '(OOC: Сделай сцену тише.)',
      playerAction: '',
      playerSelfReport: '',
      oocDirective: 'Сделай сцену тише.',
    });
  });

  it('splits mixed action and OOC directive', () => {
    expect(
      splitStoryAgenticInput(
        'Я улыбаюсь Максу.\n(OOC: Подтолкни Лену к ревности, но пусть скрывает.)',
      ),
    ).toEqual({
      rawInput: 'Я улыбаюсь Максу.\n(OOC: Подтолкни Лену к ревности, но пусть скрывает.)',
      playerAction: 'Я улыбаюсь Максу.',
      playerSelfReport: '',
      oocDirective: 'Подтолкни Лену к ревности, но пусть скрывает.',
    });
  });

  it('merges multiple OOC directives in order', () => {
    expect(
      splitStoryAgenticInput(
        '(OOC: Удержать паузу.)\nЯ молчу.\n(OOC: Макс не должен прямо признаться.)',
      ),
    ).toEqual({
      rawInput: '(OOC: Удержать паузу.)\nЯ молчу.\n(OOC: Макс не должен прямо признаться.)',
      playerAction: 'Я молчу.',
      playerSelfReport: '',
      oocDirective: 'Удержать паузу.\nМакс не должен прямо признаться.',
    });
  });

  it('splits mixed action, self-report, and OOC directive', () => {
    expect(
      splitStoryAgenticInput(
        'Я открываю дверь.\n(Я: Я не показываю Максу, что начинаю ему доверять.)\n(OOC: Держи сцену тихой.)',
      ),
    ).toEqual({
      rawInput:
        'Я открываю дверь.\n(Я: Я не показываю Максу, что начинаю ему доверять.)\n(OOC: Держи сцену тихой.)',
      playerAction: 'Я открываю дверь.',
      playerSelfReport: 'Я не показываю Максу, что начинаю ему доверять.',
      oocDirective: 'Держи сцену тихой.',
    });
  });

  it('extracts a pure player self-report without visible action or OOC', () => {
    expect(splitStoryAgenticInput('(Я: Я боюсь, но не показываю этого.)')).toEqual({
      rawInput: '(Я: Я боюсь, но не показываю этого.)',
      playerAction: '',
      playerSelfReport: 'Я боюсь, но не показываю этого.',
      oocDirective: '',
    });
  });

  it('merges multiple player self-report blocks in order', () => {
    expect(
      splitStoryAgenticInput(
        '(Я: Я начинаю доверять Максу.)\nЯ отвожу взгляд.\n(Я: Но все еще жду подвоха.)',
      ),
    ).toEqual({
      rawInput:
        '(Я: Я начинаю доверять Максу.)\nЯ отвожу взгляд.\n(Я: Но все еще жду подвоха.)',
      playerAction: 'Я отвожу взгляд.',
      playerSelfReport: 'Я начинаю доверять Максу.\nНо все еще жду подвоха.',
      oocDirective: '',
    });
  });

  it('removes player self-report blocks from player action', () => {
    const split = splitStoryAgenticInput('Я смотрю на Макса. (Я: Я верю ему.)');

    expect(split.playerAction).toBe('Я смотрю на Макса.');
    expect(split.playerAction).not.toContain('(Я:');
    expect(split.playerSelfReport).toBe('Я верю ему.');
  });
});
