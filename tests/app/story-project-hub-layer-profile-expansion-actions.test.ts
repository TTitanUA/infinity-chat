import { describe, expect, it, vi } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import { runStoryHubLayerProfileExpansionFlow } from '@features/story/story-project-hub-layer-profile-expansion-actions';
import { getStoryHubLayerExtractionConfig } from '@features/story/story-project-hub-layer-extraction-config';
import type {
  StoryHubLayerProfile,
  StoryHubLayerProfileExpansionInput,
  StoryHubLayerProfileExpansionResult,
  StoryHubLayerProfileSession,
} from '@features/story/story-project-hub-layer-profile-runner';
import type { StoryProfileFieldForParsing } from '@features/story/story-project-hub-layer-parsers';
import type {
  StoryLayerExtractionCandidate,
  StoryProfileFieldForPrompt,
} from '@features/story/story-project-hub-layer-prompts';

type ProfileField = StoryProfileFieldForPrompt & StoryProfileFieldForParsing;

const assistantSettings = (
  overrides: Partial<IpcResponse<'projectAiChats:getSettings'>> = {},
): IpcResponse<'projectAiChats:getSettings'> => ({
  chatKey: 'story-layer-characters',
  chatModelId: 'model-chat',
  createdAt: '2026-06-07T00:00:00.000Z',
  id: 'settings-1',
  projectId: 'project-1',
  providerId: 'provider-local',
  settings: {},
  temperature: 0.7,
  topP: 1,
  updatedAt: '2026-06-07T00:00:00.000Z',
  ...overrides,
});

const candidate = (
  overrides: Partial<StoryLayerExtractionCandidate> = {},
): StoryLayerExtractionCandidate => ({
  evidence: 'Алиса спорит с Марком.',
  id: 'candidate-alice',
  label: 'Алиса',
  name: 'Алиса',
  ...overrides,
});

const profileField = (overrides: Partial<ProfileField> = {}): ProfileField => ({
  description: '',
  fieldType: 'text',
  isEnabled: true,
  isRequired: false,
  key: 'role',
  label: 'Роль',
  promptHint: '',
  sortOrder: 10,
  storagePath: 'attributes.role',
  valueFormat: 'plain',
  ...overrides,
});

const profile = (overrides: Partial<StoryHubLayerProfile> = {}): StoryHubLayerProfile => ({
  attributes: { name: 'Алиса' },
  candidateId: 'candidate-alice',
  label: 'Алиса',
  profileProse: 'Алиса держит конфликт сцены.',
  summary: 'держит конфликт',
  ...overrides,
});

describe('story-project-hub-layer-profile-expansion-actions', () => {
  it('runs layer profile expansion dependencies and applies progress plus result states', async () => {
    const config = getStoryHubLayerExtractionConfig('characters');
    const selectedCandidate = candidate();
    const calls: string[] = [];
    const sessions: StoryHubLayerProfileSession[] = [{ id: 'session-existing' }];
    const fields = [profileField()];
    const setPipeline = vi.fn((value: unknown) => {
      calls.push(`pipeline:${JSON.stringify(value)}`);
    });
    const setIsBusy = vi.fn((value: false) => {
      calls.push(`busy:${String(value)}`);
    });
    const runProfileExpansion = vi.fn(
      async (
        input: StoryHubLayerProfileExpansionInput<StoryHubLayerProfileSession>,
      ): Promise<StoryHubLayerProfileExpansionResult> => {
        input.onProgress?.({
          candidate: selectedCandidate,
          done: 0,
          total: 1,
        });

        return {
          profiles: [profile()],
          status: 'profiles',
        };
      },
    );

    await runStoryHubLayerProfileExpansionFlow({
      config,
      createCreativeRuntimeSettings: (settings) => settings,
      createLowPrecisionRuntimeSettings: (settings) => settings,
      draftMarkdown: 'Алиса спорит с Марком.',
      ensureAssistantSession: vi.fn(async () => ({ id: 'session-1' })),
      getAssistantSettings: vi.fn(async () => assistantSettings()),
      listProfileFields: vi.fn(async () => fields),
      listSessions: vi.fn(async () => sessions),
      pipelineState: {
        candidates: [selectedCandidate],
        selectedIds: [selectedCandidate.id],
      },
      project: { title: 'Тихий город' },
      projectId: 'project-1',
      runProfileExpansion,
      selectedCandidates: [selectedCandidate],
      sendToolMessage: vi.fn(),
      setIsBusy,
      setPipeline,
      updateSessionPrompt: vi.fn(async () => undefined),
    });

    expect(runProfileExpansion).toHaveBeenCalledWith(
      expect.objectContaining({
        assistantSettings: expect.objectContaining({ chatKey: 'story-layer-characters' }),
        config,
        draftMarkdown: 'Алиса спорит с Марком.',
        profileFields: fields,
        project: { title: 'Тихий город' },
        projectId: 'project-1',
        selectedCandidates: [selectedCandidate],
        sessions,
      }),
    );
    expect(setPipeline).toHaveBeenNthCalledWith(1, {
      candidates: [selectedCandidate],
      currentLabel: 'Алиса',
      done: 0,
      selectedIds: [selectedCandidate.id],
      stage: 'expanding',
      total: 1,
    });
    expect(setPipeline).toHaveBeenNthCalledWith(2, {
      profiles: [profile()],
      selectedIds: ['candidate-alice'],
      stage: 'review',
    });
    expect(setIsBusy).toHaveBeenCalledWith(false);
    expect(calls.at(-1)).toBe('busy:false');
  });

  it('applies the layer profile failure state when expansion throws', async () => {
    const config = getStoryHubLayerExtractionConfig('groups');
    const setPipeline = vi.fn();
    const setIsBusy = vi.fn();

    await runStoryHubLayerProfileExpansionFlow({
      config,
      createCreativeRuntimeSettings: (settings) => settings,
      createLowPrecisionRuntimeSettings: (settings) => settings,
      draftMarkdown: 'Семья Максима спорит из-за тайны.',
      ensureAssistantSession: vi.fn(async () => ({ id: 'session-1' })),
      getAssistantSettings: vi.fn(async () => assistantSettings({ chatKey: config.chatKey })),
      listProfileFields: vi.fn(async () => []),
      listSessions: vi.fn(async () => []),
      pipelineState: {
        candidates: [candidate({ id: 'candidate-family', label: 'Семья', name: 'Семья' })],
        selectedIds: ['candidate-family'],
      },
      project: { title: 'Тихий город' },
      projectId: 'project-1',
      runProfileExpansion: vi.fn(async () => {
        throw new Error('runner failed');
      }),
      selectedCandidates: [candidate({ id: 'candidate-family', label: 'Семья', name: 'Семья' })],
      sendToolMessage: vi.fn(),
      setIsBusy,
      setPipeline,
      updateSessionPrompt: vi.fn(async () => undefined),
    });

    expect(setPipeline).toHaveBeenCalledWith({
      message: 'Не удалось подготовить профили групп.',
      stage: 'error',
    });
    expect(setIsBusy).toHaveBeenCalledWith(false);
  });
});
