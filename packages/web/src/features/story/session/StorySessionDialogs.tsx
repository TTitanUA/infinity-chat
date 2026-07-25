import type { ComponentProps, JSX, ReactNode } from 'react';
import type { ContextUsageDialog } from '@features/chat/ContextUsageDialog';
import { ContextUsageDialog as ContextUsageDialogComponent } from '@features/chat/ContextUsageDialog';
import { StorySceneCheckpointDialog } from '../StorySceneCheckpointDialog';
import { StoryStageSamplingDialog } from '../StoryStageSamplingDialog';
import { StoryDebugDialog } from './StoryDebugDialog';
import { StoryEditTurnDialog } from './StoryEditTurnDialog';
import { StorySceneControlDialog } from './StorySceneControlDialog';
import { StoryRegenerateNarratorDialog } from './StoryRegenerateNarratorDialog';
import { StorySessionResetSceneDialog } from './StorySessionResetSceneDialog';
import { StorySceneDirectionDialog } from './StorySceneDirectionDialog';
import { StorySceneModelDialog } from './StorySceneModelDialog';
import { StoryScenePlayerRoleDialog } from './StoryScenePlayerRoleDialog';
import { StorySubjectiveProposalInboxDialog } from './StorySubjectiveProposalInboxDialog';

export type StorySessionDialogsProps = {
  readonly context: Omit<ComponentProps<typeof ContextUsageDialog>, 'state'> & {
    readonly isOpen: boolean;
    readonly state: ComponentProps<typeof ContextUsageDialog>['state'] | null;
  };
  readonly debug: {
    readonly message: ComponentProps<typeof StoryDebugDialog>['message'] | null;
    readonly messages: ComponentProps<typeof StoryDebugDialog>['messages'];
    readonly onApplySubjectiveProposal: ComponentProps<
      typeof StoryDebugDialog
    >['onApplySubjectiveProposal'];
    readonly onClose: ComponentProps<typeof StoryDebugDialog>['onClose'];
    readonly onRejectSubjectiveProposal: ComponentProps<
      typeof StoryDebugDialog
    >['onRejectSubjectiveProposal'];
    readonly subjectiveProposalError: ComponentProps<
      typeof StoryDebugDialog
    >['subjectiveProposalError'];
    readonly subjectiveProposalPendingAction: ComponentProps<
      typeof StoryDebugDialog
    >['subjectiveProposalPendingAction'];
    readonly subjectiveProposalPendingProposalId: ComponentProps<
      typeof StoryDebugDialog
    >['subjectiveProposalPendingProposalId'];
  };
  readonly role: Omit<ComponentProps<typeof StoryScenePlayerRoleDialog>, 'role'> & {
    readonly isOpen: boolean;
    readonly role: ComponentProps<typeof StoryScenePlayerRoleDialog>['role'] | null;
  };
  readonly direction: Omit<ComponentProps<typeof StorySceneDirectionDialog>, 'direction'> & {
    readonly isOpen: boolean;
    readonly direction: ComponentProps<typeof StorySceneDirectionDialog>['direction'] | null;
  };
  readonly model: ComponentProps<typeof StorySceneModelDialog> & {
    readonly isOpen: boolean;
  };
  readonly npcSampling: ComponentProps<typeof StoryStageSamplingDialog> & {
    readonly isOpen: boolean;
  };
  readonly sceneControl: ComponentProps<typeof StorySceneControlDialog> & {
    readonly isOpen: boolean;
  };
  readonly regenerate: ComponentProps<typeof StoryRegenerateNarratorDialog> & {
    readonly isOpen: boolean;
  };
  readonly resetScene: ComponentProps<typeof StorySessionResetSceneDialog> & {
    readonly isOpen: boolean;
  };
  readonly editTurn: ComponentProps<typeof StoryEditTurnDialog> & {
    readonly isOpen: boolean;
  };
  readonly sceneCheckpoints: ComponentProps<typeof StorySceneCheckpointDialog> & {
    readonly isOpen: boolean;
  };
  readonly subjectiveInbox: ComponentProps<typeof StorySubjectiveProposalInboxDialog> & {
    readonly isOpen: boolean;
  };
  readonly trace: {
    readonly dialog: ReactNode;
  };
};

export function StorySessionDialogs({
  context,
  debug,
  direction,
  editTurn,
  model,
  npcSampling,
  regenerate,
  resetScene,
  role,
  sceneCheckpoints,
  sceneControl,
  subjectiveInbox,
  trace,
}: StorySessionDialogsProps): JSX.Element {
  return (
    <>
      {debug.message ? <StoryDebugDialog {...debug} message={debug.message} /> : null}
      {sceneCheckpoints.isOpen ? <StorySceneCheckpointDialog {...sceneCheckpoints} /> : null}
      {subjectiveInbox.isOpen ? <StorySubjectiveProposalInboxDialog {...subjectiveInbox} /> : null}
      {context.isOpen && context.state !== null ? (
        <ContextUsageDialogComponent onClose={context.onClose} state={context.state} />
      ) : null}
      {role.isOpen && role.role !== null ? (
        <StoryScenePlayerRoleDialog {...role} role={role.role} />
      ) : null}
      {direction.isOpen && direction.direction !== null ? (
        <StorySceneDirectionDialog {...direction} direction={direction.direction} />
      ) : null}
      {model.isOpen ? <StorySceneModelDialog {...model} /> : null}
      {npcSampling.isOpen ? (
        <StoryStageSamplingDialog
          npcs={npcSampling.npcs}
          onClose={npcSampling.onClose}
          projectId={npcSampling.projectId}
        />
      ) : null}
      {sceneControl.isOpen ? (
        <StorySceneControlDialog
          npcs={sceneControl.npcs}
          onCastChanged={sceneControl.onCastChanged}
          onClose={sceneControl.onClose}
          playerRoleEntityId={sceneControl.playerRoleEntityId ?? null}
          projectId={sceneControl.projectId}
          sessionId={sceneControl.sessionId}
        />
      ) : null}
      {regenerate.isOpen ? <StoryRegenerateNarratorDialog {...regenerate} /> : null}
      {resetScene.isOpen ? <StorySessionResetSceneDialog {...resetScene} /> : null}
      {editTurn.isOpen ? <StoryEditTurnDialog {...editTurn} /> : null}
      {trace.dialog}
    </>
  );
}
