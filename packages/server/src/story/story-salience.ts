import type { StoryCandidate } from '@shared/story-scene-memory';
import type { StoryReranker, StoryRerankerSelection } from './story-reranker';

/**
 * Ф6 turn-taking — эпистемика/салиентность (детерминированный пре-пасс, решение журнала П4).
 *
 * Считает, задевает ли ПУБЛИЧНЫЙ стимул игрока цель/секрет конкретного present-НПС, и отдаёт
 * планировщику готовый ярлык «у этого НПС задет мотив» — главный «двигатель самовыбора» из
 * conversation analysis (право/повод говорить у того, кого тема касается лично). Без ярлыка выбор
 * шёл только по имени + общей инициативе; с ним `initiative` становится тай-брейком, а не сигналом.
 *
 * Это НЕ chat-LLM-вызов (единственное исключение из П2): переиспользуем тот же cross-encoder
 * реранкер, что и ретрив хода. Query = видимое действие, documents = «карты интересов» НПС
 * (цели + секреты), собранные КОДОМ из уже добытых per-holder структур. Скор выше порога → ярлык.
 * Fail-soft: сбой/таймаут/отсутствие скоров → пустая карта (ход идёт как раньше, П4). Реранкер и так
 * fail-loud на своём собственном (per-NPC) вызове сразу после — реальный сбой не маскируется.
 *
 * Firewall: карта интересов НПС собирается ТОЛЬКО из его собственных источников (persona-цели,
 * приватные атрибуты холдера, scene.goals холдера) — ярлык привязывается обратно по владельцу id,
 * чужой секрет в карту другого НПС не попадает. В промпт планировщика уходит ТОЛЬКО ВИД мотива
 * (цель/секрет) без текста: приватный текст цели/секрета не должен течь в beatHint (→ писатель/НПС).
 */

export type StorySalienceInterestKind = 'goal' | 'secret';

export type StorySalienceInterest = {
  readonly entityId: string;
  readonly kind: StorySalienceInterestKind;
  readonly text: string;
};

// Ярлык, который получает планировщик (через StoryActiveNpc.salientInterest). Текст едет для
// наблюдаемости/тестов, но в промпт планировщика НЕ рендерится (только вид мотива) — см. firewall выше.
export type StorySalienceTag = {
  readonly kind: StorySalienceInterestKind;
  readonly text: string;
};

// Порог скора реранкера, ниже которого «задет» не срабатывает. КАЛИБРОВКА (эмпирически на живом
// bge-reranker-v2-m3, LMStudio): реранкер отдаёт ЛОГИТЫ, не [0,1]. Совпадение задетого мотива ≈ [0,
// +1.5] (рамка стимула «Х роняет: …» размывает near-paraphrase с +1.5 до ~+0.1), нерелевантные и
// «ничего не задето» (напр. про погоду) — глубоко в [−8, −11]. Порог −2.0 сидит в пустой полосе
// между кластерами: ловит даже размытый матч, режет шум и «пустой» ход. Разрыв ~9 логитов ⇒ выбор
// нечувствителен к точному значению. Другой реранкер (иная шкала, напр. sigmoid) → пересчитать порог;
// фаза fail-soft, так что промах порога деградирует мягко, а не роняет ход.
export const STORY_SALIENCE_MIN_SCORE = -2.0;
// Максимум НПС с ярлыком на ход — самые задетые (топ по скору), чтобы сигнал оставался редким.
export const STORY_SALIENCE_MAX_TAGGED = 3;
// Кап интересов на НПС (цели+секреты) — держит число документов реранкера ограниченным.
export const STORY_SALIENCE_MAX_INTERESTS_PER_NPC = 6;
// Общий кап документов на вызов (бэкстоп против больших сцен).
export const STORY_SALIENCE_DOC_CAP = 48;
// Обрезка текста интереса для документа реранкера.
const STORY_SALIENCE_TEXT_MAX = 200;

export type StorySalienceNpcInput = {
  readonly entityId: string;
  readonly goals: readonly string[];
  readonly secrets: readonly string[];
};

function truncateSalienceText(text: string): string {
  const collapsed = text.replace(/\s+/gu, ' ').trim();

  return collapsed.length <= STORY_SALIENCE_TEXT_MAX
    ? collapsed
    : `${collapsed.slice(0, STORY_SALIENCE_TEXT_MAX - 1).trimEnd()}…`;
}

/**
 * Приватные атрибуты холдера приходят одной строкой (значения через `\n`, см.
 * buildStoryNpcPrivateRedactionTextByHolder) — режем на отдельные секреты-интересы: по строкам,
 * trim, пустые прочь.
 */
