import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { JsonValue, ProjectRow } from '@main/db/schema';
import { isCopilotThreadSession } from '@shared/story-copilot';
import { storyProjectDraftSettingsSchema } from '@shared/story-settings';
import type { StorySceneSessionSettings } from '@shared/story-scene-settings';
import { mapStoryCodexEntity } from './story-codex-dtos';
import {
  buildStoryReadinessChecklist,
  parseStoryReadinessSceneSettings,
  type StoryReadinessChecklistItem,
  type StoryReadinessSceneSession,
} from './story-readiness-checklist';

/**
 * Детерминированный (без LLM) срез проекта для промптов диспетчера/операций соавтора (Ф5).
 * Единственная точка правды о «что происходит в проекте прямо сейчас»: параметры истории,
 * директория сущностей (кто есть в кодексе), чек-лист готовности (что не заполнено) и сводки
 * прошлых тредов соавтора. Директория — это ГЛАВНЫЙ канал резолва ссылок (см.
 * resolveCopilotEntityRef): локальная модель почти всегда называет сущности по имени, не по id.
 */

// Кап на директорию: даже в большом проекте промпт диспетчера/операции не должен раздуваться —
// важные сущности (по importance) идут первыми, остальное отрезается с явным флагом truncated.
export const COPILOT_DIRECTORY_LIMIT = 40;
const COPILOT_DIRECTORY_SUMMARY_MAX = 160;
const COPILOT_THREAD_DIGEST_LIMIT = 5;
const COPILOT_THREAD_DIGEST_SUMMARY_MAX = 300;
// Выжимка начала черновика для блока [Черновик истории]: даёт модели заземление (о чём текст), не
// раздувая промпт — сам draft.extract читает полный черновик отдельно (до 24k символов).
const COPILOT_DRAFT_EXCERPT_MAX = 280;
// Ф7c: кап на список сцен проекта — тот же дух, что и у директории сущностей выше (промпт не должен
// раздуваться на проекте с десятками сцен). 20 достаточно даже для активно играемого проекта: черновики
// (обычно то, что автор просит доработать через scene.patch) сортируются первыми внутри капа.
const COPILOT_SCENE_DIRECTORY_LIMIT = 20;
// Fix 7 (00plans/story-fixes-plan.md): краткий итог ЗАВЕРШЁННОЙ сцены в директории сцен, чтобы
// соавтор при предложении НОВОЙ сцены видел, что уже произошло (континуити), а не только id|title|phase.
const COPILOT_SCENE_SUMMARY_MAX = 240;

export type CopilotDirectoryEntry = {
  readonly id: string;
  readonly refSlug: string;
  readonly label: string;
  // Собственное имя сущности (attributes.name) — часто ОТЛИЧАЕТСЯ от label: label несёт роль/титул
  // («Протагонист», «Жрица»), а name — имя собственное («Элидас», «Кайра»). Локальная модель и
  // черновик почти всегда называют сущность ПО ИМЕНИ, поэтому дедуп/резолв (resolveCopilotEntityRef)
  // обязаны матчить и его, иначе existing-сущность с label≠name не отсеивается (дубль) и не резолвится
  // как цель связи. Фолбэк на label, если name пуст.
  readonly name: string;
  readonly kindId: string;
  readonly importance: number;
  readonly summary: string;
};

// Явный сигнал наличия черновика для диспетчера: без него единственным следом черновика в снапшоте
// был косвенный пункт чек-листа draft-not-extracted (и тот исчезает, как только в кодексе появляется
// первый персонаж) — локальная модель не связывала его с «черновик у меня под рукой» и на просьбу
// «извлеки персонажей из черновика» просила автора прислать текст вместо запуска draft.extract.
export type CopilotDraftSummary = {
  readonly present: boolean;
  readonly charCount: number;
  readonly excerpt: string;
};

