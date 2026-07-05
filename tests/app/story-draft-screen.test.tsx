import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StoryDraftScreen } from '@features/story/StoryDraftScreen';
import { useCopilotPanelController } from '@features/story/copilot/copilot-panel-controller';
import type { IpcResponse } from '@shared/ipc';

// Пойман UI-смоуком «Ярмарка в Полых Холмах»: ручное «Принять» карточки draft.patch применяло
// черновик в БД, но редактор оставался пустым до F5 — экран слушал только стрим-события
// trust-режима. Теперь он подписан и на счётчик применённых предложений панели.

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;

function project(draftMarkdown: string): StoryProject {
  return {
    id: 'project-1',
    type: 'interactive-story',
    title: 'Ярмарка в Полых Холмах',
    tags: [],
    language: 'ru',
    nsfw: false,
    status: 'ready',
    providerId: 'provider-1',
    chatModelId: 'model-1',
    embeddingModelId: null,
    lastOpenedAt: null,
    createdAt: '2026-07-05T10:00:00.000Z',
    updatedAt: '2026-07-05T10:00:00.000Z',
    storySetup: {
      draftMarkdown,
      setupPhase: 'draft',
      templateId: 'template-1',
    },
  } as unknown as StoryProject;
}

describe('StoryDraftScreen: перечит черновика после apply соавтора', () => {
  // Мок возвращает КОПИЮ объекта проекта: та же ссылка молча бэйлаутит setState (готча React 19).
  let projectBacking: StoryProject;
  const getProject = vi.fn(async () => ({ ...projectBacking }));

  beforeEach(() => {
    projectBacking = project('');
    getProject.mockClear();
    useCopilotPanelController.setState({ isOpen: false, prefill: null, appliedSeqByKind: {} });
    Object.defineProperty(window, 'infinity', {
      configurable: true,
      value: {
        projects: {
          get: getProject,
          updateStoryDraft: vi.fn(),
        },
        copilot: {
          onStreamEvent: vi.fn(() => () => undefined),
        },
      },
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('после notifyProposalApplied("draft.patch") показывает применённый черновик без F5', async () => {
    render(<StoryDraftScreen onBackToProject={() => {}} projectId="project-1" />);

    const editor = await screen.findByRole('textbox', { name: 'Markdown черновика' });
    expect(editor).toHaveValue('');

    projectBacking = project('Полые Холмы пробуждались раз в семь лет.');
    useCopilotPanelController.getState().notifyProposalApplied('draft.patch');

    await waitFor(() => {
      expect(editor).toHaveValue('Полые Холмы пробуждались раз в семь лет.');
    });
  });

  it('не затирает несохранённые правки автора при применении', async () => {
    projectBacking = project('Первая версия черновика.');

    render(<StoryDraftScreen onBackToProject={() => {}} projectId="project-1" />);

    const editor = await screen.findByRole('textbox', { name: 'Markdown черновика' });
    expect(editor).toHaveValue('Первая версия черновика.');

    fireEvent.change(editor, { target: { value: 'Авторская правка без сохранения.' } });

    projectBacking = project('Серверная версия после apply.');
    useCopilotPanelController.getState().notifyProposalApplied('draft.patch');

    await waitFor(() => {
      expect(getProject).toHaveBeenCalledTimes(2);
    });
    expect(editor).toHaveValue('Авторская правка без сохранения.');
  });

  it('чужой вид предложения не дёргает перечит', async () => {
    render(<StoryDraftScreen onBackToProject={() => {}} projectId="project-1" />);

    await screen.findByRole('textbox', { name: 'Markdown черновика' });
    expect(getProject).toHaveBeenCalledTimes(1);

    useCopilotPanelController.getState().notifyProposalApplied('entity.patch');

    await waitFor(() => {
      expect(getProject).toHaveBeenCalledTimes(1);
    });
  });
});
