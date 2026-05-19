import { dialog } from 'electron';
import { getOpenDialogFilters } from './file-types';

export async function pickProjectFiles(): Promise<readonly string[]> {
  const result = await dialog.showOpenDialog({
    properties: ['openFile', 'multiSelections'],
    filters: getOpenDialogFilters(),
  });

  return result.canceled ? [] : result.filePaths;
}
