import type { MessageRow } from '@main/db/schema';

// № 9 п.5: окно «недавно в сцене» для in-scene НПС.
//
// Дайджест потребляют ТОЛЬКО per-NPC агенты (писатель-нарратор получает прошлую прозу отдельным
// `priorAssistantMessage`). Слабой локалке полный дамп последних ходов вредит: топчется по старым
// репликам, путает свои прошлые слова с чужими, раздувает промпт. НПС нужен лишь непосредственный
// тред — последние пара обменов (≈ 2× user + 2× assistant). Текущий ход подаётся отдельно (стимул +
// ancestorPublicOutputs), поэтому здесь только история прошлых ходов.
export const STORY_NPC_RECENT_TRANSCRIPT_MAX_MESSAGES = 4;

// Длина одной реплики в дайджесте: проза нарратора бывает длинной, но НПС реагирует на смысл, не на
// каждую строку. Режем хвост, чтобы один длинный ход не съел всё окно.
export const STORY_NPC_RECENT_TRANSCRIPT_MESSAGE_MAX_CHARS = 1200;

export function formatStoryRecentTranscriptDigest(
  publicRecentMessages: readonly MessageRow[],
  excludeMessageIds: readonly string[],
): string {
  const excluded = new Set(excludeMessageIds);

  return publicRecentMessages
    .filter((message) => !excluded.has(message.id))
    .slice(-STORY_NPC_RECENT_TRANSCRIPT_MAX_MESSAGES)
    .map(
      (message) =>
        `${message.role}: ${truncateStoryRecentContext(
          message.content.trim(),
          STORY_NPC_RECENT_TRANSCRIPT_MESSAGE_MAX_CHARS,
        )}`,
    )
    .filter((line) => line.trim().length > 0)
    .join('\n');
}

function truncateStoryRecentContext(value: string, max: number): string {
  const trimmed = value.trim();

  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max)}…`;
}
