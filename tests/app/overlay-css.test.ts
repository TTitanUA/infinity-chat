import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const commandPaletteCss = readFileSync(
  resolve(process.cwd(), 'src/features/command-palette/CommandPalette.module.css'),
  'utf8',
);
const fileUploadCss = readFileSync(
  resolve(process.cwd(), 'src/features/files/FileUploadOverlay.module.css'),
  'utf8',
);
const healthCss = readFileSync(
  resolve(process.cwd(), 'src/features/health/HealthScreen.module.css'),
  'utf8',
);
const journalCss = readFileSync(
  resolve(process.cwd(), 'src/features/journal/JournalOverlay.module.css'),
  'utf8',
);
const jobsCss = readFileSync(
  resolve(process.cwd(), 'src/features/jobs/BackgroundJobsOverlay.module.css'),
  'utf8',
);
const settingsCss = readFileSync(
  resolve(process.cwd(), 'src/features/settings/SettingsScreen.module.css'),
  'utf8',
);
const chatScreenCss = readFileSync(
  resolve(process.cwd(), 'src/features/chat/ChatScreen.module.css'),
  'utf8',
);
const sharedPrimitivesCss = readFileSync(
  resolve(process.cwd(), 'src/shared/ui/primitives.module.css'),
  'utf8',
);
const tokensCss = readFileSync(resolve(process.cwd(), 'src/shared/theme/tokens.css'), 'utf8');

const modalBackdrops = [
  ['command palette', commandPaletteCss],
  ['file upload', fileUploadCss],
  ['health', healthCss],
  ['journal', journalCss],
  ['background jobs', jobsCss],
] as const;

