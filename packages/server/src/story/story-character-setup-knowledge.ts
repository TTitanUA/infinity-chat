import { decodeJson } from '@main/db/json';
import type { Repositories } from '@main/db/repositories';
import type { JsonValue, ProjectRow, SessionRow, StoryRelationRow } from '@main/db/schema';
import { normalizeStoryReach } from '@shared/story-knowledge-reach';
import { buildStoryCanonContext } from './story-canon-context';
import type { StoryCanonSemanticRetriever } from './story-canon-semantic-retriever';
import {
  buildStoryRelationCandidates,
  buildStorySceneRelationFacts,
  selectStoryNonThemeRelationRows,
  type StoryObjectiveRelation,
} from './story-relation-candidates';
import { resolveStoryRerankerSelection } from './story-reranker-selection';
import { createHttpStoryReranker, type StoryReranker } from './story-reranker';
import {
  buildStoryNpcProfileContextByHolder,
  loadStoryRuntimeProfileFields,
} from './story-runtime-profile-context';
import {
  loadProjectStoryEntities,
  loadStorySceneContext,
  mapStoryEntityRefs,
} from './story-runtime-setup';
import { buildStorySubjectiveContextByHolder } from './story-subjective-context';

/**
 * Срез знаний ОДНОГО персонажа для ассистента подготовки сцены: ровно то, что этот персонаж знал бы
 * в самом ходе сцены (firewall-профиль + субъективка + связи + канон), плюс сид-выборка проектной
 * памяти под стартовый запрос. Переиспользует те же билдеры, что и рантайм хода (`prepareStoryV2Turn`),
 * поэтому модель знания (reach/firewall) тождественна боевой. См.
 * `00plans/story-character-setup-scene-knowledge-plan.md`.
 */
export type StoryCharacterSceneKnowledge = {
  readonly profileContext: string | null;
  readonly subjectiveContext: string | null;
  readonly relationFacts: string[];
  readonly canonContext: string | null;
  readonly memories: string[];
};

export type StoryCharacterMemoryRecall = {
  readonly memories: string[];
  readonly canonContext: string | null;
};

export type StoryCharacterSetupKnowledgeDependencies = {
  readonly repositories: Repositories;
  readonly storyCanonSemanticRetriever?: StoryCanonSemanticRetriever;
  readonly storyReranker?: StoryReranker;
};

const SEED_MEMORY_TOP_K = 8;
const RECALL_MEMORY_TOP_K = 8;
const STORY_CANDIDATE_TEXT_MAX = 600;

