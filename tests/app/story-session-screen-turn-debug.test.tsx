import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import {
  choice,
  message,
  page,
  renderStory,
  setupStorySessionScreenTestBridge,
  subjectiveProposalDebugMessage,
  subjectiveProposalReviewResult,
  timestamp,
} from './story-session-screen-test-utils';

describe('StorySessionScreen turn debug details', () => {
  beforeEach(() => {
    setupStorySessionScreenTestBridge();
  });

  it('opens turn debug details from hidden mechanics and choices metadata', async () => {
    vi.mocked(window.infinity.messages.listPage).mockResolvedValueOnce(
      page([
        message({
          id: 'assistant-quality-prior',
          orderIndex: 0,
          metadata: {
            story: {
              narrativeQuality: {
                status: 'warning',
                signals: [
                  {
                    id: 'instruction-echo',
                    severity: 'warning',
                    message: 'Ответ повторяет служебную инструкцию.',
                  },
                ],
              },
            },
          },
        }),
        message({
          id: 'assistant-quality-clean',
          orderIndex: 1,
          metadata: {},
        }),
        message({
          id: 'assistant-debug',
          orderIndex: 2,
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
              narrativeQuality: {
                status: 'warning',
                signals: [
                  {
                    id: 'too-short',
                    severity: 'warning',
                    message: 'Ответ слишком короткий для полноценной сцены.',
                  },
                  {
                    id: 'chatty-assistant',
                    severity: 'info',
                    message: 'Ответ начинается как чат-помощник.',
                  },
                ],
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
                      imageIntent: {
                        audience: 'viewer',
                        targetEntityId: 'character-anna',
                        about: 'Анна мягко закрывает напряжение чашкой чая.',
                        aboutEntityId: 'character-anna',
                        desiredShift: 'warm but guarded',
                        method: 'hands near cup, eyes lowered',
                      },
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
                    status: 'applied',
                  },
                  {
                    id: 'proposal-3',
                    holderEntityId: 'subjective-holder-anna',
                    targetEntityId: 'subjective-target-max',
                    kind: 'sentiment',
                    stateKey: 'worry',
                    summary: 'Анна опасается, что Макс скрывает ответ.',
                    confidence: 0.44,
                    rationale: 'Он отвечает слишком коротко.',
                    source: 'manual',
                    status: 'rejected',
                  },
                ],
                quality: {
                  input: 5,
                  kept: 3,
                  suppressed: { confidence: 1, weak: 1, cap: 0 },
                  bySource: { manual: 1, agent: 1, extractor: 1, system: 0 },
                  byKind: { sentiment: 2, currentThought: 1 },
                },
              },
            },
          },
        }),
      ]),
    );

    renderStory();
    const debugButtons = await screen.findAllByRole('button', { name: 'Детали хода' });
    fireEvent.click(debugButtons.at(-1)!);

    const dialog = screen.getByRole('dialog', { name: 'Детали хода' });

    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText('Состояние сцены')).toBeInTheDocument();
    expect(
      within(dialog).getByText('Снимки: snapshot-before -> snapshot-after'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Отклоненные изменения: 1')).toBeInTheDocument();
    expect(within(dialog).getByText('Отклонено: stats.energy - out of range')).toBeInTheDocument();
    expect(within(dialog).getByText('sceneState')).toBeInTheDocument();
    expect(within(dialog).getAllByText(/snapshot-before/u).length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText(/snapshot-after/u).length).toBeGreaterThan(0);
    expect(within(dialog).getByText(/delta-1/u)).toBeInTheDocument();
    expect(screen.getAllByText(/out of range/u).length).toBeGreaterThan(0);
    expect(within(dialog).getByText('Варианты действия')).toBeInTheDocument();
    expect(within(dialog).getByText('Вариантов: 1')).toBeInTheDocument();
    expect(within(dialog).getByText('Снимок: snapshot-choice')).toBeInTheDocument();
    expect(within(dialog).getByText('choiceGeneration')).toBeInTheDocument();
    expect(within(dialog).getByText(/Я тихо стучу в дверь/u)).toBeInTheDocument();
    expect(screen.getAllByText(/snapshot-choice/u).length).toBeGreaterThan(0);
    expect(screen.getByText(/raw-choice-json/u)).toBeInTheDocument();
    expect(within(dialog).getByText('Качество прозы')).toBeInTheDocument();
    expect(within(dialog).getByText('Статус: warning')).toBeInTheDocument();
    expect(
      within(dialog).getByText('warning: Ответ слишком короткий для полноценной сцены.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Качество прозы за последние ходы')).toBeInTheDocument();
    expect(within(dialog).getByText('Проверено ходов: 3')).toBeInTheDocument();
    expect(within(dialog).getByText('Ходов с предупреждениями: 2')).toBeInTheDocument();
    expect(
      within(dialog).getByText('Сигналы: too-short 1, chatty-assistant 1, instruction-echo 1'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Персонажные агенты')).toBeInTheDocument();
    expect(within(dialog).getByText('Запусков: 1')).toBeInTheDocument();
    expect(within(dialog).getByText('Агенты: Анна (CH_ANNA_1)')).toBeInTheDocument();
    expect(within(dialog).getByText('characterAgentIntents')).toBeInTheDocument();
    expect(within(dialog).getByText('Анна (CH_ANNA_1)')).toBeInTheDocument();
    expect(within(dialog).getByText('status: ok')).toBeInTheDocument();
    expect(
      within(dialog).getByText('intent: Offer tea without explaining why.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('speech: Хочешь чаю?')).toBeInTheDocument();
    expect(within(dialog).getByText('action: подвигает чашку')).toBeInTheDocument();
    expect(within(dialog).getByText('feeling: осторожная забота')).toBeInTheDocument();
    expect(within(dialog).getByText('noticed: Макс не спорит с ее заботой.')).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        'image: audience viewer; about Анна мягко закрывает напряжение чашкой чая.; shift warm but guarded; method hands near cup, eyes lowered',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('psyche signals: 1')).toBeInTheDocument();
    expect(screen.getAllByText(/CH_ANNA_1/u).length).toBeGreaterThan(0);
    expect(screen.getByText('Предложения психики')).toBeInTheDocument();
    expect(screen.getByText('Статус: ok')).toBeInTheDocument();
    expect(screen.getByText('Предложений: 3')).toBeInTheDocument();
    expect(screen.getByText('Статусы: pending 1, applied 1, rejected 1')).toBeInTheDocument();
    expect(screen.getByText('Качество: kept 3 / input 5')).toBeInTheDocument();
    expect(screen.getByText('Отфильтровано: confidence 1, weak 1, cap 0')).toBeInTheDocument();
    expect(screen.getByText('subjectiveProposals')).toBeInTheDocument();
    expect(screen.getAllByText(/proposal-1/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/proposal-3/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/subjective-holder-anna/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/subjective-target-max/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/pending/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/applied/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/rejected/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Анна доверяет Максу чуть больше/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/sentiment/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/0.68/u).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Она приняла чашку без спора/u).length).toBeGreaterThan(0);
    expect(screen.getByText('source: agent')).toBeInTheDocument();
    expect(screen.getByText('source: extractor')).toBeInTheDocument();
    expect(screen.getByText('source: manual')).toBeInTheDocument();
    expect(screen.getByText('characterAgentPsycheSignals')).toBeInTheDocument();
    expect(screen.getByText(/signal: sentiment \/ trust/u)).toBeInTheDocument();
    expect(
      screen.getByText(/summary: Анна признает, что доверяет Максу больше/u),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/target subjective-target-max \/ confidence 0.82/u),
    ).toBeInTheDocument();
    expect(screen.getByText(/careful/u)).toBeInTheDocument();
    expect(screen.getAllByText(/Offer tea without explaining why/u).length).toBeGreaterThan(0);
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

    expect(within(dialog).getByText('Agentic pipeline')).toBeInTheDocument();
    expect(
      within(dialog).getByText('Действие игрока: Я ставлю чашку на стол.'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText('Planner beat: Анна проверяет реакцию героя.'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText('Финальный текст: Анна тихо спрашивает героя, давно ли он здесь.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('agentic')).toBeInTheDocument();
    expect(within(dialog).getByText(/разговор становится осторожнее/u)).toBeInTheDocument();
    expect(
      within(dialog).getAllByText(/Анна тихо спрашивает героя, давно ли он здесь/u).length,
    ).toBeGreaterThan(0);
    expect(within(dialog).getByText(/CH_ANNA_1/u)).toBeInTheDocument();
    expect(within(dialog).getByText(/playerSelfReport/u)).toBeInTheDocument();
    expect(
      within(dialog).getByText(/Я не показываю Анне, что начинаю ей доверять/u),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('source: manual')).toBeInTheDocument();
    expect(within(dialog).queryByText(/character-anna/u)).not.toBeInTheDocument();
  });
});
