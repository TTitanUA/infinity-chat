export type StoryHubExtractionDialogScope =
  | 'canon'
  | 'characters'
  | 'groups'
  | 'locations'
  | 'relations'
  | 'storylines';

export type StoryHubExtractionDialogCopy = {
  readonly entityNoun: string;
  readonly entityProfileNoun: string;
  readonly title: string;
  readonly titleId: string;
};

export function getStoryHubExtractionDialogCopy(
  scope: StoryHubExtractionDialogScope,
): StoryHubExtractionDialogCopy {
  switch (scope) {
    case 'characters':
      return {
        entityNoun: 'персонажей',
        entityProfileNoun: 'персонажа',
        title: 'Создание персонажей из черновика',
        titleId: 'character-extraction-title',
      };
    case 'locations':
      return {
        entityNoun: 'локации',
        entityProfileNoun: 'локации',
        title: 'Создание локаций из черновика',
        titleId: 'location-extraction-title',
      };
    case 'groups':
      return {
        entityNoun: 'группы',
        entityProfileNoun: 'группы',
        title: 'Создание групп из черновика',
        titleId: 'group-extraction-title',
      };
    case 'canon':
      return {
        entityNoun: 'факты канона',
        entityProfileNoun: 'факта канона',
        title: 'Создание фактов канона из черновика',
        titleId: 'canon-extraction-title',
      };
    case 'storylines':
      return {
        entityNoun: 'линии истории',
        entityProfileNoun: 'линии истории',
        title: 'Создание линий истории из черновика',
        titleId: 'storyline-extraction-title',
      };
    case 'relations':
      return {
        entityNoun: 'связей',
        entityProfileNoun: 'связи',
        title: 'Создание связей из черновика',
        titleId: 'relation-extraction-title',
      };
  }
}
