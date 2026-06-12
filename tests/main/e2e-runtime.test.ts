// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import {
  configureE2eUserDataPath,
  configureRuntimeUserDataPath,
  getE2eOpenDialogSelection,
} from '@main/e2e-runtime';

describe('e2e runtime helpers', () => {
  it('sets Electron userData only in e2e mode', () => {
    const app = { setPath: vi.fn() };

    configureE2eUserDataPath(app, {
      INFINITY_E2E: '1',
      INFINITY_USER_DATA_PATH: 'F:\\tmp\\infinity-e2e-user-data',
    });

    expect(app.setPath).toHaveBeenCalledWith('userData', 'F:\\tmp\\infinity-e2e-user-data');
  });

  it('ignores userData overrides outside e2e mode', () => {
    const app = { setPath: vi.fn() };

    configureE2eUserDataPath(app, {
      INFINITY_USER_DATA_PATH: 'F:\\tmp\\ignored',
    });

    expect(app.setPath).not.toHaveBeenCalled();
  });

  it('sets Electron userData for manual dev profile isolation', () => {
    const app = { setPath: vi.fn() };

    configureRuntimeUserDataPath(app, {
      INFINITY_MANUAL_DEV: '1',
      INFINITY_USER_DATA_PATH: 'F:\\tmp\\infinity-manual-user-data',
    });

    expect(app.setPath).toHaveBeenCalledWith('userData', 'F:\\tmp\\infinity-manual-user-data');
  });

  it('parses deterministic e2e file selection', () => {
    expect(
      getE2eOpenDialogSelection({
        INFINITY_E2E: '1',
        INFINITY_E2E_FILE_PICKER_PATHS: JSON.stringify(['F:\\tmp\\smoke-notes.md']),
      }),
    ).toEqual({
      canceled: false,
      filePaths: ['F:\\tmp\\smoke-notes.md'],
    });
  });

  it('returns null for normal native file dialogs', () => {
    expect(getE2eOpenDialogSelection({})).toBeNull();
  });
});