export type CopilotProjectSnapshot = {
  readonly storySettingsBlock: string;
  readonly draft: CopilotDraftSummary;
  readonly entityDirectory: readonly CopilotDirectoryEntry[];
  // Директория отрезана капом COPILOT_DIRECTORY_LIMIT — форматтер должен это упомянуть в промпте,
  // иначе модель решит, что в проекте больше ничего нет.
  readonly entityDirectoryTruncated: boolean;
  // Полный (несжатый) список сущностей кодекса — для операций, целящих КОНКРЕТНЫЙ вид (напр.
  // relations.extract «связи локаций»): entityDirectory обрезан глобальным importance-капом, из-за
  // чего низко-importance виды (локации обычно importance 0) вытесняются из топа персонажами, и
  // операция ложно видела бы «слишком мало сущностей вида». Оператор берёт пул своего вида отсюда.
  // Опционально ради тест-моков; в проде builder всегда заполняет.
  readonly fullEntityDirectory?: readonly CopilotDirectoryEntry[];
  // Ф7c: список сцен проекта — нужен диспетчеру (резолв цели scene.patch по названию/id) и самой
  // операции scene.patch (тот же резолвер). Черновики первыми: обычно именно черновик — то, что
  // автор просит доработать, а не завершённая/играющаяся сцена.
  readonly sceneDirectory: readonly CopilotSceneDirectoryEntry[];
  readonly checklist: readonly StoryReadinessChecklistItem[];
  readonly threadDigest: readonly string[];
};

export type CopilotSceneDirectoryEntry = {
  readonly id: string;
  readonly title: string;
  readonly phase: StorySceneSessionSettings['phase'];
  // Fix 7: краткий итог сцены (для завершённых) — из completionReview.sceneSummary.text. Пусто/undefined
  // для draft/ready/playing (итога ещё нет). Даёт соавтору континуити при предложении новой сцены.
  readonly summary?: string;
};

export async function buildCopilotProjectSnapshot(input: {
  readonly repositories: Repositories;
  readonly project: ProjectRow;
}): Promise<CopilotProjectSnapshot> {
  const { repositories, project } = input;

  const [sessions, entityRows] = await Promise.all([
    repositories.sessions.listSessions(project.id),
    repositories.storyCodex.listEntities({ projectId: project.id }),
  ]);

  // Ф7c: та же коллекция сцен, что уже парсится для чек-листа готовности (parseStoryReadinessSceneSettings
  // отфильтровывает не-сценовые/битые сессии) — переиспользуем её, а не парсим сессии дважды.
  const sceneSessions = collectStoryReadinessSceneSessions(sessions);
  // Черновик читаем один раз — питает и явный блок [Черновик истории], и чек-лист готовности.
  const draftMarkdown = readDraftMarkdown(project.settings_json);

  return {
    storySettingsBlock: buildStorySettingsBlock(project.settings_json),
    draft: buildCopilotDraftSummary(draftMarkdown),
    ...buildCopilotEntityDirectory(entityRows),
    sceneDirectory: buildCopilotSceneDirectory(sceneSessions),
    checklist: buildStoryReadinessChecklist({
      draftMarkdown,
      sceneSessions,
      entities: entityRows.map(mapStoryCodexEntity),
    }),
    threadDigest: buildCopilotThreadDigest(sessions),
  };
}

// Сортировка: draft первыми (обычно то, что автор просит доработать через scene.patch), затем
// ready/playing/completed — в этом порядке. Внутри одной фазы порядок сохраняется как пришёл от
// listSessions (сервер не переопределяет вторичный ключ — избыточно для промпт-директории).
const COPILOT_SCENE_PHASE_ORDER: Readonly<Record<StorySceneSessionSettings['phase'], number>> = {
  draft: 0,
  ready: 1,
  playing: 2,
  completing: 3,
  completed: 4,
};

function buildCopilotSceneDirectory(
  sceneSessions: readonly StoryReadinessSceneSession[],
): readonly CopilotSceneDirectoryEntry[] {
  const entries = sceneSessions
    .map((session) => {
      // Fix 7: итог завершённой сцены берём из уже провалидированного story.completionReview (та же
      // распарсенная схема сцены, что и для чек-листа) — типизировано, без повторного raw-чтения.
      const summary = session.story.completionReview?.sceneSummary.text.trim() ?? '';

      return {
        id: session.id,
        title: session.title,
        phase: session.story.phase,
        ...(summary.length > 0
          ? { summary: truncateText(summary, COPILOT_SCENE_SUMMARY_MAX) }
          : {}),
      };
    })
    .sort((left, right) => COPILOT_SCENE_PHASE_ORDER[left.phase] - COPILOT_SCENE_PHASE_ORDER[right.phase]);

  return entries.slice(0, COPILOT_SCENE_DIRECTORY_LIMIT);
}

function buildCopilotDraftSummary(draftMarkdown: string): CopilotDraftSummary {
  const trimmed = draftMarkdown.trim();

  return {
    present: trimmed.length > 0,
    charCount: trimmed.length,
    excerpt: truncateText(trimmed, COPILOT_DRAFT_EXCERPT_MAX),
  };
}

