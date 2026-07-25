import {
  chatStreamEventSchema,
  copilotStreamEventSchema,
  ipcContracts,
  type IpcChannel,
  type IpcEnvelope,
  type IpcRequest,
  type IpcResponse,
  type JsonValue,
  storyStreamEventSchema,
} from '@shared/ipc';
import { redactJournalValue } from '@main/observability/redact';
import type {
  ClearJournalEntriesInput,
  JournalEntry,
  ListJournalEntriesInput,
  RecordJournalEntryInput,
} from '@main/observability/journal-service';
import type { BackendServices } from '@main/services';
import { toUserFacingError } from './error-mapping';

export type IpcMainLike = {
  readonly handle: (
    channel: string,
    listener: (event: unknown, payload: unknown) => Promise<IpcEnvelope<unknown>>,
  ) => void;
  readonly removeHandler: (channel: string) => void;
};

export type IpcEventLike = {
  readonly sender?: {
    readonly send: (channel: string, payload: unknown) => void;
  };
};

export type DomainHandler = (
  payload: unknown,
  event: IpcEventLike,
) => Promise<IpcEnvelope<unknown>>;

export type DomainHandlerMap = Record<IpcChannel, DomainHandler>;

export type NativeFileDialogAdapter = {
  readonly showOpenFileDialog: (
    event: IpcEventLike,
  ) => Promise<{ readonly canceled: boolean; readonly filePaths: readonly string[] }>;
};

export type IpcHandlerAdapters = {
  readonly nativeFiles?: NativeFileDialogAdapter;
};

type FileRegistrationService = BackendServices['files'] & {
  readonly registerLocalFiles: (input: {
    readonly projectId: string;
    readonly sessionId: string | null;
    readonly localPaths: readonly string[];
  }) => Promise<IpcResponse<'files:selectAndRegister'>>;
};

function ok<T>(data: T): IpcEnvelope<T> {
  return { ok: true, data };
}

function getFileRegistrationService(services: BackendServices): FileRegistrationService {
  if ('registerLocalFiles' in services.files) {
    return services.files as FileRegistrationService;
  }

  throw new Error('File registration service is unavailable.');
}

