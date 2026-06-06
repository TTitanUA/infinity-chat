import { describe, expect, it, vi } from 'vitest';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import { getStoryHubLayerExtractionConfig } from '@features/story/story-project-hub-layer-extraction-config';
import { persistStoryHubLayerProfiles } from '@features/story/story-project-hub-layer-profile-persistence';
import type { StoryHubLayerProfile } from '@features/story/story-project-hub-layer-profile-runner';

const profile = (overrides: Partial<StoryHubLayerProfile> = {}): StoryHubLayerProfile => ({
  attributes: {
    members_summary: 'Максим, Алина, бабушка и дедушка.',
    name: 'Семья Максима',
    profileStatus: 'candidate',
  },
  candidateId: 'candidate-family',
  label: 'Семья Максима',
  profileProse: 'Семья Максима держится вместе, но спорит из-за старой тайны.',
  summary: 'Семейная группа летних каникул.',
  ...overrides,
});

const storyEntity = (
  overrides: Partial<IpcResponse<'storyCodex:createEntity'>> = {},
): IpcResponse<'storyCodex:createEntity'> => ({
  attributes: {},
  createdAt: '2026-06-07T00:00:00.000Z',
  id: 'entity-family',
  kindId: 'faction',
  label: 'Семья Максима',
  projectId: 'project-1',
  refSlug: 'GR_FAMILY_1',
  status: 'active',
  summary: 'Семейная группа летних каникул.',
  updatedAt: '2026-06-07T00:00:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

describe('story-project-hub-layer-profile-persistence', () => {
  it('maps selected layer profiles into createEntity inputs and success message', async () => {
    const config = getStoryHubLayerExtractionConfig('groups');
    const selectedProfiles = [
      profile(),
      profile({
        attributes: { name: 'Дворовая компания', profileStatus: 'candidate' },
        candidateId: 'candidate-friends',
        label: 'Дворовая компания',
        profileProse: 'Компания местных детей.',
        summary: 'Местные друзья.',
      }),
    ];
    const createEntity = vi
      .fn<
        [IpcRequest<'storyCodex:createEntity'>],
        Promise<IpcResponse<'storyCodex:createEntity'>>
      >()
      .mockResolvedValueOnce(storyEntity())
      .mockResolvedValueOnce(
        storyEntity({
          id: 'entity-friends',
          label: 'Дворовая компания',
          refSlug: 'GR_FRIENDS_1',
          summary: 'Местные друзья.',
        }),
      );

    const result = await persistStoryHubLayerProfiles({
      config,
      createEntity,
      profiles: selectedProfiles,
      projectId: 'project-1',
    });

    expect(result).toEqual({
      createdEntities: [
        expect.objectContaining({ id: 'entity-family' }),
        expect.objectContaining({ id: 'entity-friends' }),
      ],
      successMessage: 'Создано групп: 2',
    });
    expect(createEntity).toHaveBeenNthCalledWith(1, {
      attributes: {
        members_summary: 'Максим, Алина, бабушка и дедушка.',
        name: 'Семья Максима',
        profileStatus: 'candidate',
      },
      kindId: 'faction',
      label: 'Семья Максима',
      projectId: 'project-1',
      summary: 'Семейная группа летних каникул.',
      visibility: 'assistant-visible',
    });
    expect(createEntity).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        attributes: { name: 'Дворовая компания', profileStatus: 'candidate' },
        kindId: 'faction',
        label: 'Дворовая компания',
        projectId: 'project-1',
        summary: 'Местные друзья.',
        visibility: 'assistant-visible',
      }),
    );
    expect(JSON.stringify(createEntity.mock.calls.map(([input]) => input))).not.toMatch(
      /candidateId|profileProse/u,
    );
  });

  it('propagates createEntity failures for Hub layer-specific error handling', async () => {
    await expect(
      persistStoryHubLayerProfiles({
        config: getStoryHubLayerExtractionConfig('characters'),
        createEntity: vi.fn(async () => {
          throw new Error('database unavailable');
        }),
        profiles: [profile({ label: 'Максим', summary: 'Главный герой.' })],
        projectId: 'project-1',
      }),
    ).rejects.toThrow('database unavailable');
  });
});