export async function buildStoryCharacterSceneKnowledge(input: {
  readonly dependencies: StoryCharacterSetupKnowledgeDependencies;
  readonly projectId: string;
  readonly sessionId: string;
  readonly entityId: string;
  // Известные сцене сущности из ЖИВОГО черновика диалога (сцена может быть ещё не сохранена).
  readonly sceneEntityIds: readonly string[];
  readonly presentEntityIds: readonly string[];
  // Стартовый запрос для сид-RAG (имя/роль/цели/стартовая ситуация — собирается на фронте).
  readonly seedQuery: string;
}): Promise<StoryCharacterSceneKnowledge> {
  const { repositories } = input.dependencies;
  const { project, session } = await loadStorySceneContext(repositories, {
    projectId: input.projectId,
    sessionId: input.sessionId,
  });

  const storyEntities = await loadProjectStoryEntities(repositories, project);
  const storyEntityRefs = mapStoryEntityRefs(storyEntities);
  const refByEntityId = new Map(storyEntityRefs.map((ref) => [ref.id, ref]));
  const sceneEntityIds = [...new Set([input.entityId, ...input.sceneEntityIds])];

  const [storyProfileFields, subjectiveRows, relationRows] = await Promise.all([
    loadStoryRuntimeProfileFields({
      kindIds: storyEntities.map((entity) => entity.kind_id),
      projectId: project.id,
      repositories,
    }),
    repositories.storySubjective.listStatesForHolders({
      projectId: project.id,
      sessionId: session.id,
      holderEntityIds: [input.entityId],
    }),
    repositories.storyCodex.listRelations({ projectId: project.id }),
  ]);

  const profileContext =
    buildStoryNpcProfileContextByHolder({
      entities: storyEntities,
      profileFields: storyProfileFields,
      sceneEntityIds,
      holderEntityIds: [input.entityId],
    }).get(input.entityId) ?? null;

  const subjectiveContext =
    buildStorySubjectiveContextByHolder({
      holderEntityIds: [input.entityId],
      presentEntityIds: input.presentEntityIds,
      rows: subjectiveRows,
      storyEntityRefs,
    }).get(input.entityId) ?? null;

  const relationFacts = buildStoryCharacterRelationFacts({
    entityId: input.entityId,
    relationRows,
    sceneEntityIds,
    labelOf: (id) => refByEntityId.get(id)?.label ?? id,
    kindIdOf: (id) => refByEntityId.get(id)?.kindId,
  });

  const [canonContext, memories] = await Promise.all([
    buildCharacterCanonContext({
      dependencies: input.dependencies,
      project,
      session,
      entities: storyEntities,
      viewerEntityId: input.entityId,
      query: input.seedQuery,
    }),
    selectStoryProjectMemories({
      dependencies: input.dependencies,
      project,
      session,
      query: input.seedQuery,
      topK: SEED_MEMORY_TOP_K,
    }),
  ]);

  return { profileContext, subjectiveContext, relationFacts, canonContext, memories };
}

export async function recallStoryCharacterMemories(input: {
  readonly dependencies: StoryCharacterSetupKnowledgeDependencies;
  readonly projectId: string;
  readonly sessionId: string;
  // Персонаж, от чьего лица идёт добор: канон скоупится по его охвату знания (0049).
  readonly entityId: string;
  readonly query: string;
}): Promise<StoryCharacterMemoryRecall> {
  const { repositories } = input.dependencies;
  const { project, session } = await loadStorySceneContext(repositories, {
    projectId: input.projectId,
    sessionId: input.sessionId,
  });

  const [canonContext, memories] = await Promise.all([
    buildCharacterCanonContext({
      dependencies: input.dependencies,
      project,
      session,
      viewerEntityId: input.entityId,
      query: input.query,
    }),
    selectStoryProjectMemories({
      dependencies: input.dependencies,
      project,
      session,
      query: input.query,
      topK: RECALL_MEMORY_TOP_K,
    }),
  ]);

  return { memories, canonContext };
}

// Связи, которые ЗНАЕТ персонаж: мирознаемые (reach.all) факты вокруг сцен-сущностей + собственные
// приватные связи-секреты, где он сам — сторона. Тождественно тому, что доходит до НПС в ходе
// (гарантированный канон-факт + секрет своему холдеру), но собрано для одного viewer'а.
function buildStoryCharacterRelationFacts(input: {
  readonly entityId: string;
  readonly relationRows: readonly StoryRelationRow[];
  readonly sceneEntityIds: readonly string[];
  readonly labelOf: (entityId: string) => string;
  readonly kindIdOf: (entityId: string) => string | undefined;
}): string[] {
  const relations = selectStoryNonThemeRelationRows(
    input.relationRows.filter((row) => row.status === 'active'),
    input.kindIdOf,
  ).map(toStoryObjectiveRelation);

  const isCharacter = (entityId: string): boolean => input.kindIdOf(entityId) === 'character';
  const publicFacts = buildStorySceneRelationFacts({
    relations: relations.filter(
      (relation) =>
        isCharacter(relation.sourceEntityId) && isCharacter(relation.targetEntityId),
    ),
    sceneEntityIds: new Set(input.sceneEntityIds),
    labelOf: input.labelOf,
  });
  const ownSecrets = buildStoryRelationCandidates({
    relations,
    holderEntityIds: [input.entityId],
    labelOf: input.labelOf,
  })
    .filter((candidate) => candidate.secret === true && candidate.subjectEntityId === input.entityId)
    .map((candidate) => candidate.text);

  return [...new Set([...publicFacts, ...ownSecrets])];
}