export function createHandlers(
  services: BackendServices,
  adapters: IpcHandlerAdapters,
): DomainHandlerMap {
  return {
    'setup:getStatus': async (payload) => {
      ipcContracts['setup:getStatus'].input.parse(payload);
      return ok(await services.setup.getStatus());
    },
    'setup:complete': async (payload) =>
      ok(await services.setup.complete(ipcContracts['setup:complete'].input.parse(payload))),
    'settings:get': async (payload) =>
      ok(await services.appSettings.get(ipcContracts['settings:get'].input.parse(payload))),
    'settings:set': async (payload) =>
      ok(await services.appSettings.set(ipcContracts['settings:set'].input.parse(payload))),
    'projects:list': async (payload) => {
      return ok(await services.projects.list(ipcContracts['projects:list'].input.parse(payload)));
    },
    'projects:get': async (payload) =>
      ok(await services.projects.get(ipcContracts['projects:get'].input.parse(payload))),
    'projects:create': async (payload) =>
      ok(await services.projects.create(ipcContracts['projects:create'].input.parse(payload))),
    'projects:createChat': async (payload) =>
      ok(
        await services.projects.createChat(
          ipcContracts['projects:createChat'].input.parse(payload),
        ),
      ),
    'projects:createStory': async (payload) =>
      ok(
        await services.projects.createStory(
          ipcContracts['projects:createStory'].input.parse(payload),
        ),
      ),
    'projects:selectStoryTemplate': async (payload) =>
      ok(
        await services.projects.selectStoryTemplate(
          ipcContracts['projects:selectStoryTemplate'].input.parse(payload),
        ),
      ),
    'projects:updateStoryDraft': async (payload) =>
      ok(
        await services.projects.updateStoryDraft(
          ipcContracts['projects:updateStoryDraft'].input.parse(payload),
        ),
      ),
    'projects:updateStoryParameters': async (payload) =>
      ok(
        await services.projects.updateStoryParameters(
          ipcContracts['projects:updateStoryParameters'].input.parse(payload),
        ),
      ),
    'projects:updateStoryCanvasLayout': async (payload) =>
      ok(
        await services.projects.updateStoryCanvasLayout(
          ipcContracts['projects:updateStoryCanvasLayout'].input.parse(payload),
        ),
      ),
    'projectAiChats:getSettings': async (payload) =>
      ok(
        await services.projectAiChats.getSettings(
          ipcContracts['projectAiChats:getSettings'].input.parse(payload),
        ),
      ),
    'projectAiChats:updateSettings': async (payload) =>
      ok(
        await services.projectAiChats.updateSettings(
          ipcContracts['projectAiChats:updateSettings'].input.parse(payload),
        ),
      ),
    'projectAiChats:listSettings': async (payload) =>
      ok(
        await services.projectAiChats.listSettings(
          ipcContracts['projectAiChats:listSettings'].input.parse(payload),
        ),
      ),
    'projectAiChats:deleteSettings': async (payload) =>
      ok(
        await services.projectAiChats.deleteSettings(
          ipcContracts['projectAiChats:deleteSettings'].input.parse(payload),
        ),
      ),
    'projects:updateDetails': async (payload) =>
      ok(
        await services.projects.updateDetails(
          ipcContracts['projects:updateDetails'].input.parse(payload),
        ),
      ),
    'projects:delete': async (payload) =>
      ok(await services.projects.delete(ipcContracts['projects:delete'].input.parse(payload))),
    'projects:getConfiguration': async (payload) =>
      ok(
        await services.projects.getConfiguration(
          ipcContracts['projects:getConfiguration'].input.parse(payload),
        ),
      ),
    'projects:updateConfiguration': async (payload) =>
      ok(
        await services.projects.updateConfiguration(
          ipcContracts['projects:updateConfiguration'].input.parse(payload),
        ),
      ),
    'sessions:list': async (payload) =>
      ok(await services.sessions.list(ipcContracts['sessions:list'].input.parse(payload))),
    'sessions:get': async (payload) =>
      ok(await services.sessions.get(ipcContracts['sessions:get'].input.parse(payload))),
    'sessions:create': async (payload) =>
      ok(await services.sessions.create(ipcContracts['sessions:create'].input.parse(payload))),
    'sessions:update': async (payload) =>
      ok(await services.sessions.update(ipcContracts['sessions:update'].input.parse(payload))),
    'sessions:delete': async (payload) =>
      ok(await services.sessions.delete(ipcContracts['sessions:delete'].input.parse(payload))),
    'storyScenes:create': async (payload) =>
      ok(
        await services.storyScenes.create(ipcContracts['storyScenes:create'].input.parse(payload)),
      ),
    'storyScenes:updatePreparation': async (payload) =>
      ok(
        await services.storyScenes.updatePreparation(
          ipcContracts['storyScenes:updatePreparation'].input.parse(payload),
        ),
      ),
    'storyScenes:draftInitialGoals': async (payload) =>
      ok(
        await services.storyScenes.draftInitialGoals(
          ipcContracts['storyScenes:draftInitialGoals'].input.parse(payload),
        ),
      ),
    'storyScenes:getLiveSceneState': async (payload) =>
      ok(
        await services.storyScenes.getLiveSceneState(
          ipcContracts['storyScenes:getLiveSceneState'].input.parse(payload),
        ),
      ),
    'storyScenes:applyGmStateEdit': async (payload) =>
      ok(
        await services.storyScenes.applyGmStateEdit(
          ipcContracts['storyScenes:applyGmStateEdit'].input.parse(payload),
        ),
      ),
    'storyScenes:changeSceneLocation': async (payload) =>
      ok(
        await services.storyScenes.changeSceneLocation(
          ipcContracts['storyScenes:changeSceneLocation'].input.parse(payload),
        ),
      ),
    'storyScenes:addSceneCharacter': async (payload) =>
      ok(
        await services.storyScenes.addSceneCharacter(
          ipcContracts['storyScenes:addSceneCharacter'].input.parse(payload),
        ),
      ),
    'storyScenes:listSceneRevisions': async (payload) =>
      ok(
        await services.storyScenes.listSceneRevisions(
          ipcContracts['storyScenes:listSceneRevisions'].input.parse(payload),
        ),
      ),
    'storyScenes:revertScene': async (payload) =>
      ok(
        await services.storyScenes.revertScene(
          ipcContracts['storyScenes:revertScene'].input.parse(payload),
        ),
      ),
    'storyScenes:updatePlayerRole': async (payload) =>
      ok(
        await services.storyScenes.updatePlayerRole(
          ipcContracts['storyScenes:updatePlayerRole'].input.parse(payload),
        ),
      ),
    'storyScenes:updateSceneDirection': async (payload) =>
      ok(
        await services.storyScenes.updateSceneDirection(
          ipcContracts['storyScenes:updateSceneDirection'].input.parse(payload),
        ),
      ),
    'storyScenes:updateSceneActorTuning': async (payload) =>
      ok(
        await services.storyScenes.updateSceneActorTuning(
          ipcContracts['storyScenes:updateSceneActorTuning'].input.parse(payload),
        ),
      ),
    'storyScenes:confirmPreparation': async (payload) =>
      ok(
        await services.storyScenes.confirmPreparation(
          ipcContracts['storyScenes:confirmPreparation'].input.parse(payload),
        ),
      ),
    'storyScenes:resetGenerated': async (payload) =>
      ok(
        await services.storyScenes.resetGenerated(
          ipcContracts['storyScenes:resetGenerated'].input.parse(payload),
        ),
      ),
    'storyScenes:complete': async (payload) =>
      ok(
        await services.storyScenes.complete(
          ipcContracts['storyScenes:complete'].input.parse(payload),
        ),
      ),
    'storyScenes:startCompletionGathering': async (payload) =>
      ok(
        await services.storyScenes.startCompletionGathering(
          ipcContracts['storyScenes:startCompletionGathering'].input.parse(payload),
        ),
      ),
    'storyScenes:runCompletionSection': async (payload) =>
      ok(
        await services.storyScenes.runCompletionSection(
          ipcContracts['storyScenes:runCompletionSection'].input.parse(payload),
        ),
      ),
    'storyScenes:cancelCompletionGathering': async (payload) =>
      ok(
        await services.storyScenes.cancelCompletionGathering(
          ipcContracts['storyScenes:cancelCompletionGathering'].input.parse(payload),
        ),
      ),
    'storyScenes:finalizeCompletionGathering': async (payload) =>
      ok(
        await services.storyScenes.finalizeCompletionGathering(
          ipcContracts['storyScenes:finalizeCompletionGathering'].input.parse(payload),
        ),
      ),
    'storyScenes:getCompletionReview': async (payload) =>
      ok(
        await services.storyScenes.getCompletionReview(
          ipcContracts['storyScenes:getCompletionReview'].input.parse(payload),
        ),
      ),
    'storyScenes:applyCompletionReview': async (payload) =>
      ok(
        await services.storyScenes.applyCompletionReview(
          ipcContracts['storyScenes:applyCompletionReview'].input.parse(payload),
        ),
      ),
    'storyScenes:applyCompletionReviewStep': async (payload) =>
      ok(
        await services.storyScenes.applyCompletionReviewStep(
          ipcContracts['storyScenes:applyCompletionReviewStep'].input.parse(payload),
        ),
      ),
    'storyScenes:regenerateCompletionSummary': async (payload) =>
      ok(
        await services.storyScenes.regenerateCompletionSummary(
          ipcContracts['storyScenes:regenerateCompletionSummary'].input.parse(payload),
        ),
      ),
    'storyScenes:regenerateCompletionMemoryReflection': async (payload) =>
      ok(
        await services.storyScenes.regenerateCompletionMemoryReflection(
          ipcContracts['storyScenes:regenerateCompletionMemoryReflection'].input.parse(payload),
        ),
      ),
    'storyScenes:regenerateCompletionCanonFact': async (payload) =>
      ok(
        await services.storyScenes.regenerateCompletionCanonFact(
          ipcContracts['storyScenes:regenerateCompletionCanonFact'].input.parse(payload),
        ),
      ),
    'storyScenes:regenerateCompletionStoryline': async (payload) =>
      ok(
        await services.storyScenes.regenerateCompletionStoryline(
          ipcContracts['storyScenes:regenerateCompletionStoryline'].input.parse(payload),
        ),
      ),
    'storyScenes:regenerateCompletionRelationChange': async (payload) =>
      ok(
        await services.storyScenes.regenerateCompletionRelationChange(
          ipcContracts['storyScenes:regenerateCompletionRelationChange'].input.parse(payload),
        ),
      ),
    'storyScenes:regenerateCompletionAttributeChange': async (payload) =>
      ok(
        await services.storyScenes.regenerateCompletionAttributeChange(
          ipcContracts['storyScenes:regenerateCompletionAttributeChange'].input.parse(payload),
        ),
      ),
    'storyScenes:regenerateCompletionBeliefChange': async (payload) =>
      ok(
        await services.storyScenes.regenerateCompletionBeliefChange(
          ipcContracts['storyScenes:regenerateCompletionBeliefChange'].input.parse(payload),
        ),
      ),
    'storyScenes:regenerateCompletionPhantomChange': async (payload) =>
      ok(
        await services.storyScenes.regenerateCompletionPhantomChange(
          ipcContracts['storyScenes:regenerateCompletionPhantomChange'].input.parse(payload),
        ),
      ),
    'storyScenes:finalizeCompletionReview': async (payload) =>
      ok(
        await services.storyScenes.finalizeCompletionReview(
          ipcContracts['storyScenes:finalizeCompletionReview'].input.parse(payload),
        ),
      ),
    'storySceneCheckpoints:list': async (payload) =>
      ok(
        await services.storySceneCheckpoints.list(
          ipcContracts['storySceneCheckpoints:list'].input.parse(payload),
        ),
      ),
    'storySceneCheckpoints:update': async (payload) =>
      ok(
        await services.storySceneCheckpoints.update(
          ipcContracts['storySceneCheckpoints:update'].input.parse(payload),
        ),
      ),
    'storySceneCheckpoints:approve': async (payload) =>
      ok(
        await services.storySceneCheckpoints.approve(
          ipcContracts['storySceneCheckpoints:approve'].input.parse(payload),
        ),
      ),
    'storySceneCheckpoints:exclude': async (payload) =>
      ok(
        await services.storySceneCheckpoints.exclude(
          ipcContracts['storySceneCheckpoints:exclude'].input.parse(payload),
        ),
      ),
    'storySceneCheckpoints:regenerate': async (payload) =>
      ok(
        await services.storySceneCheckpoints.regenerate(
          ipcContracts['storySceneCheckpoints:regenerate'].input.parse(payload),
        ),
      ),
    'storyReadiness:getChecklist': async (payload) =>
      ok(
        await services.storyReadiness.getChecklist(
          ipcContracts['storyReadiness:getChecklist'].input.parse(payload),
        ),
      ),
    'storyCodex:listEntityKinds': async (payload) => {
      ipcContracts['storyCodex:listEntityKinds'].input.parse(payload);
      return ok(await services.storyCodex.listEntityKinds());
    },
    'storyCodex:listEntities': async (payload) =>
      ok(
        await services.storyCodex.listEntities(
          ipcContracts['storyCodex:listEntities'].input.parse(payload),
        ),
      ),
    'storyCodex:createEntity': async (payload) =>
      ok(
        await services.storyCodex.createEntity(
          ipcContracts['storyCodex:createEntity'].input.parse(payload),
        ),
      ),
    'storyCodex:updateEntity': async (payload) =>
      ok(
        await services.storyCodex.updateEntity(
          ipcContracts['storyCodex:updateEntity'].input.parse(payload),
        ),
      ),
    'storyCodex:archiveEntity': async (payload) =>
      ok(
        await services.storyCodex.archiveEntity(
          ipcContracts['storyCodex:archiveEntity'].input.parse(payload),
        ),
      ),
    'storyCodex:listEntityPerspectives': async (payload) =>
      ok(
        await services.storyCodex.listEntityPerspectives(
          ipcContracts['storyCodex:listEntityPerspectives'].input.parse(payload),
        ),
      ),
    'storyCodex:revealAttribute': async (payload) =>
      ok(
        await services.storyCodex.revealAttribute(
          ipcContracts['storyCodex:revealAttribute'].input.parse(payload),
        ),
      ),
    'storyCodex:authorRelationPerspective': async (payload) =>
      ok(
        await services.storyCodex.authorRelationPerspective(
          ipcContracts['storyCodex:authorRelationPerspective'].input.parse(payload),
        ),
      ),
    'storyCodex:authorCharacterBelief': async (payload) =>
      ok(
        await services.storyCodex.authorCharacterBelief(
          ipcContracts['storyCodex:authorCharacterBelief'].input.parse(payload),
        ),
      ),
    'storyCodex:updateEntityPerspective': async (payload) =>
      ok(
        await services.storyCodex.updateEntityPerspective(
          ipcContracts['storyCodex:updateEntityPerspective'].input.parse(payload),
        ),
      ),
    'storyCodex:deleteEntityPerspective': async (payload) =>
      ok(
        await services.storyCodex.deleteEntityPerspective(
          ipcContracts['storyCodex:deleteEntityPerspective'].input.parse(payload),
        ),
      ),
    'storyCodex:listProfileFields': async (payload) =>
      ok(
        await services.storyCodex.listProfileFields(
          ipcContracts['storyCodex:listProfileFields'].input.parse(payload),
        ),
      ),
    'storyCodex:createProfileField': async (payload) =>
      ok(
        await services.storyCodex.createProfileField(
          ipcContracts['storyCodex:createProfileField'].input.parse(payload),
        ),
      ),
    'storyCodex:updateProfileField': async (payload) =>
      ok(
        await services.storyCodex.updateProfileField(
          ipcContracts['storyCodex:updateProfileField'].input.parse(payload),
        ),
      ),
    'storyCodex:listProfileFieldGroups': async (payload) =>
      ok(
        await services.storyCodex.listProfileFieldGroups(
          ipcContracts['storyCodex:listProfileFieldGroups'].input.parse(payload),
        ),
      ),
    'storyCodex:createProfileFieldGroup': async (payload) =>
      ok(
        await services.storyCodex.createProfileFieldGroup(
          ipcContracts['storyCodex:createProfileFieldGroup'].input.parse(payload),
        ),
      ),
    'storyCodex:renameProfileFieldGroup': async (payload) =>
      ok(
        await services.storyCodex.renameProfileFieldGroup(
          ipcContracts['storyCodex:renameProfileFieldGroup'].input.parse(payload),
        ),
      ),
    'storyCodex:deleteProfileFieldGroup': async (payload) =>
      ok(
        await services.storyCodex.deleteProfileFieldGroup(
          ipcContracts['storyCodex:deleteProfileFieldGroup'].input.parse(payload),
        ),
      ),
    'storyCodex:reorderProfileFieldGroups': async (payload) =>
      ok(
        await services.storyCodex.reorderProfileFieldGroups(
          ipcContracts['storyCodex:reorderProfileFieldGroups'].input.parse(payload),
        ),
      ),
    'storyLibrary:listTemplates': async (payload) =>
      ok(
        await services.storyAttributeLibrary.listTemplates(
          ipcContracts['storyLibrary:listTemplates'].input.parse(payload),
        ),
      ),
    'storyLibrary:createTemplate': async (payload) =>
      ok(
        await services.storyAttributeLibrary.createTemplate(
          ipcContracts['storyLibrary:createTemplate'].input.parse(payload),
        ),
      ),
    'storyLibrary:updateTemplate': async (payload) =>
      ok(
        await services.storyAttributeLibrary.updateTemplate(
          ipcContracts['storyLibrary:updateTemplate'].input.parse(payload),
        ),
      ),
    'storyLibrary:deleteTemplate': async (payload) =>
      ok(
        await services.storyAttributeLibrary.deleteTemplate(
          ipcContracts['storyLibrary:deleteTemplate'].input.parse(payload),
        ),
      ),
    'storyLibrary:assist': async (payload) =>
      ok(
        await services.storyAttributeLibrary.assist(
          ipcContracts['storyLibrary:assist'].input.parse(payload),
        ),
      ),
    'storyLibrary:listGroups': async (payload) =>
      ok(
        await services.storyAttributeLibrary.listGroups(
          ipcContracts['storyLibrary:listGroups'].input.parse(payload),
        ),
      ),
    'storyLibrary:createGroup': async (payload) =>
      ok(
        await services.storyAttributeLibrary.createGroup(
          ipcContracts['storyLibrary:createGroup'].input.parse(payload),
        ),
      ),
    'storyLibrary:renameGroup': async (payload) =>
      ok(
        await services.storyAttributeLibrary.renameGroup(
          ipcContracts['storyLibrary:renameGroup'].input.parse(payload),
        ),
      ),
    'storyLibrary:deleteGroup': async (payload) =>
      ok(
        await services.storyAttributeLibrary.deleteGroup(
          ipcContracts['storyLibrary:deleteGroup'].input.parse(payload),
        ),
      ),
    'storyLibrary:reorderGroups': async (payload) =>
      ok(
        await services.storyAttributeLibrary.reorderGroups(
          ipcContracts['storyLibrary:reorderGroups'].input.parse(payload),
        ),
      ),
    'storyCodex:listEvents': async (payload) =>
      ok(
        await services.storyCodex.listEvents(
          ipcContracts['storyCodex:listEvents'].input.parse(payload),
        ),
      ),
    'storyCodex:createEvent': async (payload) =>
      ok(
        await services.storyCodex.createEvent(
          ipcContracts['storyCodex:createEvent'].input.parse(payload),
        ),
      ),
    'storyCodex:updateEvent': async (payload) =>
      ok(
        await services.storyCodex.updateEvent(
          ipcContracts['storyCodex:updateEvent'].input.parse(payload),
        ),
      ),
    'storyCodex:archiveEvent': async (payload) =>
      ok(
        await services.storyCodex.archiveEvent(
          ipcContracts['storyCodex:archiveEvent'].input.parse(payload),
        ),
      ),
    'storyCodex:listRelations': async (payload) =>
      ok(
        await services.storyCodex.listRelations(
          ipcContracts['storyCodex:listRelations'].input.parse(payload),
        ),
      ),
    'storyCodex:createRelation': async (payload) =>
      ok(
        await services.storyCodex.createRelation(
          ipcContracts['storyCodex:createRelation'].input.parse(payload),
        ),
      ),
    'storyCodex:updateRelation': async (payload) =>
      ok(
        await services.storyCodex.updateRelation(
          ipcContracts['storyCodex:updateRelation'].input.parse(payload),
        ),
      ),
    'storyCodex:archiveRelation': async (payload) =>
      ok(
        await services.storyCodex.archiveRelation(
          ipcContracts['storyCodex:archiveRelation'].input.parse(payload),
        ),
      ),
    'storyCodex:listRelationHistory': async (payload) =>
      ok(
        await services.storyCodex.listRelationHistory(
          ipcContracts['storyCodex:listRelationHistory'].input.parse(payload),
        ),
      ),
    'storyCodex:listAttributeHistory': async (payload) =>
      ok(
        await services.storyCodex.listAttributeHistory(
          ipcContracts['storyCodex:listAttributeHistory'].input.parse(payload),
        ),
      ),
    'copilot:ensureLibraryScope': async (payload) => {
      ipcContracts['copilot:ensureLibraryScope'].input.parse(payload);
      return ok(await services.copilot.ensureLibraryScope());
    },
    'copilot:createThread': async (payload) =>
      ok(
        await services.copilot.createThread(
          ipcContracts['copilot:createThread'].input.parse(payload),
        ),
      ),
    'copilot:listThreads': async (payload) =>
      ok(
        await services.copilot.listThreads(
          ipcContracts['copilot:listThreads'].input.parse(payload),
        ),
      ),
    'copilot:closeThread': async (payload) =>
      ok(
        await services.copilot.closeThread(
          ipcContracts['copilot:closeThread'].input.parse(payload),
        ),
      ),
    'copilot:deleteThread': async (payload) =>
      ok(
        await services.copilot.deleteThread(
          ipcContracts['copilot:deleteThread'].input.parse(payload),
        ),
      ),
    'copilot:createProposal': async (payload) =>
      ok(
        await services.copilot.createProposal(
          ipcContracts['copilot:createProposal'].input.parse(payload),
        ),
      ),
    'copilot:listProposals': async (payload) =>
      ok(
        await services.copilot.listProposals(
          ipcContracts['copilot:listProposals'].input.parse(payload),
        ),
      ),
    'copilot:applyProposal': async (payload) =>
      ok(
        await services.copilot.applyProposal(
          ipcContracts['copilot:applyProposal'].input.parse(payload),
        ),
      ),
    'copilot:rejectProposal': async (payload) =>
      ok(
        await services.copilot.rejectProposal(
          ipcContracts['copilot:rejectProposal'].input.parse(payload),
        ),
      ),
    'copilot:sendTurn': async (payload, event) => {
      const sender = event.sender;

      if (!sender) {
        throw new Error('Copilot stream sender is unavailable.');
      }

      return ok(
        await services.copilot.sendTurn(
          ipcContracts['copilot:sendTurn'].input.parse(payload),
          (streamEvent) => {
            sender.send('copilot:streamEvent', copilotStreamEventSchema.parse(streamEvent));
          },
        ),
      );
    },
    'copilot:cancelTurn': async (payload) =>
      ok(
        await services.copilot.cancelTurn(
          ipcContracts['copilot:cancelTurn'].input.parse(payload),
        ),
      ),
    'copilot:regenerateTurn': async (payload, event) => {
      const sender = event.sender;

      if (!sender) {
        throw new Error('Copilot stream sender is unavailable.');
      }

      return ok(
        await services.copilot.regenerateTurn(
          ipcContracts['copilot:regenerateTurn'].input.parse(payload),
          (streamEvent) => {
            sender.send('copilot:streamEvent', copilotStreamEventSchema.parse(streamEvent));
          },
        ),
      );
    },
    'messages:listRecent': async (payload) =>
      ok(
        await services.messages.listRecent(
          ipcContracts['messages:listRecent'].input.parse(payload),
        ),
      ),
    'messages:listPage': async (payload) =>
      ok(await services.messages.listPage(ipcContracts['messages:listPage'].input.parse(payload))),
    'messages:getAround': async (payload) =>
      ok(
        await services.messages.getAround(ipcContracts['messages:getAround'].input.parse(payload)),
      ),
    'messages:search': async (payload) =>
      ok(await services.messages.search(ipcContracts['messages:search'].input.parse(payload))),
    'messages:append': async (payload) =>
      ok(await services.messages.append(ipcContracts['messages:append'].input.parse(payload))),
    'messages:update': async (payload) =>
      ok(await services.messages.update(ipcContracts['messages:update'].input.parse(payload))),
    'messages:delete': async (payload) =>
      ok(await services.messages.delete(ipcContracts['messages:delete'].input.parse(payload))),
    'messages:deleteAfter': async (payload) =>
      ok(
        await services.messages.deleteAfter(
          ipcContracts['messages:deleteAfter'].input.parse(payload),
        ),
      ),
    'messageTraces:get': async (payload) =>
      ok(await services.messageTraces.get(ipcContracts['messageTraces:get'].input.parse(payload))),
    'chatRuntime:sendMessage': async (payload, event) => {
      const sender = event.sender;

      if (!sender) {
        throw new Error('Chat runtime stream sender is unavailable.');
      }

      return ok(
        await services.chatRuntime.sendMessage(
          ipcContracts['chatRuntime:sendMessage'].input.parse(payload),
          (streamEvent) => {
            sender.send('chatRuntime:streamEvent', chatStreamEventSchema.parse(streamEvent));
          },
        ),
      );
    },
    'chatRuntime:rollbackToMessage': async (payload, event) => {
      const sender = event.sender;

      if (!sender) {
        throw new Error('Chat runtime stream sender is unavailable.');
      }

      return ok(
        await services.chatRuntime.rollbackToMessage(
          ipcContracts['chatRuntime:rollbackToMessage'].input.parse(payload),
          (streamEvent) => {
            sender.send('chatRuntime:streamEvent', chatStreamEventSchema.parse(streamEvent));
          },
        ),
      );
    },
    'chatRuntime:regenerateAssistantMessage': async (payload, event) => {
      const sender = event.sender;

      if (!sender) {
        throw new Error('Chat runtime stream sender is unavailable.');
      }

      return ok(
        await services.chatRuntime.regenerateAssistantMessage(
          ipcContracts['chatRuntime:regenerateAssistantMessage'].input.parse(payload),
          (streamEvent) => {
            sender.send('chatRuntime:streamEvent', chatStreamEventSchema.parse(streamEvent));
          },
        ),
      );
    },
    'chatRuntime:getContextState': async (payload) =>
      ok(
        await services.chatRuntime.getContextState(
          ipcContracts['chatRuntime:getContextState'].input.parse(payload),
        ),
      ),
    'storyRuntime:sendTurn': async (payload, event) => {
      const sender = event.sender;

      if (!sender) {
        throw new Error('Story runtime stream sender is unavailable.');
      }

      return ok(
        await services.storyRuntime.sendTurn(
          ipcContracts['storyRuntime:sendTurn'].input.parse(payload),
          (streamEvent) => {
            sender.send('storyRuntime:streamEvent', storyStreamEventSchema.parse(streamEvent));
          },
        ),
      );
    },
    'storyRuntime:playTurnSync': async (payload) => {
      const input = ipcContracts['storyRuntime:playTurnSync'].input.parse(payload);
      const result = await services.storyRuntime.playTurnSync(input);
      const trace = await services.messageTraces.get({
        sessionId: input.sessionId,
        assistantMessageId: result.assistantMessage.id,
      });

      return ok({ result, trace });
    },
    'storyRuntime:advanceScene': async (payload) => {
      const input = ipcContracts['storyRuntime:advanceScene'].input.parse(payload);
      const result = await services.storyRuntime.advanceScene(input);
      const trace = await services.messageTraces.get({
        sessionId: input.sessionId,
        assistantMessageId: result.assistantMessage.id,
      });

      return ok({ result, trace });
    },
    'storyRuntime:cancelTurn': async (payload) =>
      ok(
        await services.storyRuntime.cancelTurn(
          ipcContracts['storyRuntime:cancelTurn'].input.parse(payload),
        ),
      ),
    'storyRuntime:generateChoices': async (payload) =>
      ok(
        await services.storyRuntime.generateChoices(
          ipcContracts['storyRuntime:generateChoices'].input.parse(payload),
        ),
      ),
    'storyRuntime:rollbackToMessage': async (payload, event) => {
      const sender = event.sender;

      if (!sender) {
        throw new Error('Story runtime stream sender is unavailable.');
      }

      return ok(
        await services.storyRuntime.rollbackToMessage(
          ipcContracts['storyRuntime:rollbackToMessage'].input.parse(payload),
          (streamEvent) => {
            sender.send('storyRuntime:streamEvent', storyStreamEventSchema.parse(streamEvent));
          },
        ),
      );
    },
    'storyRuntime:regenerateAssistantMessage': async (payload, event) => {
      const sender = event.sender;

      if (!sender) {
        throw new Error('Story runtime stream sender is unavailable.');
      }

      return ok(
        await services.storyRuntime.regenerateAssistantMessage(
          ipcContracts['storyRuntime:regenerateAssistantMessage'].input.parse(payload),
          (streamEvent) => {
            sender.send('storyRuntime:streamEvent', storyStreamEventSchema.parse(streamEvent));
          },
        ),
      );
    },
    'storyRuntime:getContextState': async (payload) =>
      ok(
        await services.storyRuntime.getContextState(
          ipcContracts['storyRuntime:getContextState'].input.parse(payload),
        ),
      ),
    'storyRuntime:getCharacterSceneKnowledge': async (payload) =>
      ok(
        await services.storyRuntime.getCharacterSceneKnowledge(
          ipcContracts['storyRuntime:getCharacterSceneKnowledge'].input.parse(payload),
        ),
      ),
    'storyRuntime:recallCharacterMemories': async (payload) =>
      ok(
        await services.storyRuntime.recallCharacterMemories(
          ipcContracts['storyRuntime:recallCharacterMemories'].input.parse(payload),
        ),
      ),
    'storyRuntime:listPendingSubjectiveProposals': async (payload) =>
      ok(
        await services.storyRuntime.listPendingSubjectiveProposals(
          ipcContracts['storyRuntime:listPendingSubjectiveProposals'].input.parse(payload),
        ),
      ),
    'storyRuntime:approveSubjectiveProposal': async (payload) =>
      ok(
        await services.storyRuntime.approveSubjectiveProposal(
          ipcContracts['storyRuntime:approveSubjectiveProposal'].input.parse(payload),
        ),
      ),
    'storyRuntime:rejectSubjectiveProposal': async (payload) =>
      ok(
        await services.storyRuntime.rejectSubjectiveProposal(
          ipcContracts['storyRuntime:rejectSubjectiveProposal'].input.parse(payload),
        ),
      ),
    'storyRuntime:applySubjectiveProposal': async (payload) =>
      ok(
        await services.storyRuntime.applySubjectiveProposal(
          ipcContracts['storyRuntime:applySubjectiveProposal'].input.parse(payload),
        ),
      ),
    'providers:list': async (payload) => {
      ipcContracts['providers:list'].input.parse(payload);
      return ok(await services.providers.list());
    },
    'providers:listModels': async (payload) =>
      ok(
        await services.providers.listModels(
          ipcContracts['providers:listModels'].input.parse(payload),
        ),
      ),
    'providers:saveOpenAiCompatible': async (payload) =>
      ok(
        await services.providers.saveOpenAiCompatible(
          ipcContracts['providers:saveOpenAiCompatible'].input.parse(payload),
        ),
      ),
    'providers:updateOpenAiCompatible': async (payload) =>
      ok(
        await services.providers.updateOpenAiCompatible(
          ipcContracts['providers:updateOpenAiCompatible'].input.parse(payload),
        ),
      ),
    'providers:setEnabled': async (payload) =>
      ok(
        await services.providers.setEnabled(
          ipcContracts['providers:setEnabled'].input.parse(payload),
        ),
      ),
    'providers:probeOpenAiCompatible': async (payload) =>
      ok(
        await services.providers.probeOpenAiCompatible(
          ipcContracts['providers:probeOpenAiCompatible'].input.parse(payload),
        ),
      ),
    'providers:syncModels': async (payload) =>
      ok(
        await services.providers.syncModels(
          ipcContracts['providers:syncModels'].input.parse(payload),
        ),
      ),
    'models:getDefaultSelection': async (payload) => {
      ipcContracts['models:getDefaultSelection'].input.parse(payload);
      return ok(await services.models.getDefaultSelection());
    },
    'models:setDefaultSelection': async (payload) =>
      ok(
        await services.models.setDefaultSelection(
          ipcContracts['models:setDefaultSelection'].input.parse(payload),
        ),
      ),
    'models:setDefaultProvider': async (payload) =>
      ok(
        await services.models.setDefaultProvider(
          ipcContracts['models:setDefaultProvider'].input.parse(payload),
        ),
      ),
    'models:getProviderSelections': async (payload) =>
      ok(
        await services.models.getProviderSelections(
          ipcContracts['models:getProviderSelections'].input.parse(payload),
        ),
      ),
    'models:addProviderModel': async (payload) =>
      ok(
        await services.models.addProviderModel(
          ipcContracts['models:addProviderModel'].input.parse(payload),
        ),
      ),
    'models:updateProviderModel': async (payload) =>
      ok(
        await services.models.updateProviderModel(
          ipcContracts['models:updateProviderModel'].input.parse(payload),
        ),
      ),
    'models:removeProviderModelSelection': async (payload) =>
      ok(
        await services.models.removeProviderModelSelection(
          ipcContracts['models:removeProviderModelSelection'].input.parse(payload),
        ),
      ),
    'models:setDefaultProviderModel': async (payload) =>
      ok(
        await services.models.setDefaultProviderModel(
          ipcContracts['models:setDefaultProviderModel'].input.parse(payload),
        ),
      ),
    'health:get': async (payload) => {
      ipcContracts['health:get'].input.parse(payload);
      return ok(await services.health.get());
    },
    'journal:list': async (payload) => {
      const parsed = ipcContracts['journal:list'].input.parse(payload);
      const entries = await services.journal.list(normalizeJournalListInput(parsed));

      return ok({
        entries: entries.map(mapJournalEntryDto),
        nextCursor: null,
      });
    },
    'journal:clear': async (payload) => {
      const parsed = ipcContracts['journal:clear'].input.parse(payload);

      return ok({
        deletedCount: await services.journal.clear(normalizeJournalClearInput(parsed)),
      });
    },
    'files:listProjectFiles': async (payload) =>
      ok(
        await services.files.listProjectFiles(
          ipcContracts['files:listProjectFiles'].input.parse(payload),
        ),
      ),
    'files:selectAndRegister': async (payload, event) => {
      const parsed = ipcContracts['files:selectAndRegister'].input.parse(payload);

      if (adapters.nativeFiles === undefined) {
        throw new Error('Native file dialog is unavailable.');
      }

      const selection = await adapters.nativeFiles.showOpenFileDialog(event);

      if (selection.canceled || selection.filePaths.length === 0) {
        return ok({ cancelled: true, files: [], rejected: [] });
      }

      return ok(
        await getFileRegistrationService(services).registerLocalFiles({
          projectId: parsed.projectId,
          sessionId: parsed.sessionId ?? null,
          localPaths: selection.filePaths,
        }),
      );
    },
    'memory:listActive': async (payload) =>
      ok(await services.memory.listActive(ipcContracts['memory:listActive'].input.parse(payload))),
    'memory:createManual': async (payload) =>
      ok(
        await services.memory.createManual(
          ipcContracts['memory:createManual'].input.parse(payload),
        ),
      ),
    'memory:listProjectMemory': async (payload) =>
      ok(
        await services.memory.listProjectMemory(
          ipcContracts['memory:listProjectMemory'].input.parse(payload),
        ),
      ),
    'memory:listItemHistory': async (payload) =>
      ok(
        await services.memory.listItemHistory(
          ipcContracts['memory:listItemHistory'].input.parse(payload),
        ),
      ),
    'memory:update': async (payload) =>
      ok(await services.memory.update(ipcContracts['memory:update'].input.parse(payload))),
    'memory:delete': async (payload) =>
      ok(await services.memory.delete(ipcContracts['memory:delete'].input.parse(payload))),
    'memory:listCandidates': async (payload) =>
      ok(
        await services.memory.listCandidates(
          ipcContracts['memory:listCandidates'].input.parse(payload),
        ),
      ),
    'memory:approveCandidate': async (payload) =>
      ok(
        await services.memory.approveCandidate(
          ipcContracts['memory:approveCandidate'].input.parse(payload),
        ),
      ),
    'memory:rejectCandidate': async (payload) =>
      ok(
        await services.memory.rejectCandidate(
          ipcContracts['memory:rejectCandidate'].input.parse(payload),
        ),
      ),
    'memory:extractCandidates': async (payload) =>
      ok(
        await services.memory.extractCandidates(
          ipcContracts['memory:extractCandidates'].input.parse(payload),
        ),
      ),
    'memory:refreshSummary': async (payload) =>
      ok(
        await services.memory.refreshSummary(
          ipcContracts['memory:refreshSummary'].input.parse(payload),
        ),
      ),
    'memory:reindex': async (payload) => {
      ipcContracts['memory:reindex'].input.parse(payload);
      return ok(await services.memory.reindex());
    },
    'memory:listEvents': async (payload) =>
      ok(await services.memory.listEvents(ipcContracts['memory:listEvents'].input.parse(payload))),
    'jobs:create': async (payload) =>
      ok(await services.jobs.create(ipcContracts['jobs:create'].input.parse(payload))),
    'jobs:update': async (payload) =>
      ok(await services.jobs.update(ipcContracts['jobs:update'].input.parse(payload))),
    'jobs:listActive': async (payload) => {
      ipcContracts['jobs:listActive'].input.parse(payload);
      return ok(await services.jobs.listActive());
    },
  };
}

