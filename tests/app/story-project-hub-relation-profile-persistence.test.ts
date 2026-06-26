import { describe, expect, it, vi } from 'vitest';
import type { IpcRequest, IpcResponse } from '@shared/ipc';
import { persistStoryHubRelationProfiles } from '@features/story/story-project-hub-relation-profile-persistence';
import type { StoryHubRelationProfile } from '@features/story/story-project-hub-relation-profile-runner';

const profile = (overrides: Partial<StoryHubRelationProfile> = {}): StoryHubRelationProfile => ({
  attributes: {
    dynamics: 'забота и постоянное ворчание',
    profileStatus: 'candidate',
    tension: 'семейные тайны не проговариваются',
  },
  candidateId: 'relation-grandma-grandpa',
  label: 'Бабушка и дедушка',
  profileProse: 'Их связь держится на быте, привычке и старой недосказанности.',
  relationType: 'супруги',
  secret: false,
  sourceEntityId: 'character-grandma',
  sourcePerspective: null,
  summary: 'Бабушка и дедушка давно вместе, но спорят о прошлом.',
  targetEntityId: 'character-grandpa',
  targetPerspective: null,
  ...overrides,
});

const storyRelation = (
  overrides: Partial<IpcResponse<'storyCodex:createRelation'>> = {},
): IpcResponse<'storyCodex:createRelation'> => ({
  attributes: {},
  createdAt: '2026-06-07T00:00:00.000Z',
  id: 'relation-grandma-grandpa',
  projectId: 'project-1',
  relationType: 'супруги',
  reachJson: { all: true, holders: [] },
  sourceEntityId: 'character-grandma',
  status: 'active',
  targetEntityId: 'character-grandpa',
  updatedAt: '2026-06-07T00:00:00.000Z',
  ...overrides,
});

describe('story-project-hub-relation-profile-persistence', () => {
  it('maps selected relation profiles into createRelation inputs and success message', async () => {
    const selectedProfiles = [
      profile(),
      profile({
        attributes: { dynamics: 'детская команда', profileStatus: 'candidate' },
        candidateId: 'relation-maxim-alina',
        label: 'Максим и Алина',
        profileProse: 'Брат и сестра спорят, но прикрывают друг друга.',
        relationType: 'брат и сестра',
        sourceEntityId: 'character-maxim',
        summary: 'Максим и Алина действуют как семейная команда.',
        targetEntityId: 'character-alina',
      }),
    ];
    const createRelation = vi
      .fn<
        [IpcRequest<'storyCodex:createRelation'>],
        Promise<IpcResponse<'storyCodex:createRelation'>>
      >()
      .mockResolvedValueOnce(storyRelation())
      .mockResolvedValueOnce(
        storyRelation({
          id: 'relation-maxim-alina',
          relationType: 'брат и сестра',
          sourceEntityId: 'character-maxim',
          targetEntityId: 'character-alina',
        }),
      );

    const result = await persistStoryHubRelationProfiles({
      createRelation,
      profiles: selectedProfiles,
      projectId: 'project-1',
    });

    expect(result).toEqual({
      createdRelations: [
        expect.objectContaining({ id: 'relation-grandma-grandpa' }),
        expect.objectContaining({ id: 'relation-maxim-alina' }),
      ],
      successMessage: 'Создано связей: 2',
    });
    expect(createRelation).toHaveBeenNthCalledWith(1, {
      attributes: {
        dynamics: 'забота и постоянное ворчание',
        profileStatus: 'candidate',
        tension: 'семейные тайны не проговариваются',
      },
      projectId: 'project-1',
      reachJson: { all: true, holders: [] },
      relationType: 'супруги',
      sourceEntityId: 'character-grandma',
      targetEntityId: 'character-grandpa',
    });
    expect(createRelation).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        attributes: { dynamics: 'детская команда', profileStatus: 'candidate' },
        projectId: 'project-1',
        reachJson: { all: true, holders: [] },
        relationType: 'брат и сестра',
        sourceEntityId: 'character-maxim',
        targetEntityId: 'character-alina',
      }),
    );
    expect(JSON.stringify(createRelation.mock.calls.map(([input]) => input))).not.toMatch(
      /candidateId|label|profileProse|summary/u,
    );
  });

  it('passes the secret reach and seeds both per-side perspectives into L2', async () => {
    const createRelation = vi.fn(async () =>
      storyRelation({ reachJson: { all: false, holders: [] } }),
    );
    const authorPerspective = vi.fn(async (input: IpcRequest<'storyCodex:authorRelationPerspective'>) => ({
      ...input,
      band: input.band ?? null,
    }));

    await persistStoryHubRelationProfiles({
      authorPerspective,
      createRelation,
      profiles: [
        profile({
          secret: true,
          sourcePerspective: { band: 2, summary: 'Бабушка опекает деда.' },
          targetPerspective: { band: -1, summary: 'Дед ворчит на опеку.' },
        }),
      ],
      projectId: 'project-1',
    });

    expect(createRelation).toHaveBeenCalledWith(
      expect.objectContaining({ reachJson: { all: false, holders: [] } }),
    );
    expect(authorPerspective).toHaveBeenCalledTimes(2);
    expect(authorPerspective).toHaveBeenCalledWith({
      projectId: 'project-1',
      holderEntityId: 'character-grandma',
      targetEntityId: 'character-grandpa',
      summary: 'Бабушка опекает деда.',
      band: 2,
    });
    expect(authorPerspective).toHaveBeenCalledWith({
      projectId: 'project-1',
      holderEntityId: 'character-grandpa',
      targetEntityId: 'character-grandma',
      summary: 'Дед ворчит на опеку.',
      band: -1,
    });
  });

  it('skips perspective writes when no perspective summary was proposed', async () => {
    const authorPerspective = vi.fn(async (input: IpcRequest<'storyCodex:authorRelationPerspective'>) => ({
      ...input,
      band: input.band ?? null,
    }));

    await persistStoryHubRelationProfiles({
      authorPerspective,
      createRelation: vi.fn(async () => storyRelation()),
      profiles: [profile()],
      projectId: 'project-1',
    });

    expect(authorPerspective).not.toHaveBeenCalled();
  });

  it('propagates createRelation failures for Hub relation-specific error handling', async () => {
    await expect(
      persistStoryHubRelationProfiles({
        createRelation: vi.fn(async () => {
          throw new Error('relation database unavailable');
        }),
        profiles: [profile()],
        projectId: 'project-1',
      }),
    ).rejects.toThrow('relation database unavailable');
  });
});
