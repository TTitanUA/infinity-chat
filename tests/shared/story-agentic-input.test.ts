import { describe, expect, it } from 'vitest';
import { splitStoryAgenticInput } from '@shared/story-agentic-input';

describe('story agentic input split', () => {
  it('keeps plain text as player action', () => {
    expect(splitStoryAgenticInput('Я ставлю чашку на стол.')).toEqual({
      rawInput: 'Я ставлю чашку на стол.',
      playerAction: 'Я ставлю чашку на стол.',
      playerSelfReport: '',
      oocDirective: '',
      privateAsides: [],
    });
  });

  it('extracts a pure OOC directive', () => {
    expect(splitStoryAgenticInput('(OOC: Сделай сцену тише.)')).toEqual({
      rawInput: '(OOC: Сделай сцену тише.)',
      playerAction: '',
      playerSelfReport: '',
      oocDirective: 'Сделай сцену тише.',
      privateAsides: [],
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
      privateAsides: [],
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
      privateAsides: [],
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
      privateAsides: [],
    });
  });

  it('extracts a pure player self-report without visible action or OOC', () => {
    expect(splitStoryAgenticInput('(Я: Я боюсь, но не показываю этого.)')).toEqual({
      rawInput: '(Я: Я боюсь, но не показываю этого.)',
      playerAction: '',
      playerSelfReport: 'Я боюсь, но не показываю этого.',
      oocDirective: '',
      privateAsides: [],
    });
  });

  it('merges multiple player self-report blocks in order', () => {
    expect(
      splitStoryAgenticInput(
        '(Я: Я начинаю доверять Максу.)\nЯ отвожу взгляд.\n(Я: Но все еще жду подвоха.)',
      ),
    ).toEqual({
      rawInput: '(Я: Я начинаю доверять Максу.)\nЯ отвожу взгляд.\n(Я: Но все еще жду подвоха.)',
      playerAction: 'Я отвожу взгляд.',
      playerSelfReport: 'Я начинаю доверять Максу.\nНо все еще жду подвоха.',
      oocDirective: '',
      privateAsides: [],
    });
  });

  it('removes player self-report blocks from player action', () => {
    const split = splitStoryAgenticInput('Я смотрю на Макса. (Я: Я верю ему.)');

    expect(split.playerAction).toBe('Я смотрю на Макса.');
    expect(split.playerAction).not.toContain('(Я:');
    expect(split.playerSelfReport).toBe('Я верю ему.');
  });

  it('extracts a single private aside addressed to a named character', () => {
    const split = splitStoryAgenticInput(
      'Марк отводит Эльзу к окну. (Приватно Эльза: Ольга сказала, что маяк тушили вручную — я тебе верю.)',
    );

    expect(split.playerAction).toBe('Марк отводит Эльзу к окну.');
    expect(split.playerAction).not.toContain('Приватно');
    expect(split.privateAsides).toEqual([
      { addressee: 'Эльза', text: 'Ольга сказала, что маяк тушили вручную — я тебе верю.' },
    ]);
  });

  it('extracts multiple private asides in order', () => {
    const split = splitStoryAgenticInput(
      '(Приватно Эльза: Не говори Максу.)\nЯ киваю всем.\n(Приватно Макс: На самом деле я тебе не доверяю.)',
    );

    expect(split.playerAction).toBe('Я киваю всем.');
    expect(split.privateAsides).toEqual([
      { addressee: 'Эльза', text: 'Не говори Максу.' },
      { addressee: 'Макс', text: 'На самом деле я тебе не доверяю.' },
    ]);
  });

  it('coexists with (OOC:) and (Я:) channels in the same input', () => {
    const split = splitStoryAgenticInput(
      'Я вхожу в комнату.\n(Я: Мне страшно.)\n(OOC: ускорь сцену)\n(Приватно Эльза: маяк тушили вручную)',
    );

    expect(split.playerAction).toBe('Я вхожу в комнату.');
    expect(split.playerSelfReport).toBe('Мне страшно.');
    expect(split.oocDirective).toBe('ускорь сцену');
    expect(split.privateAsides).toEqual([{ addressee: 'Эльза', text: 'маяк тушили вручную' }]);
  });
});