/**
 * Execute a single domain channel: validate output, journal, map errors.
 * Transport-neutral — reused by both the Electron IPC loop and the HTTP/SSE adapter.
 */
export async function executeChannel(
  services: BackendServices,
  handlers: DomainHandlerMap,
  channel: IpcChannel,
  payload: unknown,
  event: IpcEventLike,
): Promise<IpcEnvelope<unknown>> {
  const startedAt = Date.now();

  try {
    const envelope = await handlers[channel](payload, event);

    if (!envelope.ok) {
      return envelope;
    }

    const parsed = ok(ipcContracts[channel].output.parse(envelope.data));
    recordIpcJournal(services, channel, {
      level: 'debug',
      source: 'ipc',
      area: 'ipc',
      event: 'ipc.request.completed',
      message: `IPC request completed: ${channel}`,
      durationMs: Date.now() - startedAt,
      details: { channel },
    });

    return parsed;
  } catch (error) {
    recordIpcJournal(services, channel, {
      level: 'error',
      source: 'ipc',
      area: 'ipc',
      event: 'ipc.request.failed',
      message: `IPC request failed: ${channel}`,
      durationMs: Date.now() - startedAt,
      details: { channel },
      error,
    });

    return {
      ok: false,
      error: toUserFacingError(error),
    };
  }
}

