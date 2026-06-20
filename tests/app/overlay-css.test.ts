import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const commandPaletteCss = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/command-palette/CommandPalette.module.css'),
  'utf8',
);
const commandPaletteTsx = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/command-palette/CommandPalette.tsx'),
  'utf8',
);
const fileUploadCss = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/files/FileUploadOverlay.module.css'),
  'utf8',
);
const fileUploadTsx = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/files/FileUploadOverlay.tsx'),
  'utf8',
);
const healthCss = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/health/HealthScreen.module.css'),
  'utf8',
);
const healthTsx = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/health/HealthOverlay.tsx'),
  'utf8',
);
const journalCss = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/journal/JournalOverlay.module.css'),
  'utf8',
);
const journalTsx = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/journal/JournalOverlay.tsx'),
  'utf8',
);
const jobsCss = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/jobs/BackgroundJobsOverlay.module.css'),
  'utf8',
);
const jobsTsx = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/jobs/BackgroundJobsOverlay.tsx'),
  'utf8',
);
const memoryCss = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/memory/MemoryReviewOverlay.module.css'),
  'utf8',
);
const memoryTsx = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/memory/MemoryReviewDrawer.tsx'),
  'utf8',
);
const settingsCss = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/settings/SettingsScreen.module.css'),
  'utf8',
);
const modelAddWizardTsx = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/settings/ModelAddWizard.tsx'),
  'utf8',
);
const chatScreenCss = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/chat/ChatScreen.module.css'),
  'utf8',
);
const chatSearchTsx = readFileSync(
  resolve(process.cwd(), 'packages/web/src/features/chat/ChatSearchOverlay.tsx'),
  'utf8',
);
const sharedPrimitivesCss = readFileSync(
  resolve(process.cwd(), 'packages/shared/src/ui/primitives.module.css'),
  'utf8',
);
const tokensCss = readFileSync(
  resolve(process.cwd(), 'packages/shared/src/theme/tokens.css'),
  'utf8',
);

const migratedModalFeatureCss = [
  ['command palette', commandPaletteCss],
  ['journal', journalCss],
  ['health', healthCss],
  ['background jobs', jobsCss],
  ['memory review', memoryCss],
] as const;

const migratedModalFeatureTsx = [
  ['command palette', commandPaletteTsx],
  ['file upload', fileUploadTsx],
  ['journal', journalTsx],
  ['chat search', chatSearchTsx],
  ['health', healthTsx],
  ['background jobs', jobsTsx],
  ['memory review', memoryTsx],
  ['model add wizard', modelAddWizardTsx],
] as const;

