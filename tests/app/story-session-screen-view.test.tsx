import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { StorySessionScreenView } from '@features/story/session/StorySessionScreenView';
import type { IpcResponse } from '@shared/ipc';
import type { SceneLengthSignals } from '@features/story/story-session-model';
import type { ScenePlayerRoleDraft } from '@features/story/session/story-scene-player-role';

type Message = IpcResponse<'messages:listRecent'>[number];
const timestamp = '2026-06-09T11:30:00.000Z';

describe('StorySessionScreenView', () => {
  it('composes session header, transcript, composer and callback wiring', () => {
    const onCompleteScene = vi.fn();
    const onDraftChange = vi.fn();
    const onGenerateChoices = vi.fn();
    const onSubmit = vi.fn();

    render(
      <StorySessionScreenView
        composer={{
          draft: 'Я спрашиваю Анну про записку.',
          errorMessage: null,
          isReadOnly: false,
          isSending: false,
          onDraftChange,
          onSubmit,
          playerRole: playerRole(),
        }}
        dialogs={emptyDialogs()}
        header={{
          canCompleteScene: true,
          completionActionDisabled: false,
          completionReviewAvailable: false,
          contextActionDisabled: false,
          contextActionLabel: 'Контекст сцены: 12%',
          isDirectionActionDisabled: false,
          isModelActionDisabled: false,
          isResetSceneActionDisabled: false,
          isRoleActionDisabled: false,
          lengthSignals: lengthSignals(),
          modelActionLabel: 'Модель A',
          onCompleteScene,
          onContextOpen: vi.fn(),
          onDirectionOpen: vi.fn(),
          onModelOpen: vi.fn(),
          onOpenCodex: vi.fn(),
          onOpenCompletionReview: vi.fn(),
          onResetSceneOpen: vi.fn(),
          onRoleOpen: vi.fn(),
          onSceneCheckpointsOpen: vi.fn(),
          onSubjectiveProposalInboxOpen: vi.fn(),
          pendingCompletionReviewAvailable: false,
          sceneCheckpointActionLabel: 'Сводки сцены: 0',
          sceneCheckpointReviewCount: 0,
          pendingSubjectiveProposalActionLabel: 'Ревью психики: 0',
          pendingSubjectiveProposalCount: 0,
          playerRoleLabel: 'Анна',
          sceneDirectionLabel: 'не задан',
          sessionPhase: 'playing',
          title: 'Утро на кухне',
        }}
        transcript={{
          choicePendingForMessageId: null,
          isLoading: false,
          isReadOnly: false,
          latestAssistantId: 'assistant-1',
          messages: [message()],
          onGenerateChoices,
          onOpenDebug: vi.fn(),
          onOpenTrace: vi.fn(),
          onRegenerateNarratorTurn: vi.fn(),
          onRetryNarratorTurn: vi.fn(),
          onSelectChoice: vi.fn(),
          regeneratePendingForMessageId: null,
          retryPendingForMessageId: null,
        }}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Утро на кухне' })).toBeInTheDocument();
    expect(screen.getByText('Анна ставит чашку на стол.')).toBeInTheDocument();
    expect(screen.getByText('Trace dialog placeholder')).toBeInTheDocument();
    expect(screen.getByLabelText('Действие игрока')).toHaveValue('Я спрашиваю Анну про записку.');
    const toolbar = screen.getByRole('toolbar', { name: 'Инструменты сцены' });

    fireEvent.click(within(toolbar).getByRole('button', { name: 'Завершить сцену' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сгенерировать варианты' }));
    fireEvent.click(screen.getByRole('button', { name: 'Отправить действие' }));

    expect(onCompleteScene).toHaveBeenCalledTimes(1);
    expect(onGenerateChoices).toHaveBeenCalledWith(message());
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

function emptyDialogs() {
  return {
    context: {
      isOpen: false,
      onClose: vi.fn(),
      state: null,
    },
    debug: {
      message: null,
      onApplySubjectiveProposal: vi.fn(),
      onClose: vi.fn(),
      onRejectSubjectiveProposal: vi.fn(),
      subjectiveProposalError: null,
      subjectiveProposalPendingAction: null,
      subjectiveProposalPendingProposalId: null,
    },
    role: {
      characters: [],
      error: null,
      isOpen: false,
      isSaving: false,
      onCancel: vi.fn(),
      onCharacterChange: vi.fn(),
      onModeChange: vi.fn(),
      onRoleChange: vi.fn(),
      onSave: vi.fn(),
      role: null,
    },
    direction: {
      direction: null,
      error: null,
      isOpen: false,
      isSaving: false,
      onCancel: vi.fn(),
      onDirectionChange: vi.fn(),
      onSave: vi.fn(),
    },
    model: {
      currentModelId: null,
      isOpen: false,
      isSaving: false,
      models: [],
      onClose: vi.fn(),
      onSelect: vi.fn(),
    },
    npcSampling: {
      isOpen: false,
      npcs: [],
      onClose: vi.fn(),
      projectId: 'project-1',
    },
    sceneControl: {
      isOpen: false,
      npcs: [],
      onClose: vi.fn(),
      projectId: 'project-1',
      sessionId: 'scene-1',
    },
    regenerate: {
      error: null,
      isOpen: false,
      isSaving: false,
      onClose: vi.fn(),
      onSubmit: vi.fn(),
    },
    resetScene: {
      error: null,
      isOpen: false,
      isResetting: false,
      onCancel: vi.fn(),
      onConfirm: vi.fn(),
    },
    editTurn: {
      error: null,
      initialContent: '',
      isOpen: false,
      isSaving: false,
      onClose: vi.fn(),
      onSubmit: vi.fn(),
    },
    sceneCheckpoints: {
      checkpoints: [],
      error: null,
      isLoading: false,
      isOpen: false,
      isRefreshing: false,
      onApprove: vi.fn(),
      onClose: vi.fn(),
      onExclude: vi.fn(),
      onRegenerate: vi.fn(),
      onUpdate: vi.fn(),
      reviewError: null,
      reviewPendingAction: null,
      reviewPendingCheckpointId: null,
    },
    subjectiveInbox: {
      error: null,
      isLoading: false,
      isOpen: false,
      isRefreshing: false,
      onApply: vi.fn(),
      onClose: vi.fn(),
      onReject: vi.fn(),
      onSourceFilterChange: vi.fn(),
      proposals: [],
      reviewError: null,
      reviewPendingAction: null,
      reviewPendingProposalId: null,
      sourceFilter: 'all' as const,
      storyEntityLabelById: new Map<string, string>(),
    },
    trace: {
      dialog: <div>Trace dialog placeholder</div>,
    },
  };
}

function lengthSignals(overrides: Partial<SceneLengthSignals> = {}): SceneLengthSignals {
  return {
    assistantCharCount: 120,
    assistantWordCount: 18,
    durationMinutes: 5,
    stateDeltaCount: 2,
    status: 'watch',
    targetUnit: 'turns',
    targetValue: 4,
    userTurnCount: 3,
    ...overrides,
  };
}

function message(overrides: Partial<Message> = {}): Message {
  return {
    id: 'assistant-1',
    projectId: 'project-1',
    sessionId: 'scene-1',
    orderIndex: 0,
    role: 'assistant',
    status: 'complete',
    content: 'Анна ставит чашку на стол.',
    metadata: {},
    tokenCount: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function playerRole(overrides: Partial<ScenePlayerRoleDraft> = {}): ScenePlayerRoleDraft {
  return {
    playerRoleEntityId: 'anna',
    playerRoleInstructions: 'Игрок решает, что Анна делает открыто.',
    playerRoleLabel: 'Анна',
    playerRoleMode: 'character',
    ...overrides,
  };
}