function buildStorySettingsBlock(settingsJson: JsonValue): string {
  const settings = decodeJson<unknown>(settingsJson);
  const storySettings = isRecord(settings) && isRecord(settings.story) ? settings.story : {};
  const parsed = storyProjectDraftSettingsSchema.safeParse(storySettings);

  if (!parsed.success) {
    return 'Параметры истории не заданы.';
  }

  const parameters = parsed.data.parameters;
  const lines: string[] = [];

  if (parameters !== undefined && isRecord(parameters)) {
    const genres = Array.isArray(parameters.genres) ? parameters.genres.join(', ') : '';
    const toneTags = Array.isArray(parameters.toneTags) ? parameters.toneTags.join(', ') : '';
    const pace = typeof parameters.pace === 'string' ? parameters.pace : '';
    const rating = typeof parameters.rating === 'string' ? parameters.rating : '';

    if (genres.length > 0) {
      lines.push(`Жанры: ${genres}.`);
    }
    if (toneTags.length > 0) {
      lines.push(`Тон: ${toneTags}.`);
    }
    if (pace.length > 0) {
      lines.push(`Темп: ${pace}.`);
    }
    if (rating.length > 0) {
      lines.push(`Рейтинг: ${rating}.`);
    }
  }

  return lines.length === 0 ? 'Параметры истории не заданы.' : lines.join(' ');
}

function buildCopilotEntityDirectory(
  entityRows: readonly Parameters<typeof mapStoryCodexEntity>[0][],
): Pick<CopilotProjectSnapshot, 'entityDirectory' | 'entityDirectoryTruncated' | 'fullEntityDirectory'> {
  const entries = entityRows
    .map(mapStoryCodexEntity)
    .filter((entity) => entity.status === 'active')
    .map((entity) => ({
      id: entity.id,
      refSlug: entity.refSlug,
      label: entity.label,
      name: readEntityName(entity.attributes) || entity.label,
      kindId: entity.kindId,
      importance: readImportance(entity.attributes),
      summary: truncateText(entity.summary, COPILOT_DIRECTORY_SUMMARY_MAX),
      updatedAt: entity.updatedAt,
    }))
    .sort(
      (left, right) =>
        right.importance - left.importance ||
        Date.parse(right.updatedAt) - Date.parse(left.updatedAt),
    );

  const fullEntityDirectory = entries.map(toCopilotDirectoryEntry);

  return {
    // Директория промпта диспетчера — top-N по importance/updatedAt; fullEntityDirectory — всё (для
    // операций, целящих конкретный вид, чтобы низко-importance виды не вытеснялись из капа).
    entityDirectory: fullEntityDirectory.slice(0, COPILOT_DIRECTORY_LIMIT),
    entityDirectoryTruncated: entries.length > COPILOT_DIRECTORY_LIMIT,
    fullEntityDirectory,
  };
}

// Проекция отсортированной записи (с updatedAt для сортировки) в публичную CopilotDirectoryEntry.
function toCopilotDirectoryEntry(entry: {
  readonly id: string;
  readonly refSlug: string;
  readonly label: string;
  readonly name: string;
  readonly kindId: CopilotDirectoryEntry['kindId'];
  readonly importance: number;
  readonly summary: string;
}): CopilotDirectoryEntry {
  return {
    id: entry.id,
    refSlug: entry.refSlug,
    label: entry.label,
    name: entry.name,
    kindId: entry.kindId,
    importance: entry.importance,
    summary: entry.summary,
  };
}

function readImportance(attributes: unknown): number {
  if (!isRecord(attributes)) {
    return 0;
  }

  const raw = attributes.importance;
  const parsed = typeof raw === 'number' ? raw : Number(raw);

  return Number.isFinite(parsed) ? parsed : 0;
}

// Собственное имя сущности из attributes.name (см. CopilotDirectoryEntry.name). Пустая строка, если
// имени нет — вызывающая сторона фолбэчит на label.
function readEntityName(attributes: unknown): string {
  if (!isRecord(attributes)) {
    return '';
  }

  const raw = attributes.name;

  return typeof raw === 'string' ? raw.trim() : '';
}

type CopilotThreadDigestSession = {
  readonly title: string;
  readonly updatedAt: unknown;
  readonly closedSummary: string;
};

