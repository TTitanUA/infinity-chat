import { formatRelationMatrixParticipantCompact } from './story-relation-prompt-formatters';
import type { RelationScoutPassId, RelationToolConfig } from './story-project-hub-relation-tools';
import type { StoryCodexEntity } from './story-project-hub-map-model';

export function createRelationValidationCategoryRules(
  passIds: readonly RelationScoutPassId[],
): readonly string[] {
  const rules: string[] = [];

  if (passIds.includes('social_relations')) {
    rules.push(
      '- Для social_relations проверь родство, супругов, дружбу, конфликт, опеку и принадлежность персонажей к группам.',
    );
  }

  if (passIds.includes('character_pair_audit')) {
    rules.push(
      '- Для character_pair_audit отдельно проверь пары уже существующих персонажей, которые могли быть пропущены первым проходом.',
    );
    rules.push(
      '- Если в черновике есть формулы вроде "к бабушке с дедушкой" или "у бабушки и дедушки", и Бабушка/Дедушка есть как отдельные персонажи, верни связь между ними.',
    );
  }

  if (passIds.includes('family_kinship_audit')) {
    rules.push(
      '- Для family_kinship_audit отдельно собери родственную сетку персонажей: супруги, брат/сестра, бабушка/дедушка ↔ внуки/внучки, опека старших родственников.',
    );
    rules.push(
      '- Если дети едут "к бабушке с дедушкой" и Бабушка/Дедушка/дети существуют как отдельные персонажи, верни отдельные связи каждого ребенка с каждым старшим родственником.',
    );
    rules.push(
      '- Не склеивай родственную связь с эмоциональным конфликтом в отдельный дубль: брат/сестра может содержать tension про обиду.',
    );
  }

  if (passIds.includes('group_membership_audit')) {
    rules.push(
      '- Для group_membership_audit отдельно проверь связи персонаж ↔ группа: членство, лидерство, роль внутри группы, принадлежность и социальное давление.',
    );
    rules.push(
      '- Не превращай личные связи персонаж ↔ персонаж и бытовые связи с локациями в групповые candidates.',
    );
  }

  if (passIds.includes('group_to_group_audit')) {
    rules.push(
      '- Для group_to_group_audit отдельно проверь связи группа ↔ группа: союз, конфликт, иерархия, давление, пересечение и социальная граница.',
    );
    rules.push(
      '- Если группа местных детей и семейная/приезжая группа пересекаются через персонажей, верни отдельную group ↔ group связь.',
    );
  }

  if (passIds.includes('entity_location_relations')) {
    rules.push(
      '- Для entity_location_relations проверь, где персонажи и группы живут, гостят, бывают, работают, чем владеют и что используют как базу.',
    );
    rules.push(
      '- Для entity_location_relations возвращай только персонаж/группа ↔ локация: sourceRefSlug должен ссылаться на персонажа или группу, targetRefSlug должен ссылаться на локацию.',
    );
    rules.push(
      '- Не включай канон ↔ локация, локация ↔ канон и персонаж ↔ персонаж в location candidates: это другие тулы.',
    );
  }

  if (passIds.includes('location_topology')) {
    rules.push(
      '- Для location_topology проверь связи локация ↔ локация: часть/внутри/рядом/путь/маршрут/вход.',
    );
    rules.push(
      '- Для location_topology возвращай только локация ↔ локация между уже существующими refSlug локаций.',
    );
  }

  if (passIds.includes('canon_relations')) {
    rules.push(
      '- Для canon_relations проверь, какие факты канона объясняют, ограничивают или фиксируют состояние персонажей, групп и локаций.',
    );
    rules.push(
      '- Для canon_relations возвращай только связи, где sourceRefSlug или targetRefSlug ссылается на существующий канон/rule.',
    );
    rules.push(
      '- Не включай пары без канона: персонаж ↔ персонаж, персонаж ↔ группа, персонаж/группа ↔ локация и локация ↔ локация относятся к другим тулам.',
    );
    rules.push(
      '- Если scout пропустил очевидную связь существующего факта канона с персонажем, группой, локацией или другим фактом канона, добавь ее.',
    );
  }

  return rules;
}