export function registerIpcHandlers(
  ipcMain: IpcMainLike,
  services: BackendServices,
  adapters: IpcHandlerAdapters = {},
): () => void {
  const handlers = createHandlers(services, adapters);
  const channels = Object.keys(handlers) as IpcChannel[];

  for (const channel of channels) {
    ipcMain.handle(channel, (event, payload) =>
      executeChannel(services, handlers, channel, payload, event as IpcEventLike),
    );
  }

  return () => {
    for (const channel of channels) {
      ipcMain.removeHandler(channel);
    }
  };
}

function mapJournalEntryDto(entry: JournalEntry): IpcResponse<'journal:list'>['entries'][number] {
  return {
    id: entry.id,
    createdAt: entry.createdAt,
    level: entry.level,
    source: entry.source,
    area: entry.area,
    event: entry.event,
    message: redactJournalValue(entry.message),
    projectId: entry.projectId ?? null,
    sessionId: entry.sessionId ?? null,
    fileId: entry.fileId ?? null,
    jobId: entry.jobId ?? null,
    providerId: entry.providerId ?? null,
    runId: entry.runId ?? null,
    correlationId: entry.correlationId ?? null,
    durationMs: entry.durationMs ?? null,
    details: redactJournalValue(entry.details) as JsonValue,
    payload:
      entry.payload === undefined ? null : (redactJournalValue(entry.payload) as JsonValue | null),
    error: entry.error === undefined ? null : (redactJournalValue(entry.error) as JsonValue | null),
  };
}

function normalizeJournalListInput(input: IpcRequest<'journal:list'>): ListJournalEntriesInput {
  return {
    ...(input.levels === undefined ? {} : { levels: input.levels }),
    ...(input.areas === undefined ? {} : { areas: input.areas }),
    ...(input.sources === undefined ? {} : { sources: input.sources }),
    ...(input.runId === undefined ? {} : { runId: input.runId }),
    ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
    ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
    ...(input.query === undefined ? {} : { query: input.query }),
    ...(input.since === undefined ? {} : { since: input.since }),
    ...(input.until === undefined ? {} : { until: input.until }),
    ...(input.limit === undefined ? {} : { limit: input.limit }),
  };
}

function normalizeJournalClearInput(input: IpcRequest<'journal:clear'>): ClearJournalEntriesInput {
  return {
    ...(input.levels === undefined ? {} : { levels: input.levels }),
    ...(input.olderThan === undefined ? {} : { olderThan: input.olderThan }),
  };
}

function recordIpcJournal(
  services: BackendServices,
  channel: IpcChannel,
  input: RecordJournalEntryInput,
): void {
  if (channel.startsWith('journal:')) {
    return;
  }

  void services.journal.record(input).catch((error: unknown) => {
    console.warn('Journal record failed.', error);
  });
}
