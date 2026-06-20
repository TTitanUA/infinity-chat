import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const storyProfileFieldsCss = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/story/StoryProfileFieldsScreen.module.css'),
  'utf8',
);

function readCssRule(css: string, selector: string): string {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  return css.match(new RegExp(`${escapedSelector}\\s*{(?<body>[^}]*)}`, 's'))?.groups?.body ?? '';
}

describe('Story profile fields CSS', () => {
  it('keeps form checkbox labels textual while field cards use icon-only toggles', () => {
    const formToggleRule = readCssRule(storyProfileFieldsCss, '.toggle');
    const fieldCardToggleRule = readCssRule(storyProfileFieldsCss, '.fieldCardToggle');

    expect(formToggleRule).toMatch(/(?:^|\n)\s*display:\s*inline-flex;/);
    expect(formToggleRule).toMatch(/(?:^|\n)\s*gap:\s*8px;/);
    expect(formToggleRule).not.toMatch(/(?:^|\n)\s*width:\s*34px;/);
    expect(formToggleRule).not.toMatch(/(?:^|\n)\s*height:\s*34px;/);

    expect(fieldCardToggleRule).toMatch(/(?:^|\n)\s*justify-content:\s*center;/);
    expect(fieldCardToggleRule).toMatch(/(?:^|\n)\s*width:\s*34px;/);
    expect(fieldCardToggleRule).toMatch(/(?:^|\n)\s*height:\s*34px;/);
  });
});
