import type {
  StoryCodexEntity,
  StoryCodexRelation,
  StoryHubSession,
} from './story-project-hub-map-model';

// Ф5-снос hubView: мутационные хелперы (prepend*/remove*) обслуживали canvas-only extraction/
// manual-create/relation-delete потоки — все они сносены вместе со StoryProjectHubCanvas. Тип
// остаётся: StoryProjectHub загружает entities/relations/sessions одним снимком для дашборда.
export type StoryMapLoadState = {
  readonly entities: readonly StoryCodexEntity[];
  readonly relations: readonly StoryCodexRelation[];
  readonly sessions: readonly StoryHubSession[];
  readonly status: 'error' | 'loaded' | 'loading';
};
