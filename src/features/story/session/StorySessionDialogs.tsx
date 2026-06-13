import type { ComponentProps, JSX, ReactNode } from 'react';
import type { ContextUsageDialog } from '@features/chat/ContextUsageDialog';
import { ContextUsageDialog as ContextUsageDialogComponent } from '@features/chat/ContextUsageDialog';
import type { StorySceneCompletionReviewDialog } from '../StorySceneCompletionReviewDialog';
import { StorySceneCompletionReviewDialog as StorySceneCompletionReviewDialogComponent } from '../StorySceneCompletionReviewDialog';
import { StorySceneCheckpointDialog } from '../StorySceneCheckpointDialog';
import { StoryDebugDialog } from './StoryDebugDialog';
import { StoryRegenerateNarratorDialog } from './StoryRegenerateNarratorDialog';
import { StoryScenePlayerRoleDialog } from './StoryScenePlayerRoleDialog';
import { StorySubjectiveProposalInboxDialog } from './StorySubjectiveProposalInboxDialog';

export type StorySessionDialogsProps = {
  readonly completion: Omit<ComponentProps<typeof StorySceneCompletionReviewDialog>, 'review'> & {
    readonly isOpen: boolean;
    readonly review: ComponentProps<typeof StorySceneCompletionReviewDialog>['review'] | null;
  };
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
  readonly regenerate: ComponentProps<typeof StoryRegenerateNarratorDialog> & {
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
  completion,
  context,
  debug,
  regenerate,
  role,
  sceneCheckpoints,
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
      {regenerate.isOpen ? <StoryRegenerateNarratorDialog {...regenerate} /> : null}
      {trace.dialog}
      {completion.isOpen && completion.review !== null ? (
        <StorySceneCompletionReviewDialogComponent {...completion} review={completion.review} />
      ) : null}
    </>
  );
}
