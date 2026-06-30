import type { StoryReach } from '@shared/story-knowledge-reach';
import type { StoryCandidate, StorySceneSharedMemory } from '@shared/story-scene-memory';

/**
 * Сборка пула кандидатов для реранкера (шаг 3 пайплайна — cheap, один раз на ход, общий).
 *
 * Чистая функция: на вход — уже добытые источники (память сцены + сессионная/проектная память +
 * связи present-сущностей + канон), на выход — самодостаточные строки-кандидаты с уникальными id.
 * Реранкер потом ранжирует этот пул под запрос конкретного потребителя.
 */

export const MAX_STORY_CANDIDATE_TEXT = 600;
export const MAX_STORY_CANDIDATE_POOL = 240;
// Сколько последних битов сцены кладём в пул как извлекаемый контекст (не весь лог).
export const STORY_CANDIDATE_RECENT_BEATS = 16;

export type StoryCandidateSource = {
  readonly id: string;
  readonly text: string;
  readonly subjectEntityId?: string;
  // Секрет (см. storyCandidateSchema.secret): доходит только до своего холдера и не течёт писателю.
  readonly secret?: boolean;
};

export type StoryCandidatePoolInput = {
  readonly shared: StorySceneSharedMemory;
  // Свежие establishedFacts из снапшота сцены (в shared их нет — это отдельное поле снапшота).
  readonly establishedFacts?: readonly string[];
  readonly memoryItems?: readonly StoryCandidateSource[];
  readonly relations?: readonly StoryCandidateSource[];
  readonly canon?: readonly StoryCandidateSource[];
};

export function buildStoryCandidatePool(input: StoryCandidatePoolInput): StoryCandidate[] {
  const out: StoryCandidate[] = [];
  const seen = new Set<string>();

  const push = (
    kind: StoryCandidate['kind'],
    id: string,
    text: string,
    subjectEntityId?: string,
    secret?: boolean,
  ): void => {
    if (out.length >= MAX_STORY_CANDIDATE_POOL) {
      return;
    }

    const trimmedId = id.trim();
    const normalizedText = normalizeCandidateText(text);

    if (trimmedId.length === 0 || normalizedText.length === 0) {
      return;
    }

    const key = `${kind}:${trimmedId}`;

    if (seen.has(key)) {
      return;
    }

    seen.add(key);
    out.push({
      id: trimmedId,
      kind,
      text: normalizedText,
      ...(subjectEntityId !== undefined && subjectEntityId.trim().length > 0
        ? { subjectEntityId: subjectEntityId.trim() }
        : {}),
      ...(secret === true ? { secret: true } : {}),
    });
  };

  // Открытые линии — kind:thread.
  for (const question of input.shared.openQuestions) {
    if (question.status === 'open') {
      push('thread', question.id, question.text);
    }
  }

  // Недавние биты сцены — kind:fact (извлекаемый эпизодический контекст).
  for (const beat of input.shared.beats.slice(-STORY_CANDIDATE_RECENT_BEATS)) {
    push('fact', `beat-${beat.id}`, beat.text);
  }

  // Свежие установленные факты — kind:fact.
  input.establishedFacts?.forEach((fact, index) => {
    push('fact', `est-${index}`, fact);
  });

  // Связи present-сущностей — kind:rel.
  for (const relation of input.relations ?? []) {
    push('rel', relation.id, relation.text, relation.subjectEntityId, relation.secret);
  }

  // Сессионная/проектная память — kind:mem.
  for (const item of input.memoryItems ?? []) {
    push('mem', item.id, item.text, item.subjectEntityId, item.secret);
  }

  // Факты канона — kind:canon.
  for (const fact of input.canon ?? []) {
    push('canon', fact.id, fact.text, fact.subjectEntityId, fact.secret);
  }

  return out;
}

/**
 * Субъект-скоуп пула под холдера (firewall Ф3): кандидат без `subjectEntityId` — общий (виден всем),
 * кандидат с `subjectEntityId` — только своему холдеру. Так связи/память, привязанные к конкретному
 * персонажу, не текут в пул другого. Нарратор/писатель всеведущ и реранкает НЕскоупленный пул.
 */
export function selectStoryCandidatesForSubject(
  pool: readonly StoryCandidate[],
  subjectEntityId: string,
): StoryCandidate[] {
  return pool.filter(
    (candidate) =>
      candidate.subjectEntityId === undefined || candidate.subjectEntityId === subjectEntityId,
  );
}

/**
 * Пул для всеведущего нарратора/писателя: он реранкает НЕскоупленный пул (видит и чужие
 * subject-кандидаты), поэтому subject-firewall его не защищает. Секретные кандидаты (приватные
 * связи/факты — секрет своего холдера) из его пула вырезаем, чтобы они не утекли в видимую прозу.
 */
export function selectStoryCandidatesForNarrator(
  pool: readonly StoryCandidate[],
): StoryCandidate[] {
  return pool.filter((candidate) => candidate.secret !== true);
}

/**
 * Память как кандидаты ретрива с моделью знания (Ф-M3) — точная калька связей
 * (buildStoryRelationCandidates): reach задаёт, кто факт знает.
 * - **мирознаемая** (reach.all) память — общий кандидат БЕЗ subjectEntityId: виден всем НПС сцены и
 *   писателю (канон-знание мира).
 * - **узкий reach** — память известна только своим holder'ам: по кандидату на каждого present-holder,
 *   скоупленному subjectEntityId + secret. НПС вне reach её НЕ получает (firewall
 *   selectStoryCandidatesForSubject), писателю в видимую прозу не течёт (secret → cut в
 *   selectStoryCandidatesForNarrator; иначе писатель видел бы N дублей одной памяти). Нет
 *   present-holder'а → отдавать некому, пропуск. Так закрывается лик «А вспоминает память про Б».
 */
export function buildStoryMemoryCandidates(input: {
  readonly memory: readonly { readonly id: string; readonly text: string; readonly reach: StoryReach }[];
  readonly holderEntityIds: readonly string[];
}): StoryCandidateSource[] {
  const holders = new Set(input.holderEntityIds);
  const out: StoryCandidateSource[] = [];

  for (const item of input.memory) {
    if (item.text.trim().length === 0) {
      continue;
    }

    if (item.reach.all) {
      out.push({ id: item.id, text: item.text });
      continue;
    }

    for (const holderEntityId of item.reach.holders) {
      if (!holders.has(holderEntityId)) {
        continue;
      }

      out.push({
        id: `${item.id}@${holderEntityId}`,
        text: item.text,
        subjectEntityId: holderEntityId,
        secret: true,
      });
    }
  }

  return out;
}

function normalizeCandidateText(text: string): string {
  const collapsed = text.replace(/\s+/gu, ' ').trim();

  return collapsed.length <= MAX_STORY_CANDIDATE_TEXT
    ? collapsed
    : `${collapsed.slice(0, MAX_STORY_CANDIDATE_TEXT - 1).trimEnd()}…`;
}
