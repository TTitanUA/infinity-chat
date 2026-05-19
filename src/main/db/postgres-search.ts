import { sql, type Kysely, type RawBuilder } from 'kysely';
import {
  normalizeMessageSearchQuery,
  SEARCH_HIT_CLOSE,
  SEARCH_HIT_OPEN,
} from '@main/search/message-search';
import type { InfinityDatabase, MessageRow } from './schema';

export type SearchMessageRowsInput = {
  readonly query: string;
  readonly projectId?: string;
  readonly sessionId?: string;
  readonly role?: MessageRow['role'];
  readonly limit: number;
};

export type SearchMessageRow = {
  readonly message: MessageRow;
  readonly rank: number;
  readonly snippet: string;
};

function postgresTsQuery(normalizedQuery: string): RawBuilder<unknown> {
  return sql`to_tsquery('simple'::regconfig, ${normalizedQuery})`;
}

export function rankSearchVector(normalizedQuery: string): RawBuilder<number> {
  return sql<number>`ts_rank_cd(search_vector, ${postgresTsQuery(normalizedQuery)})`;
}

function headlineSearchContent(normalizedQuery: string): RawBuilder<string> {
  const options = [
    `StartSel=${SEARCH_HIT_OPEN}`,
    `StopSel=${SEARCH_HIT_CLOSE}`,
    'MaxFragments=2',
    'MinWords=3',
    'MaxWords=18',
  ].join(', ');

  return sql<string>`ts_headline(
    'simple'::regconfig,
    content,
    ${postgresTsQuery(normalizedQuery)},
    ${options}
  )`;
}

export async function searchMessageRows(
  db: Kysely<InfinityDatabase>,
  input: SearchMessageRowsInput,
): Promise<SearchMessageRow[]> {
  const normalizedQuery = normalizeMessageSearchQuery(input.query);

  if (normalizedQuery === null) {
    return [];
  }

  const tsQuery = postgresTsQuery(normalizedQuery);
  const rank = rankSearchVector(normalizedQuery);
  const snippet = headlineSearchContent(normalizedQuery);
  let query = db
    .selectFrom('messages')
    .selectAll('messages')
    .select([rank.as('rank'), snippet.as('snippet')])
    .where(sql<boolean>`search_vector @@ ${tsQuery}`)
    .orderBy(rank, 'desc')
    .orderBy('created_at', 'desc')
    .orderBy('order_index', 'desc')
    .limit(input.limit);

  if (input.projectId) {
    query = query.where('project_id', '=', input.projectId);
  }

  if (input.sessionId) {
    query = query.where('session_id', '=', input.sessionId);
  }

  if (input.role) {
    query = query.where('role', '=', input.role);
  }

  const rows = await query.execute();

  return rows.map((row) => {
    const { rank: rowRank, snippet: rowSnippet, ...message } = row;

    return {
      message: message as MessageRow,
      rank: Number(rowRank),
      snippet: rowSnippet,
    };
  });
}
