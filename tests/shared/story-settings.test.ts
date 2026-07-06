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
      choicesPerTurn: 3,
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
      choicesPerTurn: 0,
      memoryEnabled: true,
      filesEnabled: false,
    });
    expect(runtimeSettings.tone).toContain('Жанры: Драма.');
    expect(runtimeSettings.tone).toContain('Тон: Тревожный.');
  });

  it('maps agency mode to distinct choicesPerTurn (guided/hybrid/open)', () => {
    const choicesFor = (agencyMode: 'guided' | 'hybrid' | 'open'): number =>
      normalizeStoryProjectRuntimeSettings({
        setupPhase: 'drafting',
        templateId: 'slice-of-life',
        draftMarkdown: 'x',
        parameters: { agencyMode },
      }).choicesPerTurn;

    expect(choicesFor('guided')).toBe(4);
    expect(choicesFor('hybrid')).toBe(3);
    expect(choicesFor('open')).toBe(0);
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
