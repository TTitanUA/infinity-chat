import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const storyProjectHubCss = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/story/StoryProjectHub.module.css'),
  'utf8',
);
const storyProjectHubCanvasCss = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/story/story-project-hub-canvas.module.css'),
  'utf8',
);
const storyProjectHubExtractionDialogsCss = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/story/story-project-hub-extraction-dialogs.module.css'),
  'utf8',
);
const storyProjectHubFlowRenderersCss = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/story/story-project-hub-flow-renderers.module.css'),
  'utf8',
);
const storyProjectHubSidebarsCss = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/story/story-project-hub-sidebars.module.css'),
  'utf8',
);
const storyProjectHubTemplateScreenCss = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/story/story-project-hub-template-screen.module.css'),
  'utf8',
);

function readCssRule(css: string, selector: string): string {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  return css.match(new RegExp(`${escapedSelector}\\s*{(?<body>[^}]*)}`, 's'))?.groups?.body ?? '';
}

describe('Story Project Hub CSS', () => {
  it('keeps canvas and React Flow renderer styles beside their owner modules', () => {
    const canvasHubRule = readCssRule(storyProjectHubCss, '.canvasHub');
    const mapCanvasRule = readCssRule(storyProjectHubCanvasCss, '.mapCanvas');
    const canvasTitleRule = readCssRule(storyProjectHubCanvasCss, '.canvasTitle');
    const flowControlsRule = readCssRule(storyProjectHubCanvasCss, '.flowControls');
    const mapNodeRule = readCssRule(storyProjectHubFlowRenderersCss, '.mapNode');
    const flowEdgeRule = readCssRule(storyProjectHubFlowRenderersCss, '.flowEdge');

    expect(canvasHubRule).toMatch(
      /(?:^|\n)\s*min-height:\s*calc\(100vh - var\(--top-bar-height\)\);/,
    );
    expect(storyProjectHubCss).not.toMatch(
      /^\.(?:mapCanvas|canvasHeader|mapNode|mapGroup|flowEdge|hub|header|controlPanel|controlTile)\b/m,
    );
    expect(mapCanvasRule).toMatch(/(?:^|\n)\s*position:\s*relative;/);
    expect(canvasTitleRule).toMatch(/(?:^|\n)\s*box-shadow:\s*var\(--shadow-soft\);/);
    expect(flowControlsRule).toMatch(/(?:^|\n)\s*display:\s*grid;/);
    expect(mapNodeRule).toMatch(/(?:^|\n)\s*width:\s*230px;/);
    expect(flowEdgeRule).toMatch(
      /(?:^|\n)\s*stroke:\s*color-mix\(in srgb,\s*var\(--color-accent\) 54%,\s*transparent\);/,
    );
  });

  it('keeps template selection in a centered workspace while the story canvas stays full bleed', () => {
    const canvasHubRule = readCssRule(storyProjectHubCss, '.canvasHub');
    const templateScreenRule = readCssRule(storyProjectHubTemplateScreenCss, '.templateScreen');
    const templatePickerRule = readCssRule(storyProjectHubTemplateScreenCss, '.templatePicker');

    expect(canvasHubRule).toMatch(/(?:^|\n)\s*width:\s*100%;/);
    expect(templateScreenRule).toMatch(
      /(?:^|\n)\s*width:\s*min\(var\(--screen-width\),\s*calc\(100vw - 40px\)\);/,
    );
    expect(templateScreenRule).toMatch(/(?:^|\n)\s*margin:\s*0 auto;/);
    expect(templateScreenRule).toMatch(/(?:^|\n)\s*padding:\s*84px 0 48px;/);
    expect(templatePickerRule).toMatch(/(?:^|\n)\s*box-shadow:\s*var\(--shadow-soft\);/);
  });

  it('keeps extraction dialog styles beside the extraction dialog component', () => {
    const dialogRule = readCssRule(storyProjectHubExtractionDialogsCss, '.extractionDialog');
    const listRule = readCssRule(storyProjectHubExtractionDialogsCss, '.extractionList');
    const choiceHoverRule = readCssRule(
      storyProjectHubExtractionDialogsCss,
      '.extractionChoice:hover',
    );

    expect(dialogRule).toMatch(/(?:^|\n)\s*width:\s*min\(760px,\s*calc\(100vw - 36px\)\);/);
    expect(listRule).toMatch(/(?:^|\n)\s*max-height:\s*min\(52vh,\s*520px\);/);
    expect(listRule).toMatch(/(?:^|\n)\s*overflow-y:\s*auto;/);
    expect(choiceHoverRule).toMatch(
      /(?:^|\n)\s*border-color:\s*color-mix\(in srgb,\s*var\(--color-accent\) 45%,\s*var\(--color-border\)\);/,
    );
    expect(choiceHoverRule).toMatch(
      /(?:^|\n)\s*background:\s*color-mix\(in srgb,\s*var\(--color-accent\) 9%,\s*var\(--color-surface\)\);/,
    );
  });

  it('keeps sidebar and audit dialog styles beside the hub sidebar components', () => {
    const inspectorRule = readCssRule(storyProjectHubSidebarsCss, '.nodeInspector');
    const tabsRule = readCssRule(storyProjectHubSidebarsCss, '.inspectorTabs');
    const relationToolRule = readCssRule(storyProjectHubSidebarsCss, '.relationToolItem');
    const dialogErrorRule = readCssRule(storyProjectHubSidebarsCss, '.dialogError');
    const auditResultRule = readCssRule(storyProjectHubSidebarsCss, '.auditResult');

    expect(inspectorRule).toMatch(/(?:^|\n)\s*position:\s*fixed;/);
    expect(inspectorRule).toMatch(
      /(?:^|\n)\s*width:\s*var\(--memory-drawer-width,\s*clamp\(420px,\s*28vw,\s*560px\)\);/,
    );
    expect(tabsRule).toMatch(
      /(?:^|\n)\s*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/,
    );
    expect(relationToolRule).toMatch(
      /(?:^|\n)\s*grid-template-columns:\s*minmax\(0,\s*1fr\) auto;/,
    );
    expect(dialogErrorRule).toMatch(
      /(?:^|\n)\s*border:\s*1px solid color-mix\(in srgb,\s*var\(--color-danger\) 45%,\s*var\(--color-border\)\);/,
    );
    expect(auditResultRule).toMatch(/(?:^|\n)\s*display:\s*grid;/);
  });
});
