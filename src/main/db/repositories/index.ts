import type { Kysely } from 'kysely';
import { createAppSettingsRepository } from './app-settings';
import { createMessagesRepository } from './messages';
import { createProjectsRepository } from './projects';
import { createProvidersRepository } from './providers';
import { createSessionsRepository } from './sessions';
import type { InfinityDatabase } from '../schema';

export function createRepositories(db: Kysely<InfinityDatabase>) {
  return {
    appSettings: createAppSettingsRepository(db),
    messages: createMessagesRepository(db),
    projects: createProjectsRepository(db),
    providers: createProvidersRepository(db),
    sessions: createSessionsRepository(db),
  };
}

export type Repositories = ReturnType<typeof createRepositories>;

export type { AppSettingsRepository } from './app-settings';
export type { AppendMessageInput, MessagesRepository, SearchMessagesInput } from './messages';
export type { CreateProjectInput, ProjectsRepository } from './projects';
export type {
  CreateProviderInput,
  CreateProviderModelInput,
  ProvidersRepository,
} from './providers';
export type { CreateSessionInput, SessionsRepository } from './sessions';
