import { describe, expect, it } from 'vitest';
import { stripAssistantToolCallJson } from '@features/story/story-assistant-tool-prose';

// Распознаём как tool-call любой JSON-объект с tool === 'scene.propose_patch'.
const isTool = (candidate: string): boolean => {
  try {
    const parsed = JSON.parse(candidate) as { readonly tool?: unknown };

    return parsed?.tool === 'scene.propose_patch';
  } catch {
    return false;
  }
};

const toolJson = JSON.stringify({ summary: 'Правки', tool: 'scene.propose_patch' });

describe('stripAssistantToolCallJson', () => {
  it('keeps prose and removes a raw JSON tool-call', () => {
    expect(stripAssistantToolCallJson(`Привет! Вот реплика.\n\n${toolJson}`, isTool)).toBe(
      'Привет! Вот реплика.',
    );
  });

  it('keeps prose and removes a fenced ```json tool-call block', () => {
    const content = `Реплика в роли.\n\n\`\`\`json\n${toolJson}\n\`\`\``;

    expect(stripAssistantToolCallJson(content, isTool)).toBe('Реплика в роли.');
  });

  it('preserves prose on both sides of the tool-call', () => {
    expect(stripAssistantToolCallJson(`До.\n\n${toolJson}\n\nПосле.`, isTool)).toBe('До.\n\nПосле.');
  });

  it('returns an empty string when the message is only the tool-call', () => {
    expect(stripAssistantToolCallJson(toolJson, isTool)).toBe('');
  });

  it('leaves content untouched when no tool-call is recognized', () => {
    const plain = 'Просто текст без правок { с фигурной скобкой }.';

    expect(stripAssistantToolCallJson(plain, isTool)).toBe(plain);
  });
});
