import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import {
  message,
  pendingSubjectiveProposal,
  renderStory,
  setupStorySessionScreenTestBridge,
  session,
  subjectiveProposalReviewResult,
} from './story-session-screen-test-utils';

describe('StorySessionScreen subjective proposal inbox', () => {
  beforeEach(() => {
    setupStorySessionScreenTestBridge();
  });

  it('refreshes the subjective proposal inbox count after a story turn', async () => {
    vi.mocked(window.infinity.storyRuntime.listPendingSubjectiveProposals)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([pendingSubjectiveProposal()]);

    renderStory();

    expect(await screen.findByRole('button', { name: 'Ревью психики: 0' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Действие игрока'), {
      target: { value: 'Я спрашиваю, почему Анна не спит.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить действие' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.sendTurn).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(window.infinity.storyRuntime.listPendingSubjectiveProposals).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByRole('button', { name: 'Ревью психики: 1' })).toBeInTheDocument();
  });

  it('opens a scene-level subjective proposal inbox with readable labels and source filters', async () => {
    vi.mocked(window.infinity.storyRuntime.listPendingSubjectiveProposals).mockResolvedValueOnce([
      pendingSubjectiveProposal({
        applyHint: { effect: 'overwrite' },
      }),
      pendingSubjectiveProposal({
        id: 'pending-proposal-2',
        holderEntityId: 'subjective-holder-max',
        targetEntityId: null,
        kind: 'currentThought',
        stateKey: 'surface-thought',
        proposedValue: {
          summary: 'Макс думает о недосказанном письме.',
          evidence: [],
          confidence: 0.51,
          polarity: 0,
          band: null,
          details: {},
        },
        source: 'extractor',
        rationale: '',
        applyHint: { effect: 'create' },
      }),
      pendingSubjectiveProposal({
        id: 'pending-proposal-3',
        holderEntityId: 'unknown-holder',
        targetEntityId: null,
        kind: 'currentThought',
        stateKey: 'default',
        proposedValue: {
          summary: 'Неизвестный участник пытается собраться с мыслью.',
          evidence: [],
          confidence: 0.49,
          polarity: 0,
          band: null,
          details: {},
        },
        source: 'manual',
        rationale: '',
      }),
    ]);

    renderStory();

    await waitFor(() => {
      expect(window.infinity.storyRuntime.listPendingSubjectiveProposals).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
      });
    });

    const inboxButton = await screen.findByRole('button', { name: 'Ревью психики: 3' });

    expect(inboxButton).toBeInTheDocument();

    fireEvent.click(inboxButton);

    const dialog = await screen.findByRole('dialog', { name: 'Ревью психики сцены' });

    expect(within(dialog).getByRole('button', { name: 'Все 3' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Вручную 1' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Агент 1' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Система 0' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Извлечение 1' })).toBeInTheDocument();
    expect(within(dialog).getByText('Анна (CH_ANNA_1)')).toBeInTheDocument();
    expect(within(dialog).getByText('pending-proposal-1')).toBeInTheDocument();
    expect(within(dialog).getByText('Агент')).toBeInTheDocument();
    expect(within(dialog).getAllByText('Ожидает')).toHaveLength(3);
    expect(within(dialog).getByText('Отношение / слот: trust')).toBeInTheDocument();
    expect(within(dialog).getByText('Анна (CH_ANNA_1) -> Макс (CH_MAX_1)')).toBeInTheDocument();
    expect(within(dialog).getByText('Анна доверяет Максу чуть больше.')).toBeInTheDocument();
    expect(within(dialog).getByText('уверенность 0.68')).toBeInTheDocument();
    expect(within(dialog).getByText('подтверждений 2')).toBeInTheDocument();
    expect(within(dialog).getByText('Перезапишет слот')).toBeInTheDocument();
    expect(within(dialog).getByText('Она приняла чашку без спора.')).toBeInTheDocument();
    expect(within(dialog).getByText('pending-proposal-2')).toBeInTheDocument();
    expect(within(dialog).getByText('Извлечение')).toBeInTheDocument();
    expect(within(dialog).getByText('Текущая мысль / слот: surface-thought')).toBeInTheDocument();
    expect(within(dialog).getByText('Создаст слот')).toBeInTheDocument();
    expect(within(dialog).getByText('Внутреннее: subjective-holder-max')).toBeInTheDocument();
    expect(within(dialog).getByText('Внутреннее: unknown-holder')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Агент 1' }));

    expect(within(dialog).getByText('Анна доверяет Максу чуть больше.')).toBeInTheDocument();
    expect(
      within(dialog).queryByText('Макс думает о недосказанном письме.'),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByText('Неизвестный участник пытается собраться с мыслью.'),
    ).not.toBeInTheDocument();

    const closeButtons = within(dialog).getAllByRole('button', { name: 'Закрыть' });
    const footerCloseButton = closeButtons[closeButtons.length - 1];

    expect(footerCloseButton).toBeDefined();

    fireEvent.click(footerCloseButton);
    fireEvent.click(await screen.findByRole('button', { name: 'Ревью психики: 3' }));

    const reopenedDialog = await screen.findByRole('dialog', { name: 'Ревью психики сцены' });

    expect(within(reopenedDialog).getByRole('button', { name: 'Все 3' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(
      within(reopenedDialog).getByText('Макс думает о недосказанном письме.'),
    ).toBeInTheDocument();
  });

  it('preserves proposal ids when applying from a grouped subjective proposal inbox', async () => {
    vi.mocked(window.infinity.storyRuntime.listPendingSubjectiveProposals).mockResolvedValueOnce([
      pendingSubjectiveProposal(),
      pendingSubjectiveProposal({
        id: 'pending-proposal-2',
        holderEntityId: 'subjective-holder-anna',
        targetEntityId: null,
        kind: 'currentThought',
        stateKey: 'surface-thought',
        proposedValue: {
          summary: 'Анна думает о недосказанном письме.',
          evidence: [],
          confidence: 0.51,
          polarity: 0,
          band: null,
          details: {},
        },
        source: 'extractor',
        rationale: '',
      }),
    ]);
    vi.mocked(window.infinity.storyRuntime.applySubjectiveProposal).mockResolvedValueOnce(
      subjectiveProposalReviewResult('applied'),
    );

    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Ревью психики: 2' }));

    const dialog = await screen.findByRole('dialog', { name: 'Ревью психики сцены' });

    expect(within(dialog).getByText('Анна (CH_ANNA_1)')).toBeInTheDocument();

    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Применить' })[0]);

    await waitFor(() => {
      expect(window.infinity.storyRuntime.applySubjectiveProposal).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        proposalId: 'pending-proposal-1',
      });
    });
  });

  it('applies a pending subjective proposal from the inbox and refreshes context and list', async () => {
    vi.mocked(window.infinity.storyRuntime.listPendingSubjectiveProposals)
      .mockResolvedValueOnce([pendingSubjectiveProposal()])
      .mockResolvedValueOnce([]);
    vi.mocked(window.infinity.storyRuntime.applySubjectiveProposal).mockResolvedValueOnce(
      subjectiveProposalReviewResult('applied'),
    );

    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Ревью психики: 1' }));

    const dialog = await screen.findByRole('dialog', { name: 'Ревью психики сцены' });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Применить' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.applySubjectiveProposal).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        proposalId: 'pending-proposal-1',
      });
    });
    await waitFor(() => {
      expect(window.infinity.storyRuntime.listPendingSubjectiveProposals).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(window.infinity.storyRuntime.getContextState).toHaveBeenCalledTimes(2);
    });
    expect(await within(dialog).findByText('Нет ожидающих ревью')).toBeInTheDocument();
  });

  it('does not insert an unloaded source assistant message after inbox review', async () => {
    vi.mocked(window.infinity.storyRuntime.listPendingSubjectiveProposals)
      .mockResolvedValueOnce([pendingSubjectiveProposal()])
      .mockResolvedValueOnce([]);
    vi.mocked(window.infinity.storyRuntime.applySubjectiveProposal).mockResolvedValueOnce({
      ...subjectiveProposalReviewResult('applied'),
      assistantMessage: message({
        id: 'assistant-old-unloaded',
        content: 'Старое сообщение не должно попасть в текущий transcript.',
        orderIndex: -10,
      }),
    });

    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Ревью психики: 1' }));

    const dialog = await screen.findByRole('dialog', { name: 'Ревью психики сцены' });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Применить' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.applySubjectiveProposal).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(window.infinity.storyRuntime.listPendingSubjectiveProposals).toHaveBeenCalledTimes(2);
    });
    expect(
      screen.queryByText('Старое сообщение не должно попасть в текущий transcript.'),
    ).not.toBeInTheDocument();
  });

  it('rejects a pending subjective proposal from the inbox and refreshes only the list', async () => {
    vi.mocked(window.infinity.storyRuntime.listPendingSubjectiveProposals)
      .mockResolvedValueOnce([pendingSubjectiveProposal()])
      .mockResolvedValueOnce([]);
    vi.mocked(window.infinity.storyRuntime.rejectSubjectiveProposal).mockResolvedValueOnce(
      subjectiveProposalReviewResult('rejected'),
    );

    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Ревью психики: 1' }));

    const dialog = await screen.findByRole('dialog', { name: 'Ревью психики сцены' });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Отклонить' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.rejectSubjectiveProposal).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        proposalId: 'pending-proposal-1',
      });
    });
    await waitFor(() => {
      expect(window.infinity.storyRuntime.listPendingSubjectiveProposals).toHaveBeenCalledTimes(2);
    });
    expect(window.infinity.storyRuntime.getContextState).toHaveBeenCalledTimes(1);
    expect(await within(dialog).findByText('Нет ожидающих ревью')).toBeInTheDocument();
  });

  it('shows subjective proposal inbox load errors without an empty-state fallback', async () => {
    vi.mocked(window.infinity.storyRuntime.listPendingSubjectiveProposals)
      .mockRejectedValueOnce({
        userFacing: {
          code: 'internal',
          message: 'Не удалось прочитать очередь психики.',
        },
      })
      .mockRejectedValueOnce({
        userFacing: {
          code: 'internal',
          message: 'Не удалось прочитать очередь психики.',
        },
      });

    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Ревью психики: 0' }));

    const dialog = await screen.findByRole('dialog', { name: 'Ревью психики сцены' });

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Не удалось прочитать очередь психики.',
    );
    expect(within(dialog).queryByText('Нет ожидающих ревью')).not.toBeInTheDocument();
  });

  it('keeps the subjective proposal inbox usable in read-only scenes with an empty state', async () => {
    renderStory(
      session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
          },
        },
      }),
    );

    const inboxButton = await screen.findByRole('button', { name: 'Ревью психики: 0' });

    expect(inboxButton).not.toBeDisabled();

    fireEvent.click(inboxButton);

    const dialog = await screen.findByRole('dialog', { name: 'Ревью психики сцены' });

    expect(within(dialog).getByText('Нет ожидающих ревью')).toBeInTheDocument();
  });
});
