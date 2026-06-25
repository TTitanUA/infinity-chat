import { describe, expect, it } from 'vitest';
import {
  applyStoryMention,
  detectStoryMentionQuery,
  filterStoryMentionNames,
} from '@features/story/session/story-scene-mention-model';

describe('story scene mention model', () => {
  it('detects an active @-token ending at the caret', () => {
    expect(detectStoryMentionQuery('привет @Сай', 11)).toEqual({ start: 7, query: 'Сай' });
    expect(detectStoryMentionQuery('@', 1)).toEqual({ start: 0, query: '' });
    // «@» в начале строки и после открывающей кавычки/скобки — валидный триггер.
    expect(detectStoryMentionQuery('(@Мор', 5)).toEqual({ start: 1, query: 'Мор' });
  });

  it('ignores @ that is not a fresh token at the caret', () => {
    // Пробел между «@» и кареткой — токен уже закрыт.
    expect(detectStoryMentionQuery('@Сай ', 5)).toBeNull();
    expect(detectStoryMentionQuery('@Сай Мор', 8)).toBeNull();
    // «@» приклеен к слову (email-подобное) — не меншен.
    expect(detectStoryMentionQuery('email@x', 7)).toBeNull();
    // Нет «@» вовсе.
    expect(detectStoryMentionQuery('просто текст', 12)).toBeNull();
  });

  it('filters names: prefix matches first, then substring, deduped and case-insensitive', () => {
    const names = ['Сайра', 'Морвейн', 'Элидас', 'Айсар', 'сайра'];

    expect(filterStoryMentionNames(names, 'сай')).toEqual(['Сайра']);
    // Подстрока «ай» есть в «Сайра» (по началу нет) и «Айсар» (по началу да) → префиксные первыми.
    expect(filterStoryMentionNames(names, 'ай')).toEqual(['Айсар', 'Сайра']);
    // Пустой запрос отдаёт начало списка (с учётом дедупа по регистру).
    expect(filterStoryMentionNames(names, '')).toEqual([
      'Сайра',
      'Морвейн',
      'Элидас',
      'Айсар',
    ]);
  });

  it('honours the result limit', () => {
    const names = Array.from({ length: 20 }, (_, index) => `Имя${index}`);

    expect(filterStoryMentionNames(names, '', 3)).toEqual(['Имя0', 'Имя1', 'Имя2']);
  });

  it('replaces the @-token with the chosen name plus a trailing space', () => {
    expect(applyStoryMention('привет @Сай', 7, 11, 'Сайра')).toEqual({
      value: 'привет Сайра ',
      caret: 13,
    });
    // Вставка в середину строки сохраняет хвост и не плодит двойной пробел.
    expect(applyStoryMention('я вижу @Мор и стол', 7, 11, 'Морвейн')).toEqual({
      value: 'я вижу Морвейн и стол',
      caret: 14,
    });
  });
});
