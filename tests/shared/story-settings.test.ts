import { describe, expect, it } from 'vitest';
import {
  normalizeStoryProjectRuntimeSettings,
  storyProjectDraftSettingsSchema,
  storyProjectSettingsSchema,
} from '@shared/story-settings';

describe('story project runtime settings', () => {
  it('keeps configured runtime settings unchanged', () => {
    const configured = storyProjectSettingsSchema.parse({
      genre: 'slice-of-life',
      premise: 'Двор хранит тайну старого фонтана.',
      tone: 'Теплый реализм с тревожной подкладкой.',
      playerRole: 'Новый сосед.',
      narration: 'second-person',
      responseMode: 'hybrid',
      choicesPerTurn: 3,
      showChoicesByDefault: true,
      characterAgentsEnabled: true,
      memoryEnabled: true,
      filesEnabled: true,
    });

    expect(normalizeStoryProjectRuntimeSettings(configured)).toEqual(configured);
  });

  it('converts story wizard draft settings into runtime settings', () => {
    const runtimeSettings = normalizeStoryProjectRuntimeSettings({
      setupPhase: 'drafting',
      templateId: 'slice-of-life',
      draftMarkdown: 'Максим и Алина едут в деревню к дедушке и бабушке.',
      parameters: {
        agencyMode: 'open',
        genres: ['Драма'],
        perspective: 'third-person-limited',
        toneTags: ['Тревожный'],
      },
      memoryEnabled: true,
      filesEnabled: false,
    });

    expect(runtimeSettings).toMatchObject({
      premise: 'Максим и Алина едут в деревню к дедушке и бабушке.',
      playerRole: 'Текущая роль игрока задается подготовкой сцены.',
      narration: 'third-person',
      responseMode: 'freeform',
      choicesPerTurn: 0,
      showChoicesByDefault: false,
      memoryEnabled: true,
      filesEnabled: false,
    });
    expect(runtimeSettings.tone).toContain('Жанры: Драма.');
    expect(runtimeSettings.tone).toContain('Тон: Тревожный.');
  });
});

describe('storyProjectDraftSettingsSchema — copilotTrustMode (Ф8)', () => {
  it('defaults to false when omitted', () => {
    const parsed = storyProjectDraftSettingsSchema.parse({});

    expect(parsed.copilotTrustMode).toBe(false);
  });

  it('accepts an explicit true opt-in', () => {
    const parsed = storyProjectDraftSettingsSchema.parse({ copilotTrustMode: true });

    expect(parsed.copilotTrustMode).toBe(true);
  });
});
