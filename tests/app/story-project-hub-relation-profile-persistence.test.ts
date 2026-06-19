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
  sourceEntityId: 'character-grandma',
  sourcePerspective: null,
  strength: 75,
  summary: 'Бабушка и дедушка давно вместе, но спорят о прошлом.',
  targetEntityId: 'character-grandpa',
  targetPerspective: null,
  visibility: 'assistant-visible',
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
  sourceEntityId: 'character-grandma',
  status: 'active',
  strength: 75,
  targetEntityId: 'character-grandpa',
  updatedAt: '2026-06-07T00:00:00.000Z',
  visibility: 'assistant-visible',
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
        strength: 65,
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
          strength: 65,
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
      relationType: 'супруги',
      sourceEntityId: 'character-grandma',
      strength: 75,
      targetEntityId: 'character-grandpa',
      visibility: 'assistant-visible',
    });
    expect(createRelation).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        attributes: { dynamics: 'детская команда', profileStatus: 'candidate' },
        projectId: 'project-1',
        relationType: 'брат и сестра',
        sourceEntityId: 'character-maxim',
        strength: 65,
        targetEntityId: 'character-alina',
        visibility: 'assistant-visible',
      }),
    );
    expect(JSON.stringify(createRelation.mock.calls.map(([input]) => input))).not.toMatch(
      /candidateId|label|profileProse|summary/u,
    );
  });

  it('passes proposed visibility and seeds both per-side perspectives into L2', async () => {
    const createRelation = vi.fn(async () => storyRelation({ visibility: 'private' }));
    const authorPerspective = vi.fn(async (input: IpcRequest<'storyCodex:authorRelationPerspective'>) => ({
      ...input,
      band: input.band ?? null,
    }));

    await persistStoryHubRelationProfiles({
      authorPerspective,
      createRelation,
      profiles: [
        profile({
          visibility: 'private',
          sourcePerspective: { band: 2, summary: 'Бабушка опекает деда.' },
          targetPerspective: { band: -1, summary: 'Дед ворчит на опеку.' },
        }),
      ],
      projectId: 'project-1',
    });

    expect(createRelation).toHaveBeenCalledWith(
      expect.objectContaining({ visibility: 'private' }),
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
