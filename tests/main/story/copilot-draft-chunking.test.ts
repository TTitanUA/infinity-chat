// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { chunkDraftMarkdown } from '@main/story/copilot-operations/draft-chunking';

describe('chunkDraftMarkdown', () => {
  it('returns no chunks for an empty or whitespace-only draft', () => {
    expect(chunkDraftMarkdown('   \n\n  ', { maxChars: 100 })).toEqual({ chunks: [], totalChunks: 0 });
  });

  it('returns a single trimmed chunk when the draft fits the budget', () => {
    const result = chunkDraftMarkdown('  Короткий черновик.  ', { maxChars: 100 });

    expect(result).toEqual({ chunks: ['Короткий черновик.'], totalChunks: 1 });
  });

  it('packs whole sections into chunks that each stay within the budget', () => {
    const draft = [
      '# Заголовок',
      'Преамбула проекта.',
      '',
      '## Альфа',
      'Тело секции альфа.',
      '',
      '## Бета',
      'Тело секции бета.',
      '',
      '## Гамма',
      'Тело секции гамма.',
    ].join('\n');

    const { chunks, totalChunks } = chunkDraftMarkdown(draft, { maxChars: 45 });

    expect(chunks.length).toBeGreaterThan(1);
    expect(totalChunks).toBe(chunks.length); // без капа
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(45);
    }
    // Все заголовки секций сохранены при разбиении (ничего не потеряно).
    const joined = chunks.join('\n');
    for (const heading of ['# Заголовок', '## Альфа', '## Бета', '## Гамма']) {
      expect(joined).toContain(heading);
    }
  });

  it('splits on heading boundaries, never mid-section', () => {
    const draft = ['## Первая\nтело один', '## Вторая\nтело два'].join('\n\n');
    // Обе секции по отдельности < бюджета, но вместе > бюджета → ровно 2 куска по границе заголовка.
    const { chunks } = chunkDraftMarkdown(draft, { maxChars: 20 });

    expect(chunks).toEqual(['## Первая\nтело один', '## Вторая\nтело два']);
  });

  it('hard-splits a single oversized section with overlap between pieces', () => {
    const body = 'abcdefghijklmnopqrstuvwxyz0123456789'.repeat(4); // 144 символа
    const section = `## Большая\n${body}`;

    const { chunks, totalChunks } = chunkDraftMarkdown(section, { maxChars: 40 });

    expect(chunks.length).toBeGreaterThan(1);
    expect(totalChunks).toBe(chunks.length);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(40);
    }
    // Нахлёст: конец первого куска встречается в начале второго (сущность на стыке не выпадает).
    const overlapTail = chunks[0]!.slice(-8);
    expect(chunks[1]!.startsWith(overlapTail) || chunks[1]!.includes(overlapTail)).toBe(true);
  });

  it('caps the number of chunks and reports the pre-cap total', () => {
    const draft = Array.from({ length: 10 }, (_, index) => `## Секция ${index}\nтело ${index}`).join(
      '\n\n',
    );
    // Крошечный бюджет → каждая секция сама по себе кусок (10), кап 3 оставляет первые 3.
    const { chunks, totalChunks } = chunkDraftMarkdown(draft, { maxChars: 20, maxChunks: 3 });

    expect(chunks).toHaveLength(3);
    expect(totalChunks).toBe(10);
  });
});