function buildCopilotThreadDigest(
  sessions: readonly {
    readonly title: string;
    readonly status: string;
    readonly updated_at: unknown;
    readonly settings_json: JsonValue;
  }[],
): string[] {
  const archivedThreads: CopilotThreadDigestSession[] = [];

  for (const session of sessions) {
    if (session.status !== 'archived') {
      continue;
    }

    const settings = decodeJson<unknown>(session.settings_json);

    if (!isCopilotThreadSession(settings)) {
      continue;
    }

    const closedSummary = settings.closedSummary?.trim() ?? '';

    if (closedSummary.length === 0) {
      continue;
    }

    archivedThreads.push({ title: session.title, updatedAt: session.updated_at, closedSummary });
  }

  return archivedThreads
    .sort((left, right) => toTimestamp(right.updatedAt) - toTimestamp(left.updatedAt))
    .slice(0, COPILOT_THREAD_DIGEST_LIMIT)
    .map((entry) => `${entry.title}: ${truncateText(entry.closedSummary, COPILOT_THREAD_DIGEST_SUMMARY_MAX)}`);
}

function toTimestamp(value: unknown): number {
  if (value instanceof Date) {
    return value.getTime();
  }

  const parsed = typeof value === 'string' ? Date.parse(value) : NaN;

  return Number.isFinite(parsed) ? parsed : 0;
}

export function formatCopilotProjectSnapshot(snapshot: CopilotProjectSnapshot): string {
  const sections = [
    '[Параметры истории]',
    snapshot.storySettingsBlock,
    '',
    '[Черновик истории]',
    ...formatCopilotDraftSection(snapshot.draft),
    '',
    '[Сущности проекта]',
    ...formatCopilotDirectory(snapshot),
    '',
    '[Сцены проекта]',
    ...formatCopilotSceneDirectory(snapshot.sceneDirectory),
    '',
    '[Чек-лист готовности]',
    ...formatCopilotChecklist(snapshot.checklist),
  ];

  if (snapshot.threadDigest.length > 0) {
    sections.push('', '[Прошлые треды соавтора]', ...snapshot.threadDigest);
  }

  return sections.join('\n');
}

// Явный блок наличия черновика: сообщает диспетчеру, что текст УЖЕ в проекте и операции draft.*
// читают его сами — иначе локальная модель просит автора прислать текст (см. CopilotDraftSummary).
function formatCopilotDraftSection(draft: CopilotDraftSummary): string[] {
  if (!draft.present) {
    return ['Черновик пуст.'];
  }

  return [
    `Черновик присутствует (${draft.charCount} символов) — ты читаешь его сам, не проси автора прислать текст.`,
    `Начало: ${draft.excerpt}`,
  ];
}

function formatCopilotDirectory(snapshot: CopilotProjectSnapshot): string[] {
  if (snapshot.entityDirectory.length === 0) {
    return ['Сущностей пока нет.'];
  }

  // Столбцы: id | refSlug | label(роль/титул) | имя | вид | важность | summary. Имя показываем
  // отдельно от label — резолв цели (targetEntityId) должен ловить и «Элидас» (имя), и «Протагонист»
  // (label). Когда имя совпадает с label, дублирующий столбец не мусорит — там та же строка.
  const lines = snapshot.entityDirectory.map(
    (entry) =>
      `${entry.id} | ${entry.refSlug} | ${entry.label} | ${entry.name} | ${entry.kindId} | важность ${entry.importance} | ${entry.summary}`,
  );

  if (snapshot.entityDirectoryTruncated) {
    lines.push(`(директория неполная — показаны только ${COPILOT_DIRECTORY_LIMIT} самых важных сущностей)`);
  }

  return lines;
}

function formatCopilotChecklist(checklist: readonly StoryReadinessChecklistItem[]): string[] {
  if (checklist.length === 0) {
    return ['пропусков нет'];
  }

  return checklist.map((item) => `${item.kind}: ${item.title} — ${item.description}`);
}

function formatCopilotSceneDirectory(sceneDirectory: readonly CopilotSceneDirectoryEntry[]): string[] {
  if (sceneDirectory.length === 0) {
    return ['Сцен пока нет.'];
  }

  // Fix 7: для завершённой сцены дописываем её итог — соавтор видит, что произошло, и может
  // предложить продолжение с континуити (а не в вакууме). Для draft/ready/playing итога нет.
  return sceneDirectory.map((entry) => {
    const base = `${entry.id} | ${entry.title} | ${entry.phase}`;
    const summary = entry.summary?.trim() ?? '';

    return summary.length > 0 ? `${base} — итог: ${summary}` : base;
  });
}

