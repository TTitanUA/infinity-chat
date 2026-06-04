import { describe, expect, it } from 'vitest';
import { splitStoryAgenticInput } from '@shared/story-agentic-input';

describe('story agentic input split', () => {
  it('keeps plain text as player action', () => {
    expect(splitStoryAgenticInput('Я ставлю чашку на стол.')).toEqual({
      rawInput: 'Я ставлю чашку на стол.',
      playerAction: 'Я ставлю чашку на стол.',
      oocDirective: '',
    });
  });

  it('extracts a pure OOC directive', () => {
    expect(splitStoryAgenticInput('(OOC: Сделай сцену тише.)')).toEqual({
      rawInput: '(OOC: Сделай сцену тише.)',
      playerAction: '',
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
      oocDirective: 'Удержать паузу.\nМакс не должен прямо признаться.',
    });
  });
});
