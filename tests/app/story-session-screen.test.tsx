import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { useUiStore } from '@app/state';
import {
  choice,
  completionReview,
  getStorySessionScreenStreamListener,
  message,
  page,
  renderStory,
  session,
  setupStorySessionScreenTestBridge,
  subjectiveProposalDebugMessage,
  subjectiveProposalReviewResult,
  timestamp,
  type StoryContextState,
} from './story-session-screen-test-utils';

describe('StorySessionScreen', () => {
  beforeEach(() => {
    setupStorySessionScreenTestBridge();
  });

  it('loads persisted story messages without touching chat runtime', async () => {
    renderStory();

    expect(await screen.findByText('Я захожу на кухню.')).toBeInTheDocument();
    expect(screen.getByText('Анна ставит чашку на стол.')).toBeInTheDocument();
    expect(window.infinity.messages.listPage).toHaveBeenCalledWith({
      sessionId: 'scene-1',
      limit: 50,
    });
    expect(window.infinity.chatRuntime.onStreamEvent).not.toHaveBeenCalled();
    expect(window.infinity.chatRuntime.sendMessage).not.toHaveBeenCalled();
  });

  it('sends a custom player action through story runtime', async () => {
    renderStory();

    fireEvent.change(await screen.findByLabelText('Действие игрока'), {
      target: { value: 'Я спрашиваю, почему Анна не спит.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить действие' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.sendTurn).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        content: 'Я спрашиваю, почему Анна не спит.',
      });
    });
  });

  it('merges story stream events into the transcript', async () => {
    renderStory();

    await screen.findByText('Анна ставит чашку на стол.');

    act(() => {
      getStorySessionScreenStreamListener()?.({
        type: 'delta',
        runId: 'run-1',
        projectId: 'project-1',
        sessionId: 'scene-1',
        assistantMessageId: 'assistant-1',
        delta: 'Новая',
        content: 'Новая проза.',
      });
    });

    expect(await screen.findByText('Новая проза.')).toBeInTheDocument();
  });

  it('generates choices separately and selects one as the next action', async () => {
    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Сгенерировать варианты' }));
    expect(await screen.findByRole('button', { name: 'Постучать' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Постучать' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.generateChoices).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        assistantMessageId: 'assistant-1',
      });
      expect(window.infinity.storyRuntime.sendTurn).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        content: 'Я тихо стучу в дверь.',
        selectedChoiceId: 'choice-1',
      });
    });
  });

  it('only exposes choice generation on the latest completed narrator turn', async () => {
    vi.mocked(window.infinity.messages.listPage).mockResolvedValueOnce(
      page([
        message({ id: 'assistant-old', orderIndex: 0, content: 'Старый ответ.' }),
        message({
          id: 'assistant-latest',
          orderIndex: 1,
          content: 'Последний ответ.',
        }),
      ]),
    );

    renderStory();

    await screen.findByText('Последний ответ.');

    expect(screen.getAllByRole('button', { name: 'Сгенерировать варианты' })).toHaveLength(1);
  });

  it('opens turn debug details from hidden mechanics and choices metadata', async () => {
    vi.mocked(window.infinity.messages.listPage).mockResolvedValueOnce(
      page([
        message({
          id: 'assistant-debug',
          metadata: {
            story: {
              mechanics: {
                stateBeforeSnapshotId: 'snapshot-before',
                stateAfterSnapshotId: 'snapshot-after',
                deltaId: 'delta-1',
                rejectedChanges: [{ path: 'stats.energy', reason: 'out of range' }],
                extractionRawText: '{"debug":true}',
              },
              choices: {
                sourceAssistantMessageId: 'assistant-debug',
                stateSnapshotId: 'snapshot-choice',
                generatedAt: timestamp,
                rawText: 'raw-choice-json',
                choices: [choice()],
              },
              characterAgents: {
                runs: [
                  {
                    runId: 'agent-run-1',
                    entityId: 'character-anna',
                    refSlug: 'CH_ANNA_1',
                    displayName: 'Анна',
                    status: 'ok',
                    publicIntent: 'Offer tea without explaining why.',
                    speech: 'Хочешь чаю?',
                    action: 'подвигает чашку',
                    visibleEmotion: 'осторожная забота',
                    publicConstraints: ['не раскрывать письмо'],
                    sanitizedIntent: {
                      entityId: 'character-anna',
                      displayName: 'Анна',
                      status: 'ok',
                      intent: 'Offer tea without explaining why.',
                      line: 'Хочешь чаю?',
                      feeling: 'осторожная забота',
                      noticed: 'Макс не спорит с ее заботой.',
                      imageIntent: null,
                      publicIntent: 'Offer tea without explaining why.',
                      speech: 'Хочешь чаю?',
                      action: 'подвигает чашку',
                      visibleEmotion: 'осторожная забота',
                      publicConstraints: ['не раскрывать письмо'],
                      psycheSignals: [
                        {
                          targetEntityId: 'subjective-target-max',
                          kind: 'sentiment',
                          stateKey: 'trust',
                          summary: 'Анна признает, что доверяет Максу больше.',
                          evidence: ['Макс принял чашку спокойно.'],
                          confidence: 0.82,
                          polarity: 0.4,
                          band: 1,
                          rationale: 'Его спокойствие снижает ее защиту.',
                        },
                      ],
                    },
                  },
                ],
              },
              subjectiveProposals: {
                status: 'ok',
                items: [
                  {
                    id: 'proposal-1',
                    holderEntityId: 'subjective-holder-anna',
                    targetEntityId: 'subjective-target-max',
                    kind: 'sentiment',
                    stateKey: 'trust',
                    summary: 'Анна доверяет Максу чуть больше.',
                    confidence: 0.68,
                    rationale: 'Она приняла чашку без спора.',
                    source: 'agent',
                    status: 'pending',
                  },
                  {
                    id: 'proposal-2',
                    holderEntityId: 'subjective-holder-max',
                    targetEntityId: null,
                    kind: 'currentThought',
                    stateKey: 'surface-thought',
                    summary: 'Макс думает о недосказанном письме.',
                    confidence: 0.51,
                    rationale: 'Он смотрит на стол слишком долго.',
                    source: 'extractor',
                    status: 'pending',
                  },
                ],
              },
            },
          },
        }),
      ]),
    );

    renderStory();
    fireEvent.click(await screen.findByRole('button', { name: 'Детали хода' }));

    const dialog = screen.getByRole('dialog', { name: 'Детали хода' });

    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText('sceneState')).toBeInTheDocument();
    expect(within(dialog).getByText(/snapshot-before/u)).toBeInTheDocument();
    expect(within(dialog).getByText(/snapshot-after/u)).toBeInTheDocument();
    expect(within(dialog).getByText(/delta-1/u)).toBeInTheDocument();
    expect(screen.getByText(/out of range/u)).toBeInTheDocument();
    expect(screen.getByText(/Я тихо стучу в дверь/u)).toBeInTheDocument();
    expect(screen.getByText(/snapshot-choice/u)).toBeInTheDocument();
    expect(screen.getByText(/raw-choice-json/u)).toBeInTheDocument();
    expect(screen.getByText(/CH_ANNA_1/u)).toBeInTheDocument();
    expect(screen.getByText('subjectiveProposals')).toBeInTheDocument();
    expect(screen.getAllByText(/proposal-1/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/subjective-holder-anna/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/subjective-target-max/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/pending/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Анна доверяет Максу чуть больше/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/sentiment/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/0.68/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Она приняла чашку без спора/u).length).toBeGreaterThan(0);
    expect(screen.getByText('source: agent')).toBeInTheDocument();
    expect(screen.getByText('source: extractor')).toBeInTheDocument();
    expect(screen.getByText('characterAgentPsycheSignals')).toBeInTheDocument();
    expect(screen.getByText(/signal: sentiment \/ trust/u)).toBeInTheDocument();
    expect(
      screen.getByText(/summary: Анна признает, что доверяет Максу больше/u),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/target subjective-target-max \/ confidence 0.82/u),
    ).toBeInTheDocument();
    expect(screen.getByText(/careful/u)).toBeInTheDocument();
    expect(screen.getByText(/Offer tea without explaining why/u)).toBeInTheDocument();
    expect(screen.queryByText(/character-anna/u)).not.toBeInTheDocument();
    expect(screen.queryByText(/SECRET_AGENT_NOTE/u)).not.toBeInTheDocument();
  });

  it('renders skipped subjective proposal debug without review controls', async () => {
    vi.mocked(window.infinity.messages.listPage).mockResolvedValueOnce(
      page([
        message({
          id: 'assistant-subjective-skipped-debug',
          metadata: {
            story: {
              subjectiveProposals: {
                status: 'skipped',
                items: [],
              },
            },
          },
        }),
      ]),
    );

    renderStory();
    fireEvent.click(await screen.findByRole('button', { name: 'Детали хода' }));

    const dialog = screen.getByRole('dialog', { name: 'Детали хода' });

    expect(within(dialog).getByText('Состояние сцены не записано')).toBeInTheDocument();
    expect(within(dialog).queryByText('Механики не записаны')).not.toBeInTheDocument();
    expect(within(dialog).getByText('subjectiveProposals')).toBeInTheDocument();
    expect(within(dialog).getByText(/"status": "skipped"/u)).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: /approve|reject|утверд|отклон/i }),
    ).not.toBeInTheDocument();
  });

  it('applies a pending subjective proposal from debug details and refreshes the open block', async () => {
    vi.mocked(window.infinity.messages.listPage).mockResolvedValueOnce(
      page([subjectiveProposalDebugMessage('pending')]),
    );
    vi.mocked(window.infinity.storyRuntime.applySubjectiveProposal).mockResolvedValueOnce(
      subjectiveProposalReviewResult('applied'),
    );

    renderStory();
    fireEvent.click(await screen.findByRole('button', { name: 'Детали хода' }));

    const dialog = screen.getByRole('dialog', { name: 'Детали хода' });

    expect(within(dialog).getByRole('button', { name: 'Применить' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Отклонить' })).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Применить' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.applySubjectiveProposal).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        proposalId: 'proposal-review-1',
      });
    });
    await waitFor(() => {
      expect(within(dialog).getAllByText(/applied/u).length).toBeGreaterThan(0);
    });
    expect(within(dialog).queryByRole('button', { name: 'Применить' })).not.toBeInTheDocument();
  });

  it('rejects a pending subjective proposal from debug details and refreshes the open block', async () => {
    vi.mocked(window.infinity.messages.listPage).mockResolvedValueOnce(
      page([subjectiveProposalDebugMessage('pending')]),
    );
    vi.mocked(window.infinity.storyRuntime.rejectSubjectiveProposal).mockResolvedValueOnce(
      subjectiveProposalReviewResult('rejected'),
    );

    renderStory();
    fireEvent.click(await screen.findByRole('button', { name: 'Детали хода' }));

    const dialog = screen.getByRole('dialog', { name: 'Детали хода' });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Отклонить' }));

    await waitFor(() => {
      expect(window.infinity.storyRuntime.rejectSubjectiveProposal).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        proposalId: 'proposal-review-1',
      });
    });
    await waitFor(() => {
      expect(within(dialog).getAllByText(/rejected/u).length).toBeGreaterThan(0);
    });
    expect(window.infinity.storyRuntime.applySubjectiveProposal).not.toHaveBeenCalled();
    expect(within(dialog).queryByRole('button', { name: 'Отклонить' })).not.toBeInTheDocument();
  });

  it('disables subjective proposal review actions while pending and shows compact errors', async () => {
    vi.mocked(window.infinity.messages.listPage).mockResolvedValueOnce(
      page([subjectiveProposalDebugMessage('pending')]),
    );
    vi.mocked(window.infinity.storyRuntime.applySubjectiveProposal).mockRejectedValueOnce({
      userFacing: {
        code: 'conflict',
        message: 'Предложение уже обработано.',
      },
    });

    renderStory();
    fireEvent.click(await screen.findByRole('button', { name: 'Детали хода' }));

    const dialog = screen.getByRole('dialog', { name: 'Детали хода' });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Применить' }));

    expect(within(dialog).getByRole('button', { name: 'Применяю...' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Отклонить' })).toBeDisabled();
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Предложение уже обработано.',
    );
  });

  it('preserves non-story entity ids in legacy scene state and choice debug details', async () => {
    vi.mocked(window.infinity.messages.listPage).mockResolvedValueOnce(
      page([
        message({
          id: 'assistant-debug',
          metadata: {
            story: {
              mechanics: {
                physics: {
                  entityId: 'physics-body-17',
                  label: 'falling cup',
                },
                storyReference: {
                  entityId: 'character-anna',
                  refSlug: 'CH_ANNA_1',
                },
              },
              choices: {
                sourceAssistantMessageId: 'assistant-debug',
                stateSnapshotId: 'snapshot-choice',
                generatedAt: timestamp,
                rawText: 'raw-choice-json',
                choices: [
                  choice({
                    mechanicHooks: {
                      uiRoute: {
                        entityId: 'choice-route-7',
                      },
                    },
                  }),
                ],
              },
            },
          },
        }),
      ]),
    );

    renderStory();
    fireEvent.click(await screen.findByRole('button', { name: 'Детали хода' }));

    const dialog = screen.getByRole('dialog', { name: 'Детали хода' });

    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText('sceneState')).toBeInTheDocument();
    expect(within(dialog).queryByText('Механики не записаны')).not.toBeInTheDocument();
    expect(screen.getByText(/physics-body-17/u)).toBeInTheDocument();
    expect(screen.getByText(/choice-route-7/u)).toBeInTheDocument();
    expect(screen.getByText(/CH_ANNA_1/u)).toBeInTheDocument();
    expect(screen.queryByText(/character-anna/u)).not.toBeInTheDocument();
  });

  it('renders agentic story debug metadata with planner composer and writer details', async () => {
    vi.mocked(window.infinity.messages.listPage).mockResolvedValueOnce(
      page([
        message({
          id: 'assistant-agentic-debug',
          metadata: {
            story: {
              agentic: {
                inputSplit: {
                  playerAction: 'Я ставлю чашку на стол.',
                  playerSelfReport: 'Я не показываю Анне, что начинаю ей доверять.',
                  oocDirective: 'Удержать напряжение.',
                },
                planner: {
                  beat: 'Анна проверяет реакцию героя.',
                  focusActors: ['CH_ANNA_1'],
                  tone: 'quiet tension',
                },
                personalAgents: [
                  {
                    runId: 'agent-run-1',
                    entityId: 'character-anna',
                    refSlug: 'CH_ANNA_1',
                    intent: 'Понять, заметил ли герой паузу.',
                    line: 'Ты давно здесь?',
                  },
                ],
                composer: {
                  eventFrame: {
                    outcome: 'разговор становится осторожнее',
                  },
                },
                writer: {
                  finalText: 'Анна тихо спрашивает героя, давно ли он здесь.',
                },
              },
              subjectiveProposals: {
                status: 'ok',
                items: [
                  {
                    id: 'proposal-manual-player-self-report',
                    holderEntityId: 'subjective-holder-hero',
                    targetEntityId: 'subjective-target-anna',
                    kind: 'sentiment',
                    stateKey: 'trust',
                    summary: 'Герой начинает доверять Анне, но скрывает это.',
                    confidence: 0.74,
                    rationale: 'Игрок прямо описал скрытое доверие.',
                    source: 'manual',
                    status: 'pending',
                  },
                ],
              },
            },
          },
        }),
      ]),
    );

    renderStory();
    fireEvent.click(await screen.findByRole('button', { name: 'Детали хода' }));

    const dialog = screen.getByRole('dialog', { name: 'Детали хода' });

    expect(within(dialog).getByText('agentic')).toBeInTheDocument();
    expect(within(dialog).getByText(/Анна проверяет реакцию героя/u)).toBeInTheDocument();
    expect(within(dialog).getByText(/разговор становится осторожнее/u)).toBeInTheDocument();
    expect(
      within(dialog).getByText(/Анна тихо спрашивает героя, давно ли он здесь/u),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/CH_ANNA_1/u)).toBeInTheDocument();
    expect(within(dialog).getByText(/playerSelfReport/u)).toBeInTheDocument();
    expect(
      within(dialog).getByText(/Я не показываю Анне, что начинаю ей доверять/u),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('source: manual')).toBeInTheDocument();
    expect(within(dialog).queryByText(/character-anna/u)).not.toBeInTheDocument();
  });

  it('renders completed scenes as read-only', async () => {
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

    expect(await screen.findByText('Сцена завершена')).toBeInTheDocument();
    expect(screen.getByLabelText('Действие игрока')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Отправить действие' })).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: 'Сгенерировать варианты' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Завершить сцену' })).not.toBeInTheDocument();
  });

  it('reopens a pending completion review for completed read-only scenes', async () => {
    renderStory(
      session({
        settings: {
          story: {
            sessionKind: 'scene',
            phase: 'completed',
            preparationRequired: false,
            completionReview: completionReview(),
          },
        },
      }),
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Открыть завершение' }));

    expect(await screen.findByRole('dialog', { name: 'Завершение сцены' })).toBeInTheDocument();
    expect(window.infinity.storyScenes.complete).not.toHaveBeenCalled();
  });

  it('opens a completion review dialog and applies edited approved proposals', async () => {
    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Завершить сцену' }));

    const dialog = await screen.findByRole('dialog', { name: 'Завершение сцены' });
    expect(window.infinity.storyScenes.complete).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'scene-1',
    });

    fireEvent.change(within(dialog).getByLabelText('Итог сцены'), {
      target: { value: 'Анна решила доверить герою записку.' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Текст памяти: Анна доверяет герою/u), {
      target: { value: 'Анна доверяет герою записку.' },
    });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Канон: Анна оставила/u }));
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Утвердить выбранное и завершить' }),
    );

    await waitFor(() => {
      expect(window.infinity.storyScenes.applyCompletionReview).toHaveBeenCalledWith({
        projectId: 'project-1',
        sessionId: 'scene-1',
        reviewId: 'review-1',
        sceneSummary: {
          text: 'Анна решила доверить герою записку.',
          decision: 'approved',
        },
        memoryPromotions: [
          expect.objectContaining({
            id: 'memory-proposal-1',
            content: 'Анна доверяет герою записку.',
            decision: 'approved',
          }),
        ],
        canonEvents: [
          expect.objectContaining({
            id: 'canon-proposal-1',
            decision: 'rejected',
          }),
        ],
        patchNotes: [],
      });
    });
    expect(await screen.findByText('Сцена завершена')).toBeInTheDocument();
    expect(screen.getByLabelText('Действие игрока')).toBeDisabled();
  });

  it('allows rejecting the scene summary from completion review', async () => {
    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Завершить сцену' }));

    const dialog = await screen.findByRole('dialog', { name: 'Завершение сцены' });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Утвердить итог сцены' }));
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Утвердить выбранное и завершить' }),
    );

    await waitFor(() => {
      expect(window.infinity.storyScenes.applyCompletionReview).toHaveBeenCalledWith(
        expect.objectContaining({
          sceneSummary: {
            text: 'Анна и герой договорились поговорить позже.',
            decision: 'rejected',
          },
        }),
      );
    });
  });

  it('opens the story codex drawer from the header', async () => {
    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: 'Открыть кодекс' }));

    expect(useUiStore.getState().activeOverlay).toBe('storyCodex');
  });

  it('shows character ref slugs in the scene player role selector while keeping internal option values', async () => {
    renderStory();

    fireEvent.click(await screen.findByRole('button', { name: /Роль:/u }));

    const characterSelect = await screen.findByRole('combobox', { name: 'Персонаж игрока' });
    const annaOption = await within(characterSelect).findByRole('option', {
      name: 'Анна (CH_ANNA_1)',
    });

    expect(annaOption).toHaveValue('anna');
    expect(within(characterSelect).queryByRole('option', { name: 'Анна' })).not.toBeInTheDocument();
  });

  it('opens story context and trace diagnostics without touching chat context state', async () => {
    renderStory();

    const contextButton = await screen.findByRole('button', { name: /Контекст сцены: 2%/i });

    expect(window.infinity.storyRuntime.getContextState).toHaveBeenCalledWith({
      projectId: 'project-1',
      sessionId: 'scene-1',
    });
    expect(window.infinity.chatRuntime.getContextState).not.toHaveBeenCalled();

    fireEvent.click(contextButton);
    const contextDialog = await screen.findByRole('dialog', { name: 'Контекст сессии' });

    expect(within(contextDialog).getAllByText('Story canon').length).toBeGreaterThan(0);

    const assistantRow = (await screen.findAllByRole('article'))[1] as HTMLElement;
    fireEvent.click(within(assistantRow).getByRole('button', { name: 'Открыть трейс ответа' }));

    const traceDialog = await screen.findByRole('dialog', { name: 'Трейс ответа' });

    expect(await within(traceDialog).findByText('Story context assembly')).toBeInTheDocument();
    expect(window.infinity.messageTraces.get).toHaveBeenCalledWith({
      assistantMessageId: 'assistant-1',
      sessionId: 'scene-1',
    });
  });

  it('keeps the story context action disabled while context state is loading', async () => {
    vi.mocked(window.infinity.storyRuntime.getContextState).mockReturnValueOnce(
      new Promise<StoryContextState>(() => undefined),
    );

    renderStory();

    const contextButton = await screen.findByRole('button', {
      name: 'Контекст сцены: загрузка',
    });

    expect(contextButton).toBeDisabled();

    fireEvent.click(contextButton);

    expect(screen.queryByRole('dialog', { name: 'Контекст сессии' })).not.toBeInTheDocument();
  });
});
