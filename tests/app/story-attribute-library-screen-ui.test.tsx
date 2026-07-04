import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StoryAttributeLibraryScreen } from '@features/library/StoryAttributeLibraryScreen';
import { useCopilotPanelController } from '@features/story/copilot/copilot-panel-controller';

// Фикс «нажал Принять и ничего»: экран списка библиотеки подписан на счётчик применённых
// attribute-template.create и перезагружает данные после каждого apply — без F5.

type LibraryTemplate = {
  readonly id: string;
  readonly kindId: string;
  readonly key: string;
  readonly label: string;
  readonly description: string;
  readonly fieldType: string;
  readonly valueFormat: string;
  readonly genderScope: string;
  readonly defaultVisibility: string;
  readonly includeInContext: boolean;
  readonly isRequired: boolean;
  readonly isNsfw: boolean;
  readonly promptHint: string;
  readonly settings: Record<string, unknown>;
  readonly sortOrder: number;
  readonly createdAt: string;
  readonly updatedAt: string;
};

function template(key: string, label: string): LibraryTemplate {
  return {
    id: `tpl-${key}`,
    kindId: 'character',
    key,
    label,
    description: '',
    fieldType: 'tag_list',
    valueFormat: 'compact_tags',
    genderScope: 'all',
    defaultVisibility: 'public',
    includeInContext: true,
    isRequired: false,
    isNsfw: false,
    promptHint: '',
    settings: {},
    sortOrder: 100,
    createdAt: '2026-07-04T12:00:00.000Z',
    updatedAt: '2026-07-04T12:00:00.000Z',
  };
}

describe('StoryAttributeLibraryScreen: перезагрузка после apply соавтора', () => {
  // Мок возвращает КОПИЮ бэкинг-массива: та же ссылка молча бэйлаутит setState (готча React 19 из
  // прошлых заходов).
  let templatesBacking: LibraryTemplate[];
  const listTemplates = vi.fn(async () => [...templatesBacking]);
  const listGroups = vi.fn(async () => []);

  beforeEach(() => {
    templatesBacking = [template('combat_style', 'Боевой стиль')];
    listTemplates.mockClear();
    listGroups.mockClear();
    useCopilotPanelController.setState({ isOpen: false, prefill: null, appliedSeqByKind: {} });
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        storyLibrary: {
          listTemplates,
          listGroups,
          deleteTemplate: vi.fn(),
        },
      },
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('перезагружает список после notifyProposalApplied("attribute-template.create")', async () => {
    render(
      <StoryAttributeLibraryScreen onCreate={() => {}} onEdit={() => {}} onOpenGroups={() => {}} />,
    );

    expect(await screen.findByText('Боевой стиль')).toBeInTheDocument();
    expect(listTemplates).toHaveBeenCalledTimes(1);

    templatesBacking = [template('combat_style', 'Боевой стиль'), template('pet', 'Домашний питомец')];
    useCopilotPanelController.getState().notifyProposalApplied('attribute-template.create');

    expect(await screen.findByText('Домашний питомец')).toBeInTheDocument();
    expect(listTemplates).toHaveBeenCalledTimes(2);
  });

  it('не перезагружает список после применения предложения чужого вида', async () => {
    render(
      <StoryAttributeLibraryScreen onCreate={() => {}} onEdit={() => {}} onOpenGroups={() => {}} />,
    );

    expect(await screen.findByText('Боевой стиль')).toBeInTheDocument();

    useCopilotPanelController.getState().notifyProposalApplied('entity.patch');

    await waitFor(() => {
      expect(listTemplates).toHaveBeenCalledTimes(1);
    });
  });
});