export function createRelationScoutCategoryRules(
  categoryId: RelationScoutPassId,
  relationTool: RelationToolConfig,
): {
  readonly rules: readonly string[];
  readonly summary: string;
} {
  switch (categoryId) {
    case 'group_membership_audit':
      return {
        summary:
          'Фокус этого прохода: принадлежность персонажей к группам. Нужно проверить уже существующие refSlug персонажей против refSlug групп и найти членство, лидерство, роль, социальную зависимость или давление.',
        rules: [
          '- Это не общий социальный проход: ищи только пары персонаж ↔ группа.',
          '- Проверь каждую строку матрицы персонаж-группа. Не останавливайся после одного главного героя.',
          '- Хорошие кандидаты: ребенок входит в семью, местный друг входит в компанию, персонаж лидер группы, персонаж под давлением группы, персонаж внешний для группы, но регулярно с ней действует.',
          '- Если черновик перечисляет участников группы через фразу вроде "местные друзья: Дэн, Тёма и Сашка", верни отдельную связь каждого названного персонажа с этой группой.',
          '- Если семейная группа уже есть как сущность, связывай с ней конкретных персонажей, которые логически входят в этот семейный круг.',
          '- Не возвращай персонаж ↔ персонаж: брат/сестра, дружба, личный конфликт и наставничество относятся к тулу персонажей.',
          '- Не возвращай группа/персонаж ↔ локация: база, дом, место сбора и зона влияния относятся к тулу локаций.',
        ],
      };
    case 'group_to_group_audit':
      return {
        summary:
          'Фокус этого прохода: связи между группами. Нужно проверить уже существующие refSlug групп между собой и найти социальную границу, союз, конфликт, давление, пересечение или иерархию.',
        rules: [
          '- Это не проход членства: ищи только пары группа ↔ группа.',
          '- Проверь каждую строку матрицы групп. Не останавливайся после первой очевидной пары.',
          '- Хорошие кандидаты: семья приезжих ↔ местные дети, жители деревни ↔ приезжие, компания друзей ↔ школьная группа, старшие ↔ младшие.',
          '- Если группы связаны через одних и тех же персонажей или через регулярное совместное действие, это может быть полезная group ↔ group связь.',
          '- Не возвращай персонаж ↔ группа: членство и лидерство относятся к group_membership_audit.',
          '- Не возвращай группа ↔ локация: база, дом, место сбора и зона влияния относятся к тулу локаций.',
        ],
      };
    case 'family_kinship_audit':
      return {
        summary:
          'Фокус этого прохода: родственная сетка персонажей. Нужно найти устойчивые family/kinship связи между уже существующими refSlug персонажей, даже если черновик формулирует их через бытовую фразу.',
        rules: [
          '- Это не общий социальный проход: ищи только родство и семейную опеку между character ↔ character.',
          '- Проверь каждую строку матрицы на родственную связь. Не останавливайся после пары брат/сестра или супруги.',
          '- Если черновик говорит "они едут к бабушке с дедушкой", "дети живут у бабушки и дедушки", "дом бабушки и дедушки", а в списке есть дети и отдельные персонажи Бабушка/Дедушка, построй полную сетку: Бабушка ↔ каждый ребенок и Дедушка ↔ каждый ребенок.',
          '- Не заменяй Бабушка + Дедушка одной группой и не возвращай связь с абстрактными "родители" или "семья", если сейчас запущен тул персонажей.',
          '- Если точный термин неизвестен, используй осторожный тип вроде "старший родственник/ребенок" или "родственная опека", но не пропускай очевидную родственную роль.',
          '- Возвращай отдельные строки KEEP для каждой полезной пары, например: KEEP Бабушка (CH_GRANDMA_1) -> Максим (CH_MAKSIM_1): бабушка/внук.',
        ],
      };
    case 'character_pair_audit':
      return {
        summary:
          'Фокус этого прохода: аудит пар персонажей через матрицу. Нужно пройтись по уже существующим персонажам и найти очевидные связи character ↔ character, которые мог пропустить общий социальный проход.',
        rules: [
          '- Это не творческий список новых персонажей, а проверка готовой матрицы пар среди существующих refSlug персонажей.',
          '- Не ищи только одну подсказанную пару: проверь каждую строку матрицы, включая тихие бытовые и семейные пары.',
          '- В ответе используй KEEP только для пар, где связь нужна истории. Для остальных можно кратко писать SKIP, но validator обязан игнорировать SKIP.',
          '- Обязательно проверь семейные пары и старших родственников: бабушка ↔ дедушка, мать ↔ отец, брат ↔ сестра, старший ↔ младший.',
          '- Если черновик говорит "к бабушке с дедушкой", "у бабушки и дедушки", "дедушка с бабушкой", а оба персонажа существуют отдельно, это сильный кандидат на связь между ними.',
          '- Не возвращай связи персонаж ↔ группа и персонаж ↔ локация: этот проход только для character ↔ character.',
          '- Если пара очевидна по логике истории, но не названа прямым словом "супруги", все равно верни осторожный тип связи вроде "семейная пара" или "старшие родственники".',
        ],
      };
    case 'social_relations':
      if (relationTool.id === 'characters') {
        return {
          summary:
            'Фокус этого прохода: только персонаж ↔ персонаж. Ищи родство, дружбу, конфликт, опеку, власть, зависимость, наставничество и личные тайны между персонажами.',
          rules: [
            '- Хорошие кандидаты: брат и сестра, бабушка и дедушка как супруги, друзья, соперники, наставник и подопечный.',
            '- Не возвращай связи персонаж ↔ группа: член семьи, член компании, лидер группы и похожее относится к тулу групп.',
            '- Не возвращай связи персонаж ↔ локация: живет, гостит, владеет, бывает, база и похожее относится к тулу локаций.',
            '- Если участники выглядят как группа людей ("бабушка и дедушка"), разделяй их только если обе стороны уже есть как отдельные персонажи.',
          ],
        };
      }

      return {
        summary:
          'Фокус этого прохода: персонаж ↔ группа и группа ↔ группа. Ищи принадлежность, лидерство, иерархию, союз, конфликт и социальное давление.',
        rules: [
          '- Хорошие кандидаты: персонаж входит в семью, лидер компании друзей, группа конфликтует с другой группой, староста связан с жителями.',
          '- Не возвращай связи персонаж ↔ персонаж: брат/сестра, дружба, супруги, личный конфликт относятся к тулу персонажей.',
          '- Не возвращай связи группа ↔ локация: база, дом, место сбора и зона влияния относятся к тулу локаций.',
          '- Если в черновике есть семейная группа, связывай ключевых членов с этой группой.',
        ],
      };
    case 'entity_location_relations':
      return {
        summary:
          'Фокус этого прохода: персонаж/группа ↔ локация. Ищи где живут, гостят, бывают, работают, чем владеют и что используют как базу.',
        rules: [
          '- Это не общий location-проход: ищи только пары персонаж/группа ↔ локация.',
          '- Пройди каждую строку матрицы. Не останавливайся на главном герое или первой очевидной базе.',
          '- Хорошие кандидаты: персонаж живет летом в доме, группа использует дом как базу, хозяин владеет домом, дети гостят у родственников.',
          '- Если черновик говорит "дети едут к бабушке с дедушкой", проверь связи детей с домом/деревней и связи бабушки/дедушки с домом.',
          '- Если персонажи будут регулярно находиться в месте, это связь даже без драматического конфликта.',
          '- Бытовые связи важны: без них сцена не понимает, где персонажи спят, едят, встречаются и откуда стартуют.',
          '- Не возвращай канон ↔ локация: факты канона связывает отдельный тул канона.',
          '- Не возвращай локация ↔ локация: топологию проверяет отдельный проход location_topology.',
        ],
      };
    case 'location_topology':
      return {
        summary:
          'Фокус этого прохода: локация ↔ локация. Ищи часть/внутри/рядом/путь/маршрут/вход, но только между локациями, уже заведенными как сущности.',
        rules: [
          '- Это не проход присутствия персонажей: ищи только пары локация ↔ локация.',
          '- Пройди каждую строку матрицы. Бытовая география важна даже без драматического конфликта.',
          '- Хорошие кандидаты: дом находится в деревне, тропа ведет к реке, поляна внутри леса, магазин рядом с площадью.',
          '- Если второй локации нет в списке сущностей, упомяни ее как спорную в тексте, но validator обязан отбросить такую связь.',
          '- Не связывай персонажей в этом проходе: здесь только локация ↔ локация.',
          '- Не связывай канон с локацией в этом проходе: это отдельный тул канона.',
        ],
      };
    case 'canon_relations':
      return {
        summary:
          'Фокус этого прохода: канон ↔ сущность. Нужно проверить уже существующие факты канона против персонажей, групп, локаций и других фактов канона.',
        rules: [
          '- Это не общий проход связей: ищи только пары, где минимум один участник - факт канона/rule.',
          '- Проверь каждую строку матрицы канон-сущность. Не останавливайся после первой тайны или первой локации.',
          '- Хорошие кандидаты: факт канона ограничивает поведение персонажа, объясняет тайну локации, задает правило группы, фиксирует стартовое условие или связывает две принятые установки.',
          '- Если канон описывает тайну/традицию/запрет, проверь носителей знания, место действия, хранителей тайны и персонажей, чьи действия этот факт ограничивает.',
          '- Связь должна включать минимум один факт канона из списка сущностей.',
          '- Не возвращай связи без канона: брат/сестра, членство в группе, проживание в доме, маршрут и соседство относятся к другим тулам.',
          '- Не превращай канон в новую сущность: связывай только уже заведенные факты с уже заведенными персонажами, группами или локациями.',
        ],
      };
  }
}

