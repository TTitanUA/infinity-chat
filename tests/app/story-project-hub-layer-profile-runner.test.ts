import { describe, expect, it, vi } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  STORY_EXTRACTION_LANGUAGE_RULE,
  applyStoryExtractionRunConfigPatch,
  createDefaultStoryExtractionRunConfig,
} from '@features/story/story-extraction-run-config';
import { getStoryHubLayerExtractionConfig } from '@features/story/story-project-hub-layer-extraction-config';
import { runStoryHubLayerProfileExpansion } from '@features/story/story-project-hub-layer-profile-runner';
import type {
  StoryLayerExtractionCandidate,
  StoryProfileFieldForPrompt,
} from '@features/story/story-project-hub-layer-prompts';

type ProfileField = StoryProfileFieldForPrompt & {
  readonly storagePath: string;
};

const assistantSettings = (
  overrides: Partial<IpcResponse<'projectAiChats:getSettings'>> = {},
): IpcResponse<'projectAiChats:getSettings'> => ({
  chatKey: 'story-layer-groups',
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
  evidence: 'Черновик описывает семью как устойчивую группу.',
  id: 'candidate-family',
  label: 'Семья Максима',
  name: 'Семья Максима',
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

describe('story-project-hub-layer-profile-runner', () => {
  it('runs prose and normalization passes while preserving selected candidate identity', async () => {
    const config = getStoryHubLayerExtractionConfig('groups');
    const selectedCandidate = candidate();
    const ensureAssistantSession = vi.fn(async () => ({ id: 'session-1' }));
    const updateSessionPrompt = vi.fn(async () => undefined);
    const onProgress = vi.fn();
    const sendToolMessage = vi
      .fn()
      .mockResolvedValueOnce({
        assistantMessage: {
          content: 'Семья Максима задает домашнее давление и держит тайну.',
        },
      })
      .mockResolvedValueOnce({
        assistantMessage: {
          content: JSON.stringify({
            tool: 'groups.normalize_profile',
            group: {
              name: 'модельное имя',
              role: 'домашнее давление',
              sourceNodeId: 'wrong-source',
              summary: '',
            },
          }),
        },
      });

    const runConfig = applyStoryExtractionRunConfigPatch(createDefaultStoryExtractionRunConfig(), {
      customInstruction: 'Все реплики строго на русском.',
      temperature: 0.55,
    });
    const result = await runStoryHubLayerProfileExpansion({
      assistantSettings: assistantSettings(),
      config,
      createLowPrecisionRuntimeSettings: (settings) =>
        settings === undefined ? undefined : { ...settings, temperature: 0.2 },
      draftMarkdown: 'Семья Максима держится вместе, но спорит из-за старой тайны.',
      ensureAssistantSession,
      onProgress,
      profileFields: [profileField()],
      project: { title: 'Тихий город' },
      projectId: 'project-1',
      runConfig,
      selectedCandidates: [selectedCandidate],
      sendToolMessage,
      sessions: [{ id: 'session-existing' }],
      updateSessionPrompt,
    });

    expect(result).toMatchObject({
      profiles: [
        {
          candidateId: 'candidate-family',
          label: 'Семья Максима',
          profileProse: 'Семья Максима задает домашнее давление и держит тайну.',
          summary: 'домашнее давление',
        },
      ],
      status: 'profiles',
    });
    expect(result.status === 'profiles' ? result.profiles[0]?.attributes : {}).toMatchObject({
      name: 'Семья Максима',
      role: 'домашнее давление',
      sourceNodeId: 'candidate-family',
      storyGroupProfileVersion: 1,
    });
    expect(ensureAssistantSession).toHaveBeenCalledWith(
      expect.objectContaining({
        layerId: 'groups',
        projectId: 'project-1',
        sessionKind: 'story-layer-groups',
        sessionTitle: 'AI слой: группы',
      }),
    );
    expect(onProgress).toHaveBeenCalledWith({
      candidate: selectedCandidate,
      done: 0,
      total: 1,
    });
    expect(updateSessionPrompt).toHaveBeenCalledTimes(2);
    expect(sendToolMessage).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        content: 'Составь подробный профиль группы: Семья Максима',
        runtimeSettings: expect.objectContaining({ temperature: 0.55 }),
        sessionId: 'session-1',
      }),
    );
    expect(sendToolMessage).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        content: 'Нормализуй профиль группы: Семья Максима',
        runtimeSettings: expect.objectContaining({ temperature: 0.2 }),
        sessionId: 'session-1',
      }),
    );

    const proseSystemPrompt = updateSessionPrompt.mock.calls[0]?.[0]?.systemPrompt ?? '';
    const normalizeSystemPrompt = updateSessionPrompt.mock.calls[1]?.[0]?.systemPrompt ?? '';

    expect(proseSystemPrompt).toContain(STORY_EXTRACTION_LANGUAGE_RULE);
    expect(proseSystemPrompt).toContain('Все реплики строго на русском.');
    expect(normalizeSystemPrompt).toContain(STORY_EXTRACTION_LANGUAGE_RULE);
    expect(normalizeSystemPrompt).not.toContain('Все реплики строго на русском.');
  });

  it('returns the layer empty-profile message when normalization yields no profiles', async () => {
    const config = getStoryHubLayerExtractionConfig('storylines');
    const result = await runStoryHubLayerProfileExpansion({
      assistantSettings: null,
      config,
      createLowPrecisionRuntimeSettings: (settings) => settings,
      draftMarkdown: 'Максим хочет вернуть доверие сестры.',
      ensureAssistantSession: vi.fn(async () => ({ id: 'session-1' })),
      profileFields: [],
      project: { title: 'Тихий город' },
      projectId: 'project-1',
      selectedCandidates: [candidate({ id: 'candidate-trust', name: 'Доверие', label: 'Доверие' })],
      sendToolMessage: vi
        .fn()
        .mockResolvedValueOnce({ assistantMessage: { content: 'profile prose' } })
        .mockResolvedValueOnce({ assistantMessage: { content: 'без JSON' } }),
      sessions: [],
      updateSessionPrompt: vi.fn(async () => undefined),
    });

    expect(result).toEqual({
      message: 'AI не вернул структурированные карточки линий истории.',
      status: 'empty',
    });
  });
});
