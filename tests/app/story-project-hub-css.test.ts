import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const storyProjectHubCss = readFileSync(
  resolve(process.cwd(), 'src/features/story/StoryProjectHub.module.css'),
  'utf8',
);

function readCssRule(selector: string): string {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  return (
    storyProjectHubCss.match(new RegExp(`${escapedSelector}\\s*{(?<body>[^}]*)}`, 's'))?.groups
      ?.body ?? ''
  );
}

describe('Story Project Hub CSS', () => {
  it('keeps template selection in a centered workspace while the story canvas stays full bleed', () => {
    const canvasHubRule = readCssRule('.canvasHub');
    const templateScreenRule = readCssRule('.templateScreen');
    const templatePickerRule = readCssRule('.templatePicker');

    expect(canvasHubRule).toMatch(/(?:^|\n)\s*width:\s*100%;/);
    expect(templateScreenRule).toMatch(
      /(?:^|\n)\s*width:\s*min\(var\(--screen-width\),\s*calc\(100vw - 40px\)\);/,
    );
    expect(templateScreenRule).toMatch(/(?:^|\n)\s*margin:\s*0 auto;/);
    expect(templateScreenRule).toMatch(/(?:^|\n)\s*padding:\s*84px 0 48px;/);
    expect(templatePickerRule).toMatch(/(?:^|\n)\s*box-shadow:\s*var\(--shadow-soft\);/);
  });
});