export function formatCharacterPairAuditMatrix(entities: readonly StoryCodexEntity[]): string {
  const characters = entities.filter(
    (entity) => entity.status === 'active' && entity.kindId === 'character',
  );

  if (characters.length < 2) {
    return '- недостаточно активных персонажей для матрицы';
  }

  const lines: string[] = [];

  for (let leftIndex = 0; leftIndex < characters.length - 1; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < characters.length; rightIndex += 1) {
      lines.push(
        `- ${formatRelationMatrixParticipantCompact(characters[leftIndex]!)} <-> ${formatRelationMatrixParticipantCompact(
          characters[rightIndex]!,
        )}`,
      );
    }
  }

  return lines.join('\n');
}

export function formatGroupMembershipAuditMatrix(entities: readonly StoryCodexEntity[]): string {
  const characters = entities.filter(
    (entity) => entity.status === 'active' && entity.kindId === 'character',
  );
  const groups = entities.filter(
    (entity) => entity.status === 'active' && entity.kindId === 'faction',
  );

  if (characters.length === 0 || groups.length === 0) {
    return '- недостаточно активных персонажей или групп для матрицы';
  }

  return characters
    .flatMap((character) =>
      groups.map(
        (group) =>
          `- ${formatRelationMatrixParticipantCompact(character)} -> ${formatRelationMatrixParticipantCompact(
            group,
          )}`,
      ),
    )
    .join('\n');
}

