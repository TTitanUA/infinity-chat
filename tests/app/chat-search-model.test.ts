import { describe, expect, it } from 'vitest';
import { splitSearchSnippet } from '@features/chat/chat-search-model';

describe('chat search model', () => {
  it('splits snippets with FTS hit markers into safe text parts', () => {
    expect(splitSearchSnippet('До \u0002луна\u0003 после')).toEqual([
      { text: 'До ', hit: false },
      { text: 'луна', hit: true },
      { text: ' после', hit: false },
    ]);
  });

  it('treats broken marker text as plain text', () => {
    expect(splitSearchSnippet('До \u0002луна')).toEqual([{ text: 'До луна', hit: false }]);
  });
});