describe('overlay CSS', () => {
  it('defines a shared top offset token for modal overlays', () => {
    expect(tokensCss).toMatch(/--modal-top-offset:\s*80px;/);
  });

  it('defines the shared modal positioning and surface contract', () => {
    expect(sharedPrimitivesCss).toMatch(/\.modalBackdrop\s*{[^}]*position:\s*fixed;/s);
    expect(sharedPrimitivesCss).toMatch(/\.modalBackdrop\s*{[^}]*z-index:\s*70;/s);
    expect(sharedPrimitivesCss).toMatch(/\.modalBackdrop\s*{[^}]*place-items:\s*start center;/s);
    expect(sharedPrimitivesCss).toMatch(
      /\.modalBackdrop\s*{[^}]*padding:\s*var\(--modal-top-offset\)\s+24px\s+24px;/s,
    );
    expect(sharedPrimitivesCss).toMatch(
      /\.modalBackdrop\s*{[^}]*background:\s*color-mix\(in srgb,\s*var\(--color-app-bg\)[^;]*;/s,
    );
    expect(sharedPrimitivesCss).toMatch(
      /\.modalDialog\s*{[^}]*border:\s*1px solid var\(--color-border\);/s,
    );
    expect(sharedPrimitivesCss).toMatch(
      /\.modalDialog\s*{[^}]*border-radius:\s*var\(--radius-md\);/s,
    );
    expect(sharedPrimitivesCss).toMatch(
      /\.modalDialog\s*{[^}]*width:\s*min\(720px,\s*calc\(100vw - 48px\)\);/s,
    );
    expect(sharedPrimitivesCss).toMatch(/\.modalDialog\s*{[^}]*max-height:\s*min\(/s);
    expect(sharedPrimitivesCss).toMatch(
      /\.modalDialog\s*{[^}]*background:\s*var\(--color-surface\);/s,
    );
    expect(sharedPrimitivesCss).toMatch(
      /\.modalDialog\s*{[^}]*box-shadow:\s*var\(--shadow-window\);/s,
    );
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

  it('keeps migrated feature modules out of the shared fixed backdrop contract', () => {
    for (const [name, css] of migratedModalFeatureCss) {
      expect(css, `${name} should not redefine a feature backdrop shell`).not.toMatch(
        /\.(?:backdrop|modelWizardBackdrop)\s*{/,
      );
      expect(css, `${name} should not own fixed modal positioning`).not.toMatch(
        /position:\s*fixed;/,
      );
      expect(css, `${name} should not own modal inset`).not.toMatch(/inset:\s*0;/);
      expect(css, `${name} should not own modal placement`).not.toMatch(
        /place-items:\s*start center;/,
      );
      expect(css, `${name} should not own shared modal top padding`).not.toMatch(
        /padding:\s*var\(--modal-top-offset\)\s+24px\s+24px;/,
      );
    }

    expect(fileUploadCss).toMatch(/\.backdrop\s*{[^}]*position:\s*absolute;/s);
    expect(fileUploadCss).toMatch(/\.backdrop\s*{[^}]*inset:\s*0;/s);
    expect(fileUploadCss).toMatch(/\.backdrop\s*{[^}]*z-index:\s*20;/s);
    expect(fileUploadCss).toMatch(
      /\.backdrop\s*{[^}]*background:\s*color-mix\(in srgb,\s*var\(--color-app-bg\)[^;]*;/s,
    );
    expect(fileUploadCss).not.toMatch(/\.backdrop\s*{[^}]*position:\s*fixed;/s);
    expect(fileUploadCss).not.toMatch(/\.backdrop\s*{[^}]*place-items:\s*start center;/s);
    expect(fileUploadCss).not.toMatch(
      /\.backdrop\s*{[^}]*padding:\s*var\(--modal-top-offset\)\s+24px\s+24px;/s,
    );

    expect(chatScreenCss).toMatch(/\.searchOverlayBackdrop\s*{[^}]*position:\s*absolute;/s);
    expect(chatScreenCss).toMatch(/\.searchOverlayBackdrop\s*{[^}]*inset:\s*0;/s);
    expect(chatScreenCss).toMatch(/\.searchOverlayBackdrop\s*{[^}]*z-index:\s*10;/s);
    expect(chatScreenCss).toMatch(
      /\.searchOverlayBackdrop\s*{[^}]*background:\s*color-mix\(in srgb,\s*var\(--color-app-bg\)[^;]*;/s,
    );
    expect(chatScreenCss).not.toMatch(
      /\.searchOverlayBackdrop\s*{[^}]*place-items:\s*start center;/s,
    );
    expect(chatScreenCss).not.toMatch(
      /\.searchOverlayBackdrop\s*{[^}]*padding:\s*var\(--modal-top-offset\)\s+24px\s+24px;/s,
    );
  });

  it('uses the shared modal primitives for migrated overlays', () => {
    for (const [name, source] of migratedModalFeatureTsx) {
      expect(source, `${name} should use ModalBackdrop`).toMatch(/ModalBackdrop/);
      expect(source, `${name} should use ModalDialog`).toMatch(/ModalDialog/);
      expect(source, `${name} should use ModalHeader`).toMatch(/ModalHeader/);
      expect(source, `${name} should use ModalBody`).toMatch(/ModalBody/);
      expect(source, `${name} should stop using ModalSurface`).not.toMatch(/ModalSurface/);
    }
  });

  it('keeps fixed modal surfaces bounded and scrollable in the viewport', () => {
    const fixedModalHeightCap =
      /max-height:\s*min\([^;]*calc\(100vh - var\(--modal-top-offset\) - 24px\)/s;

    expect(settingsCss).not.toMatch(/position:\s*sticky;\s*left:/);
    expect(commandPaletteCss).toMatch(/\.surface\s*{[^}]*max-height:\s*min\(/s);
    expect(commandPaletteCss).toMatch(fixedModalHeightCap);
    expect(commandPaletteCss).toMatch(
      /\.body\s*{[^}]*grid-template-rows:\s*auto auto auto minmax\(0,\s*1fr\);/s,
    );
    expect(commandPaletteCss).toMatch(/\.scrollRegion\s*{[^}]*grid-row:\s*4;/s);
    expect(commandPaletteCss).toMatch(/\.scrollRegion\s*{[^}]*min-height:\s*0;/s);
    expect(healthCss).toMatch(/\.overlaySurface\s*{[^}]*max-height:\s*min\(/s);
    expect(healthCss).toMatch(fixedModalHeightCap);
    expect(jobsCss).toMatch(/\.surface\s*{[^}]*max-height:\s*min\(/s);
    expect(jobsCss).toMatch(fixedModalHeightCap);
    expect(journalCss).toMatch(/\.surface\s*{[^}]*max-height:\s*min\(/s);
    expect(journalCss).toMatch(fixedModalHeightCap);
    expect(journalCss).toMatch(
      /\.body\s*{[^}]*grid-template-rows:\s*auto auto minmax\(0,\s*1fr\);/s,
    );
    expect(journalCss).toMatch(/\.scrollRegion\s*{[^}]*grid-row:\s*3;/s);
    expect(journalCss).toMatch(/\.scrollRegion\s*{[^}]*min-height:\s*0;/s);
    expect(fileUploadCss).toMatch(
      /\.body\s*{[^}]*grid-template-rows:\s*auto auto auto minmax\(0,\s*1fr\);/s,
    );
    expect(fileUploadCss).toMatch(/\.scrollRegion\s*{[^}]*grid-row:\s*4;/s);
    expect(fileUploadCss).toMatch(/\.scrollRegion\s*{[^}]*min-height:\s*0;/s);
  });

  it('keeps routed settings out of the modal backdrop contract', () => {
    expect(settingsCss).not.toMatch(/\.backdrop\s*{/);
    expect(settingsCss).toMatch(/\.screen\s*{[^}]*place-items:\s*start center;/s);
    expect(settingsCss).toMatch(/\.screen\s*{[^}]*background:\s*var\(--color-app-bg\);/s);
    expect(settingsCss).toMatch(/\.surface\s*{[^}]*max-height:\s*none;/s);
    expect(settingsCss).toMatch(/\.panel\s*{[^}]*padding:\s*4px;/s);
  });

  it('keeps the models tab provider selector and type description spacing stable', () => {
    expect(settingsCss).toMatch(/\.modelToolbar\s*{[^}]*align-items:\s*flex-end;/s);
    expect(settingsCss).toMatch(/\.modelToolbar\s*{[^}]*justify-content:\s*space-between;/s);
    expect(settingsCss).toMatch(/\.modelToolbar\s*{[^}]*width:\s*100%;/s);
    expect(settingsCss).toMatch(/\.modelTypeSection\s*{[^}]*margin-bottom:\s*18px;/s);
  });

  it('keeps the add-model wizard stable while suggestions scroll internally', () => {
    expect(settingsCss).toMatch(
      /\.modelWizardDialog\s*{[^}]*width:\s*min\(720px,\s*calc\(100vw - 48px\)\);/s,
    );
    expect(settingsCss).toMatch(
      /\.modelWizardDialog\s*{[^}]*height:\s*min\(480px,\s*calc\(100vh - var\(--modal-top-offset\) - 24px\)\);/s,
    );
    expect(settingsCss).toMatch(/\.modelWizardDialog\s*{[^}]*overflow:\s*hidden;/s);
    expect(settingsCss).not.toMatch(/\.modelWizardBackdrop\s*{/);
    expect(settingsCss).not.toMatch(/\.modelWizardHeader\s*{/);
    expect(settingsCss).toMatch(/\.modelWizardBody\s*{[^}]*align-content:\s*start;/s);
    expect(settingsCss).toMatch(/\.modelWizardForm\s*{[^}]*display:\s*contents;/s);
    expect(settingsCss).toMatch(/\.modelWizardFooter\s*{[^}]*align-self:\s*end;/s);
    expect(settingsCss).not.toMatch(/\.modelWizardActions\s*{/);
    expect(settingsCss).toMatch(/\.modelSuggestionsPanel\s*{[^}]*overflow-y:\s*auto;/s);
    expect(settingsCss).not.toMatch(/\.modelSuggestionsPanel\s*{[^}]*display:\s*grid;/s);
    expect(settingsCss).not.toMatch(/\.modelSuggestions\s*{[^}]*display:\s*grid;/s);
    expect(settingsCss).toMatch(/\.modelSuggestions li \+ li\s*{[^}]*margin-top:\s*2px;/s);
    expect(settingsCss).toMatch(/\.modelSuggestionKey\s*{[^}]*text-overflow:\s*ellipsis;/s);
    expect(settingsCss).toMatch(/\.modelSuggestionKey\s*{[^}]*white-space:\s*nowrap;/s);
  });

  it('bounds the absolute file upload overlay against its chat container', () => {
    expect(fileUploadCss).toMatch(/\.backdrop\s*{[^}]*position:\s*absolute;/s);
    expect(fileUploadCss).toMatch(/\.surface\s*{[^}]*max-height:\s*min\(700px,\s*100%\);/s);
    expect(fileUploadCss).not.toMatch(
      /\.surface\s*{[^}]*max-height:\s*min\(700px,\s*calc\(100% - var\(--modal-top-offset\) - 24px\)\);/s,
    );
    expect(fileUploadCss).not.toMatch(
      /\.surface\s*{[^}]*max-height:\s*min\(700px,\s*calc\(100vh - var\(--modal-top-offset\) - 24px\)\);/s,
    );
  });

  it('aligns the chat search overlay to the shared modal top offset', () => {
    expect(chatScreenCss).toMatch(
      /\.searchOverlaySurface\s*{[^}]*max-height:\s*min\(680px,\s*100%\);/s,
    );
    expect(chatScreenCss).not.toMatch(
      /\.searchOverlaySurface\s*{[^}]*max-height:\s*min\(680px,\s*calc\(100vh - var\(--modal-top-offset\) - 24px\)\);/s,
    );
    expect(chatScreenCss).toMatch(
      /\.searchOverlayBody\s*{[^}]*grid-template-rows:\s*auto auto minmax\(0,\s*1fr\);/s,
    );
    expect(chatScreenCss).toMatch(/\.searchResultsRegion\s*{[^}]*grid-row:\s*3;/s);
    expect(chatScreenCss).toMatch(/\.searchResultsRegion\s*{[^}]*min-height:\s*0;/s);
  });

  it('keeps chat session control dimensions stable', () => {
    expect(chatScreenCss).toMatch(/\.composerModelButton\s*{[^}]*max-width:\s*220px;/s);
    expect(chatScreenCss).toMatch(/\.contextIndicatorButton\s*{[^}]*width:\s*36px;/s);
    expect(chatScreenCss).toMatch(/\.contextIndicatorButton\s*{[^}]*height:\s*36px;/s);
    expect(chatScreenCss).toMatch(/\.rollbackBanner\s*{[^}]*display:\s*flex;/s);
    expect(chatScreenCss).not.toMatch(/letter-spacing:\s*-/);
  });

  it('defines compact context debug sections for tokenizer accounting details', () => {
    const debugRowsDdRule =
      chatScreenCss.match(/\.contextDebugRows dd\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const debugHeaderTitleRule =
      chatScreenCss.match(/\.contextDebugHeader h3\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const debugFlexRowsRule =
      chatScreenCss.match(
        /\.contextDebugSegmentHeader,\s*\.contextDebugSegmentMeta,\s*\.contextDebugDecisionList li\s*{(?<body>[^}]*)}/s,
      )?.groups?.body ?? '';
    const debugMetaSpanRule =
      chatScreenCss.match(
        /\.contextDebugSegmentMeta span,\s*\.contextDebugDecisionList span\s*{(?<body>[^}]*)}/s,
      )?.groups?.body ?? '';

    expect(chatScreenCss).toMatch(/\.contextDebugSection\s*{/);
    expect(chatScreenCss).toMatch(/\.contextDebugHeader\s*{/);
    expect(chatScreenCss).toMatch(/\.contextDebugRows\s*{/);
    expect(chatScreenCss).toMatch(/\.contextDebugDecisionList\s*{/);
    expect(debugRowsDdRule).toMatch(/(?:^|\n)\s*min-width:\s*0;/);
    expect(debugRowsDdRule).toMatch(/(?:^|\n)\s*overflow-wrap:\s*anywhere;/);
    expect(debugHeaderTitleRule).toMatch(/(?:^|\n)\s*min-width:\s*0;/);
    expect(debugHeaderTitleRule).toMatch(/(?:^|\n)\s*overflow-wrap:\s*anywhere;/);
    expect(debugFlexRowsRule).toMatch(/(?:^|\n)\s*display:\s*flex;/);
    expect(debugFlexRowsRule).toMatch(/(?:^|\n)\s*flex-wrap:\s*wrap;/);
    expect(debugFlexRowsRule).toMatch(/(?:^|\n)\s*min-width:\s*0;/);
    expect(debugMetaSpanRule).toMatch(/(?:^|\n)\s*min-width:\s*0;/);
    expect(debugMetaSpanRule).toMatch(/(?:^|\n)\s*overflow-wrap:\s*anywhere;/);
  });

  it('lets the composer model control shrink inside narrow action rows', () => {
    const composerSurfaceRule =
      chatScreenCss.match(/\.composerSurface\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const composerTrailingActionsRule =
      chatScreenCss.match(/\.composerTrailingActions\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const composerModelButtonRule =
      chatScreenCss.match(/\.composerModelButton\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const composerModelButtonTextRule =
      chatScreenCss.match(/\.composerModelButton span\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';

    expect(composerSurfaceRule).toMatch(
      /grid-template-columns:\s*minmax\(0,\s*1fr\)\s+minmax\(0,\s*auto\);/,
    );
    expect(composerTrailingActionsRule).toMatch(/(?:^|\n)\s*min-width:\s*0;/);
    expect(composerTrailingActionsRule).toMatch(/(?:^|\n)\s*max-width:\s*100%;/);
    expect(composerTrailingActionsRule).toMatch(/(?:^|\n)\s*flex-wrap:\s*wrap;/);
    expect(composerModelButtonRule).toMatch(/(?:^|\n)\s*flex:\s*1 1 0;/);
    expect(composerModelButtonRule).toMatch(/(?:^|\n)\s*min-width:\s*0;/);
    expect(composerModelButtonTextRule).toMatch(/(?:^|\n)\s*text-overflow:\s*ellipsis;/);
    expect(composerModelButtonTextRule).toMatch(/(?:^|\n)\s*white-space:\s*nowrap;/);
  });

  it('uses a large scroll-styled modal for editing chat messages', () => {
    const messageEditorDialogRule =
      chatScreenCss.match(/\.messageEditorDialog\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const messageEditorBodyRule =
      chatScreenCss.match(/\.messageEditorBody\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const messageEditorFieldRule =
      chatScreenCss.match(/\.messageEditorField\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const messageEditorTextareaRule =
      chatScreenCss.match(/\.messageEditorTextarea\s*{(?<body>[^}]*)}/s)?.groups?.body ?? '';
    const textareaThumbRule =
      chatScreenCss.match(/\.messageEditorTextarea::-webkit-scrollbar-thumb\s*{(?<body>[^}]*)}/s)
        ?.groups?.body ?? '';

    expect(messageEditorDialogRule).toMatch(/width:\s*min\(1040px,\s*calc\(100vw - 96px\)\);/);
    expect(messageEditorDialogRule).toMatch(
      /height:\s*min\(760px,\s*calc\(100vh - var\(--modal-top-offset\) - 32px\)\);/,
    );
    expect(messageEditorBodyRule).toMatch(/grid-template-rows:\s*minmax\(0,\s*1fr\);/);
    expect(messageEditorBodyRule).toMatch(/(?:^|\n)\s*min-height:\s*0;/);
    expect(messageEditorFieldRule).toMatch(/grid-template-rows:\s*auto minmax\(0,\s*1fr\);/);
    expect(messageEditorTextareaRule).toMatch(/(?:^|\n)\s*height:\s*100%;/);
    expect(messageEditorTextareaRule).toMatch(/(?:^|\n)\s*resize:\s*none;/);
    expect(messageEditorTextareaRule).toMatch(/(?:^|\n)\s*scrollbar-width:\s*thin;/);
    expect(messageEditorTextareaRule).toMatch(/(?:^|\n)\s*scrollbar-color:[^;]*transparent;/);
    expect(chatScreenCss).toMatch(
      /\.messageEditorTextarea::-webkit-scrollbar\s*{[^}]*width:\s*12px;/s,
    );
    expect(chatScreenCss).toMatch(
      /\.messageEditorTextarea::-webkit-scrollbar-track\s*{[^}]*background:\s*transparent;/s,
    );
    expect(textareaThumbRule).toMatch(/(?:^|\n)\s*background-color:\s*color-mix\(/);
    expect(textareaThumbRule).toMatch(/transparent\);/);
    expect(textareaThumbRule).toMatch(/(?:^|\n)\s*background-clip:\s*content-box;/);
  });
});