export function formatGroupToGroupAuditMatrix(entities: readonly StoryCodexEntity[]): string {
  const groups = entities.filter(
    (entity) => entity.status === 'active' && entity.kindId === 'faction',
  );

  if (groups.length < 2) {
    return '- недостаточно активных групп для матрицы';
  }

  const lines: string[] = [];

  for (let leftIndex = 0; leftIndex < groups.length - 1; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < groups.length; rightIndex += 1) {
      lines.push(
        `- ${formatRelationMatrixParticipantCompact(groups[leftIndex]!)} <-> ${formatRelationMatrixParticipantCompact(
          groups[rightIndex]!,
        )}`,
      );
    }
  }

  return lines.join('\n');
}

export function formatEntityLocationAuditMatrix(entities: readonly StoryCodexEntity[]): string {
  const actors = entities.filter(
    (entity) =>
      entity.status === 'active' && (entity.kindId === 'character' || entity.kindId === 'faction'),
  );
  const locations = entities.filter(
    (entity) => entity.status === 'active' && entity.kindId === 'location',
  );

  if (actors.length === 0 || locations.length === 0) {
    return '- недостаточно активных персонажей/групп или локаций для матрицы';
  }

  return actors
    .flatMap((actor) =>
      locations.map(
        (location) =>
          `- ${formatRelationMatrixParticipantCompact(actor)} -> ${formatRelationMatrixParticipantCompact(
            location,
          )}`,
      ),
    )
    .join('\n');
}

export function formatLocationTopologyAuditMatrix(entities: readonly StoryCodexEntity[]): string {
  const locations = entities.filter(
    (entity) => entity.status === 'active' && entity.kindId === 'location',
  );

  if (locations.length < 2) {
    return '- недостаточно активных локаций для матрицы';
  }

  const lines: string[] = [];

  for (let leftIndex = 0; leftIndex < locations.length - 1; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < locations.length; rightIndex += 1) {
      lines.push(
        `- ${formatRelationMatrixParticipantCompact(locations[leftIndex]!)} <-> ${formatRelationMatrixParticipantCompact(
          locations[rightIndex]!,
        )}`,
      );
    }
  }

  return lines.join('\n');
}

export function formatCanonRelationAuditMatrix(entities: readonly StoryCodexEntity[]): string {
  const canonFacts = entities.filter(
    (entity) => entity.status === 'active' && entity.kindId === 'rule',
  );
  const targets = entities.filter(
    (entity) =>
      entity.status === 'active' &&
      (entity.kindId === 'character' ||
        entity.kindId === 'faction' ||
        entity.kindId === 'location'),
  );

  if (canonFacts.length === 0) {
    return '- нет активных фактов канона для матрицы';
  }

  const lines: string[] = [];

  if (targets.length > 0) {
    lines.push('Канон ↔ персонажи/группы/локации:');
    lines.push(
      ...canonFacts.flatMap((canonFact) =>
        targets.map(
          (target) =>
            `- ${formatRelationMatrixParticipantCompact(canonFact)} <-> ${formatRelationMatrixParticipantCompact(
              target,
            )}`,
        ),
      ),
    );
  }

  if (canonFacts.length > 1) {
    lines.push('', 'Канон ↔ канон:');

    for (let leftIndex = 0; leftIndex < canonFacts.length - 1; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < canonFacts.length; rightIndex += 1) {
        lines.push(
          `- ${formatRelationMatrixParticipantCompact(canonFacts[leftIndex]!)} <-> ${formatRelationMatrixParticipantCompact(
            canonFacts[rightIndex]!,
          )}`,
        );
      }
    }
  }

  return lines.length > 0 ? lines.join('\n') : '- нет подходящих сущностей для связей канона';
}
