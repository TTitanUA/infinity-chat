// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { buildCompactCheckpointSummary } from '@main/story/story-scene-completion';

describe('buildCompactCheckpointSummary', () => {
  it('does not leak the UI review instruction into the persisted checkpoint summary', () => {
    const summary = buildCompactCheckpointSummary([
      { id: 'checkpoint-1', content: 'Алина пытается смягчить разговор.' },
      { id: 'checkpoint-2', content: 'Артем соглашается на короткую передышку.' },
    ]);

    expect(summary).not.toContain(
      'Проверьте сводки чекпоинтов выше и перегенерируйте итог перед утверждением.',
    );
    expect(summary).toContain('Черновой итог по 2 сводкам чекпоинтов.');
    expect(summary).toContain('Начало: Алина пытается смягчить разговор.');
    expect(summary).toContain('Финал: Артем соглашается на короткую передышку.');
  });

  it('returns a single-checkpoint summary without the review instruction', () => {
    const summary = buildCompactCheckpointSummary([
      { id: 'checkpoint-1', content: 'Алина пытается смягчить разговор.' },
    ]);

    expect(summary).toBe(
      'Черновой итог по 1 сводке чекпоинта: Алина пытается смягчить разговор.',
    );
  });
});
