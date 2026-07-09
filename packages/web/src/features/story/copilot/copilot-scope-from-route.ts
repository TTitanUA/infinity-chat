import type { useMatches } from '@tanstack/react-router';
import type { CopilotThreadScope } from '@shared/story-copilot';
import type { StoryEntityKindId } from '@shared/story-codex';

/**
 * Контекст-осознанность соавтора: тред, заведённый на конкретном экране, замораживает snapshot
 * текущего роута в момент создания (см. `@shared/story-copilot.ts` — комментарий над
 * `copilotSurfaceSchema`). Эта чистая функция — единственное место, которое знает маппинг
 * «путь текущего (самого специфичного) матча роутера → `CopilotThreadScope`»; и `CopilotPanel`
 * (создание треда), и любой другой вызывающий код должны использовать её, а не дублировать
 * разбор пути.
 *
 * Разбор идёт по `pathname` последнего (самого глубокого) матча — тот же приём, что уже
 * применяет `CopilotPanelHost.isLibraryRouteActive`, а не по `routeId`: в кодовой базе роуты
 * заведены как code-based TanStack-маршруты без явных строковых id, поэтому `pathname` — это
 * единственный стабильный дескриптор активного листа. Сегменты вида `$projectId` в описании
 * маршрута выше (`routes.tsx`) соответствуют динамическим id — но сверяться нужно с count и
 * позицией сегментов, поэтому сравнение идёт по маскированному шаблону (id-подобные сегменты
 * заменяются на плейсхолдер) в паре с извлечением конкретных `params` для entityId/sceneId.
 */
export function resolveCopilotThreadScopeFromMatches(
  matches: ReturnType<typeof useMatches>,
): CopilotThreadScope {
  const leaf = matches[matches.length - 1];
  const pathname = leaf?.pathname;

  if (typeof pathname !== 'string' || pathname.length === 0) {
    return { surface: 'project' };
  }

  if (pathname === '/library' || pathname.startsWith('/library/')) {
    return { surface: 'library' };
  }

  const params = (leaf?.params ?? {}) as Record<string, unknown>;
  const segments = pathname.split('/').filter((segment) => segment.length > 0);

  // Все интересующие нас маршруты живут под /projects/$projectId/... — за исключением /library
  // (обработан выше). Всё прочее (хаб проекта, /projects, /settings, неизвестные пути) — фолбэк.
  if (segments[0] !== 'projects' || segments.length < 2) {
    return { surface: 'project' };
  }

  // segments: ['projects', ':projectId', ...rest]
  const rest = segments.slice(2);

  if (rest.length === 0) {
    return { surface: 'project' };
  }

  if (rest[0] === 'sessions') {
    return { surface: 'session' };
  }

  if (rest[0] !== 'story' || rest.length < 2) {
    return { surface: 'project' };
  }

  const storyRest = rest.slice(1);
  const [section] = storyRest;

  if (section === 'parameters') {
    return { surface: 'parameters' };
  }

  if (section === 'draft') {
    return { surface: 'draft' };
  }

  if (section === 'map') {
    return { surface: 'map' };
  }

  if (section === 'memory') {
    return { surface: 'memory' };
  }

  if (section === 'profile-fields') {
    return { surface: 'profile-fields' };
  }

  if (section === 'scenes') {
    const sceneId = typeof params.sceneId === 'string' ? params.sceneId : undefined;
    // /story/scenes без id — обзорный список сцен («Игра и последствия»): проектная поверхность
    // (все операции, включая scene.propose), а не «подготовка сцены» без открытой сцены.
    return sceneId === undefined ? { surface: 'project' } : { surface: 'scene', sceneId };
  }

  if (section === 'world' && storyRest[1] === 'wiki') {
    return { surface: 'world-wiki' };
  }

  const entityKindIdBySection: Partial<Record<string, StoryEntityKindId>> = {
    characters: 'character',
    groups: 'faction',
    locations: 'location',
    items: 'item',
    canon: 'rule',
    storylines: 'quest',
    species: 'species',
    'magic-systems': 'magic-system',
  };
  const entityKindId = section === undefined ? undefined : entityKindIdBySection[section];

  if (entityKindId !== undefined && storyRest[2] === 'wiki') {
    const entityIdParam = [
      'characterId',
      'groupId',
      'locationId',
      'itemId',
      'canonId',
      'storylineId',
      'speciesId',
      'magicSystemId',
    ].find((key) => typeof params[key] === 'string');
    const entityId = entityIdParam === undefined ? undefined : (params[entityIdParam] as string);

    return entityId === undefined
      ? { surface: 'entity', entityKindId }
      : { surface: 'entity', entityId, entityKindId };
  }

  // relations/$relationId и прочие нераспознанные story-подпути — без ограничений (фолбэк-хаб).
  return { surface: 'project' };
}