// Резолв ссылки локальной модели на сцену директории (Ф7c): тот же дух, что resolveCopilotEntityRef
// (id → точное совпадение, иначе title без учёта регистра) — сцены не носят refSlug, поэтому здесь
// только два уровня матчинга, не три.
export function resolveCopilotSceneRef(
  sceneDirectory: readonly CopilotSceneDirectoryEntry[],
  ref: string,
): CopilotSceneDirectoryEntry | null {
  const normalized = ref.trim();

  if (normalized.length === 0) {
    return null;
  }

  const byId = sceneDirectory.find((entry) => entry.id === normalized);

  if (byId !== undefined) {
    return byId;
  }

  const normalizedLower = normalized.toLocaleLowerCase('ru');

  return sceneDirectory.find((entry) => entry.title.trim().toLocaleLowerCase('ru') === normalizedLower) ?? null;
}

// Резолв ссылки локальной модели на сущность директории: локалка почти всегда называет сущности
// по имени/label, а не по id, поэтому порядок матчинга идёт от самого точного к самому мягкому.
// Используется ВО ВСЕХ операциях для targetEntityId/relations/participants/location.
export function resolveCopilotEntityRef(
  directory: readonly CopilotDirectoryEntry[],
  ref: string,
): CopilotDirectoryEntry | null {
  const normalized = ref.trim();

  if (normalized.length === 0) {
    return null;
  }

  const byId = directory.find((entry) => entry.id === normalized);

  if (byId !== undefined) {
    return byId;
  }

  const byRefSlug = directory.find((entry) => entry.refSlug === normalized);

  if (byRefSlug !== undefined) {
    return byRefSlug;
  }

  const normalizedLower = normalized.toLocaleLowerCase('ru');
  const byLabel = directory.find(
    (entry) => entry.label.trim().toLocaleLowerCase('ru') === normalizedLower,
  );

  if (byLabel !== undefined) {
    return byLabel;
  }

  // Матч по собственному имени (attributes.name): черновик/локалка называют сущность по имени
  // («Элидас»), а её label может нести роль («Протагонист») — без этого уровня existing-сущность не
  // дедупится в draft.extract и не резолвится как цель связи. Самый мягкий уровень — последним.
  const byName = directory.find(
    (entry) => entry.name.trim().toLocaleLowerCase('ru') === normalizedLower,
  );

  return byName ?? null;
}

// Директория для РЕЗОЛВА (не для промпта): полный несжатый список сущностей, чтобы target/focus/имена
// резолвились и на большом проекте, где низко-importance виды вытеснены из capped entityDirectory.
// Промпт по-прежнему показывает capped entityDirectory (размер); резолв — по этому полному пулу.
export function copilotResolutionDirectory(
  snapshot: Pick<CopilotProjectSnapshot, 'entityDirectory' | 'fullEntityDirectory'>,
): readonly CopilotDirectoryEntry[] {
  return snapshot.fullEntityDirectory ?? snapshot.entityDirectory;
}

// Резолв открытой/целевой сущности (ctx.targetEntityId) по ПОЛНОМУ пулу — для операций, где target
// это просто «какую сущность трогаем» (любой вид).
export function resolveCopilotTargetEntity(
  snapshot: Pick<CopilotProjectSnapshot, 'entityDirectory' | 'fullEntityDirectory'>,
  ref: string,
): CopilotDirectoryEntry | null {
  return resolveCopilotEntityRef(copilotResolutionDirectory(snapshot), ref);
}

// --- ниже — копии узких срезов story-readiness-service.ts (не инжектим весь сервис в снапшот) ---

function readDraftMarkdown(settingsJson: JsonValue): string {
  const settings = decodeJson<unknown>(settingsJson);
  const storySettings = isRecord(settings) && isRecord(settings.story) ? settings.story : {};
  const parsed = storyProjectDraftSettingsSchema.safeParse(storySettings);

  return parsed.success ? parsed.data.draftMarkdown : '';
}

function collectStoryReadinessSceneSessions(
  sessions: readonly { readonly id: string; readonly title: string; readonly settings_json: JsonValue }[],
): StoryReadinessSceneSession[] {
  const sceneSessions: StoryReadinessSceneSession[] = [];

  for (const session of sessions) {
    const settings = decodeJson<unknown>(session.settings_json);
    const storySettings = isRecord(settings) ? settings.story : undefined;
    const story = parseStoryReadinessSceneSettings(storySettings);

    if (story === null) {
      continue;
    }

    sceneSessions.push({ id: session.id, title: session.title, story });
  }

  return sceneSessions;
}

function truncateText(value: string, maxLength: number): string {
  const normalized = value.replace(/\s+/gu, ' ').trim();

  return normalized.length > maxLength ? `${normalized.slice(0, maxLength).trimEnd()}…` : normalized;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