describe('overlay CSS', () => {
  it('defines a shared top offset token for modal overlays', () => {
    expect(tokensCss).toMatch(/--modal-top-offset:\s*80px;/);
  });

  it('defines the shared modal positioning and surface contract', () => {
    expect(sharedPrimitivesCss).toMatch(/\.modalBackdrop\s*{[^}]*position:\s*fixed;/s);
    expect(sharedPrimitivesCss).toMatch(/\.modalBackdrop\s*{[^}]*place-items:\s*start center;/s);
    expect(sharedPrimitivesCss).toMatch(
      /\.modalBackdrop\s*{[^}]*padding:\s*var\(--modal-top-offset\)\s+24px\s+24px;/s,
    );
    expect(sharedPrimitivesCss).toMatch(
      /\.modalBackdrop\s*{[^}]*background:\s*color-mix\(in srgb,\s*var\(--color-app-bg\)[^;]*;/s,
    );
    expect(sharedPrimitivesCss).toMatch(/\.modalDialog\s*{[^}]*border:\s*1px solid var\(--color-border\);/s);
    expect(sharedPrimitivesCss).toMatch(/\.modalDialog\s*{[^}]*border-radius:\s*var\(--radius-md\);/s);
    expect(sharedPrimitivesCss).toMatch(
      /\.modalDialog\s*{[^}]*width:\s*min\(720px,\s*calc\(100vw - 48px\)\);/s,
    );
    expect(sharedPrimitivesCss).toMatch(/\.modalDialog\s*{[^}]*max-height:\s*min\(/s);
    expect(sharedPrimitivesCss).toMatch(/\.modalDialog\s*{[^}]*background:\s*var\(--color-surface\);/s);
    expect(sharedPrimitivesCss).toMatch(/\.modalDialog\s*{[^}]*box-shadow:\s*var\(--shadow-window\);/s);
    expect(sharedPrimitivesCss).toMatch(
      /\.modalDialog\s*{[^}]*grid-template-rows:\s*auto minmax\(0,\s*1fr\) auto;/s,
    );
    expect(sharedPrimitivesCss).toMatch(/\.modalBody\s*{[^}]*min-height:\s*0;/s);
    expect(sharedPrimitivesCss).toMatch(/\.modalBody\s*{[^}]*overflow-y:\s*auto;/s);
    expect(sharedPrimitivesCss).toMatch(/\.modalFooter\s*{[^}]*align-items:\s*center;/s);
    expect(sharedPrimitivesCss).toMatch(/\.modalFooter\s*{[^}]*justify-content:\s*flex-end;/s);
    expect(sharedPrimitivesCss).toMatch(/\.modalFooter\s*{[^}]*flex-wrap:\s*wrap;/s);
    expect(sharedPrimitivesCss).toMatch(/\.modalFooter\s*{[^}]*align-self:\s*end;/s);
  });

  it('aligns owned modal backdrops to the shared top offset', () => {
    for (const [name, css] of modalBackdrops) {
      expect(css, `${name} backdrop should align from the top`).toMatch(
        /\.backdrop\s*{[^}]*place-items:\s*start center;/s,
      );
      expect(css, `${name} backdrop should use the shared top offset token`).toMatch(
        /\.backdrop\s*{[^}]*padding:\s*var\(--modal-top-offset\)\s+24px\s+24px;/s,
      );
      expect(css, `${name} backdrop should not be centered`).not.toMatch(
        /\.backdrop\s*{[^}]*place-items:\s*center;/s,
      );
    }
  });

  it('keeps fixed modal surfaces bounded and scrollable in the viewport', () => {
    const fixedModalHeightCap = /max-height:\s*min\([^;]*calc\(100vh - var\(--modal-top-offset\) - 24px\)/s;

    expect(settingsCss).not.toMatch(/position:\s*sticky;\s*left:/);
    expect(commandPaletteCss).toMatch(/\.backdrop\s*{[^}]*position:\s*fixed;/s);
    expect(commandPaletteCss).toMatch(/\.surface\s*{[^}]*max-height:\s*min\(/s);
    expect(commandPaletteCss).toMatch(fixedModalHeightCap);
    expect(healthCss).toMatch(/\.overlaySurface\s*{[^}]*max-height:\s*min\(/s);
    expect(healthCss).toMatch(fixedModalHeightCap);
    expect(jobsCss).toMatch(/\.surface\s*{[^}]*max-height:\s*min\(/s);
    expect(jobsCss).toMatch(fixedModalHeightCap);
    expect(journalCss).toMatch(/\.surface\s*{[^}]*max-height:\s*min\(/s);
    expect(journalCss).toMatch(fixedModalHeightCap);
  });

  it('keeps routed settings out of the modal backdrop contract', () => {
    expect(settingsCss).not.toMatch(/\.backdrop\s*{/);
    expect(settingsCss).toMatch(/\.screen\s*{[^}]*place-items:\s*start center;/s);
    expect(settingsCss).toMatch(/\.screen\s*{[^}]*background:\s*var\(--color-app-bg\);/s);
    expect(settingsCss).toMatch(/\.surface\s*{[^}]*max-height:\s*none;/s);
    expect(settingsCss).toMatch(/\.panel\s*{[^}]*padding:\s*4px;/s);
  });

  it('keeps the add-model wizard stable while suggestions scroll internally', () => {
    expect(settingsCss).toMatch(
      /\.modelWizardSurface\s*{[^}]*height:\s*min\(480px,\s*calc\(100vh - var\(--modal-top-offset\) - 24px\)\);/s,
    );
    expect(settingsCss).toMatch(/\.modelWizardSurface\s*{[^}]*overflow:\s*hidden;/s);
    expect(settingsCss).toMatch(/\.modelWizardBody\s*{[^}]*align-content:\s*start;/s);
    expect(settingsCss).toMatch(
      /\.modelWizardForm\s*{[^}]*grid-template-rows:\s*auto auto minmax\(0,\s*1fr\);/s,
    );
    expect(settingsCss).toMatch(/\.modelWizardForm\s+\.modelWizardActions\s*{[^}]*align-self:\s*end;/s);
    expect(settingsCss).toMatch(/\.modelWizardActions\s*{[^}]*align-items:\s*center;/s);
    expect(settingsCss).toMatch(/\.modelSuggestionsPanel\s*{[^}]*overflow-y:\s*auto;/s);
    expect(settingsCss).toMatch(/\.modelSuggestionKey\s*{[^}]*text-overflow:\s*ellipsis;/s);
    expect(settingsCss).toMatch(/\.modelSuggestionKey\s*{[^}]*white-space:\s*nowrap;/s);
  });

  it('bounds the absolute file upload overlay against its chat container', () => {
    expect(fileUploadCss).toMatch(/\.backdrop\s*{[^}]*position:\s*absolute;/s);
    expect(fileUploadCss).toMatch(
      /\.surface\s*{[^}]*max-height:\s*min\(700px,\s*100%\);/s,
    );
    expect(fileUploadCss).not.toMatch(
      /\.surface\s*{[^}]*max-height:\s*min\(700px,\s*calc\(100% - var\(--modal-top-offset\) - 24px\)\);/s,
    );
    expect(fileUploadCss).not.toMatch(
      /\.surface\s*{[^}]*max-height:\s*min\(700px,\s*calc\(100vh - var\(--modal-top-offset\) - 24px\)\);/s,
    );
  });

  it('aligns the chat search overlay to the shared modal top offset', () => {
    expect(chatScreenCss).toMatch(
      /\.searchOverlayBackdrop\s*{[^}]*place-items:\s*start center;/s,
    );
    expect(chatScreenCss).toMatch(
      /\.searchOverlayBackdrop\s*{[^}]*padding:\s*var\(--modal-top-offset\)\s+24px\s+24px;/s,
    );
    expect(chatScreenCss).toMatch(
      /\.searchOverlaySurface\s*{[^}]*max-height:\s*min\(680px,\s*calc\(100vh - var\(--modal-top-offset\) - 24px\)\);/s,
    );
  });
});