export function splitStorySalienceSecretText(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/**
 * Карта интересов present-НПС: цели (persona + scene) и секреты (приватные атрибуты) → плоский
 * список интересов с владельцем. Дедуп на НПС (по нормализованному тексту; цель важнее секрета при
 * коллизии — обрабатывается первой), кап на НПС и общий кап документов. Firewall держится тем, что
 * вход уже per-holder — каждый интерес несёт своего владельца, чужого сюда не попадает.
 */
export function buildStorySalienceInterests(
  npcs: readonly StorySalienceNpcInput[],
): StorySalienceInterest[] {
  const out: StorySalienceInterest[] = [];

  for (const npc of npcs) {
    const seen = new Set<string>();
    const items: StorySalienceInterest[] = [];

    const consider = (kind: StorySalienceInterestKind, raw: string): void => {
      const text = truncateSalienceText(raw);

      if (text.length === 0) {
        return;
      }

      const key = text.toLocaleLowerCase('ru');

      if (seen.has(key)) {
        return;
      }

      seen.add(key);
      items.push({ entityId: npc.entityId, kind, text });
    };

    for (const goal of npc.goals) {
      consider('goal', goal);
    }
    for (const secret of npc.secrets) {
      consider('secret', secret);
    }

    out.push(...items.slice(0, STORY_SALIENCE_MAX_INTERESTS_PER_NPC));
  }

  return out.slice(0, STORY_SALIENCE_DOC_CAP);
}

/**
 * Скорит салиентность: один вызов реранкера (query = видимое действие, documents = интересы).
 * Возвращает карту entityId → ярлык для топ-задетых НПС. Fail-soft на всех путях деградации.
 */
export async function scoreStorySalience(input: {
  readonly reranker: StoryReranker;
  readonly selection: StoryRerankerSelection;
  readonly query: string;
  readonly interests: readonly StorySalienceInterest[];
  readonly minScore?: number;
  readonly maxTagged?: number;
}): Promise<Map<string, StorySalienceTag>> {
  const query = input.query.trim();

  if (query.length === 0 || input.interests.length === 0) {
    return new Map();
  }

  const minScore = input.minScore ?? STORY_SALIENCE_MIN_SCORE;
  const maxTagged = input.maxTagged ?? STORY_SALIENCE_MAX_TAGGED;

  // Синтетические кандидаты: id кодирует интерес (маппинг обратно к владельцу через interestById).
  // kind='fact' — просто валидное значение enum кандидата; общий пул хода мы не трогаем.
  const interestById = new Map<string, StorySalienceInterest>();
  const candidates: StoryCandidate[] = input.interests.map((interest, index) => {
    const id = `sal-${index}`;

    interestById.set(id, interest);

    return { id, kind: 'fact', text: interest.text };
  });

  let ranked;

  try {
    const result = await input.reranker.rerank({
      query,
      candidates,
      selection: input.selection,
      topK: candidates.length,
    });

    ranked = result.selected;
  } catch {
    // Fail-soft (П4): реранкер недоступен/таймаут → фаза деградирует в no-op, ход идёт как раньше.
    return new Map();
  }

  // Лучший интерес на НПС: реранкер отдаёт selected по убыванию релевантности. Идём по порядку,
  // для каждого владельца берём первый (=лучший) интерес со скором ≥ порога. Ни одного скора →
  // порог не применить → деградируем (пустая карта), чтобы не тегать по одному лишь порядку.
  const bestByEntityId = new Map<
    string,
    { readonly kind: StorySalienceInterestKind; readonly text: string; readonly score: number }
  >();
  let sawScore = false;

  for (const entry of ranked) {
    if (entry.score === undefined) {
      continue;
    }

    sawScore = true;

    const interest = interestById.get(entry.candidate.id);

    if (interest === undefined || entry.score < minScore || bestByEntityId.has(interest.entityId)) {
      continue;
    }

    bestByEntityId.set(interest.entityId, {
      kind: interest.kind,
      text: interest.text,
      score: entry.score,
    });
  }

  if (!sawScore) {
    return new Map();
  }

  // Топ-N самых задетых (по скору), чтобы ярлык оставался редким сигналом («не всем по чуть-чуть»).
  const tagged = [...bestByEntityId.entries()]
    .sort((left, right) => right[1].score - left[1].score)
    .slice(0, maxTagged);

  return new Map(tagged.map(([entityId, best]) => [entityId, { kind: best.kind, text: best.text }]));
}
