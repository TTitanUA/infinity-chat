import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const commandPaletteCss = readFileSync(
  resolve(process.cwd(), 'src/features/command-palette/CommandPalette.module.css'),
  'utf8',
);
const healthCss = readFileSync(
  resolve(process.cwd(), 'src/features/health/HealthScreen.module.css'),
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

describe('overlay CSS', () => {
  it('keeps settings as a centered overlay with bounded height', () => {
    expect(settingsCss).toMatch(/\.backdrop\s*{[^}]*place-items:\s*center;/s);
    expect(settingsCss).toMatch(/\.surface\s*{[^}]*max-height:\s*min\(/s);
    expect(settingsCss).not.toMatch(/position:\s*sticky;\s*left:/);
  });

  it('keeps command palette, health and jobs as modal overlays', () => {
    expect(commandPaletteCss).toMatch(/\.backdrop\s*{[^}]*position:\s*fixed;/s);
    expect(commandPaletteCss).toMatch(/\.surface\s*{[^}]*max-height:\s*min\(/s);
    expect(healthCss).toMatch(/\.backdrop\s*{[^}]*place-items:\s*center;/s);
    expect(healthCss).toMatch(/\.overlaySurface\s*{[^}]*max-height:\s*min\(/s);
    expect(jobsCss).toMatch(/\.backdrop\s*{[^}]*place-items:\s*center;/s);
    expect(jobsCss).toMatch(/\.surface\s*{[^}]*max-height:\s*min\(/s);
  });
});