async function buildCharacterCanonContext(input: {
  readonly dependencies: StoryCharacterSetupKnowledgeDependencies;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly entities?: Parameters<typeof buildStoryCanonContext>[0]['entities'];
  // Чей это канон (0049): подготовка — ОТЫГРЫШ персонажа, поэтому события сцен, где его не было,
  // до промпта не доезжают. Раньше сюда уходил весь таймлайн проекта, и «Лика предложила скрыть
  // правду» знал любой персонаж, кого о ней спросишь.
  readonly viewerEntityId: string;
  readonly query: string;
}): Promise<string | null> {
  const canon = await buildStoryCanonContext({
    repositories: input.dependencies.repositories,
    project: input.project,
    session: input.session,
    ...(input.entities === undefined ? {} : { entities: input.entities }),
    semanticQuery: input.query,
    viewerEntityId: input.viewerEntityId,
    ...(input.dependencies.storyCanonSemanticRetriever === undefined
      ? {}
      : { semanticRetriever: input.dependencies.storyCanonSemanticRetriever }),
  });

  return canon.message?.content ?? null;
}

// Проектная память под запрос: как в ходе — реранкер отбирает top-K. Реранкер не сконфигурён или
// запрос пуст → фолбэк на упорядоченную проектную память (pinned/priority/updated), top-N.
async function selectStoryProjectMemories(input: {
  readonly dependencies: StoryCharacterSetupKnowledgeDependencies;
  readonly project: ProjectRow;
  readonly session: SessionRow;
  readonly query: string;
  readonly topK: number;
}): Promise<string[]> {
  const { repositories } = input.dependencies;
  const rows = await repositories.memory.listProjectMemory({
    projectId: input.project.id,
    sessionId: input.session.id,
  });
  const active = rows
    .filter((row) => row.status === 'active' && row.content.trim().length > 0)
    .map((row) => ({ id: row.id, content: row.content.trim() }));

  if (active.length === 0) {
    return [];
  }

  const query = input.query.trim();
  const selection = await resolveStoryRerankerSelection(repositories, input.project);

  if (selection !== undefined && query.length > 0) {
    const reranker = input.dependencies.storyReranker ?? createHttpStoryReranker();

    try {
      const result = await reranker.rerank({
        query,
        candidates: active.map((row) => ({
          id: row.id,
          kind: 'mem' as const,
          text: row.content.slice(0, STORY_CANDIDATE_TEXT_MAX),
        })),
        selection,
        topK: input.topK,
      });

      return result.selected.map((ranked) => ranked.candidate.text);
    } catch {
      // Реранкер упал — отдаём упорядоченный фолбэк ниже.
    }
  }

  return active.slice(0, input.topK).map((row) => row.content);
}

function toStoryObjectiveRelation(row: StoryRelationRow): StoryObjectiveRelation {
  return {
    id: row.id,
    sourceEntityId: row.source_entity_id,
    targetEntityId: row.target_entity_id,
    relationType: row.relation_type,
    summary: readStoryRelationSummary(row.attributes_json),
    reach: normalizeStoryReach(decodeJson<JsonValue>(row.reach_json)),
  };
}

function readStoryRelationSummary(attributesJson: unknown): string | null {
  const attributes = decodeJson<unknown>(attributesJson);

  if (typeof attributes !== 'object' || attributes === null || Array.isArray(attributes)) {
    return null;
  }

  const summary = (attributes as Record<string, unknown>)['summary'];

  return typeof summary === 'string' ? summary : null;
}
