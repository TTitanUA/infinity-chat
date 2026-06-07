import { BookOpen, Brain, MapPin, Route, ScrollText, User, Users } from 'lucide-react';
import type { StoryHubLayer } from './story-project-hub-ui';

export const sliceOfLifeStoryHubTemplate = {
  id: 'slice-of-life',
  name: 'Slice of life',
  summary: 'Повседневная история с мягкой драмой',
  description:
    'Фокус на обычных ситуациях, отношениях, настроении и маленьких решениях, которые постепенно меняют состояние истории.',
  details: [
    'Темп: спокойные сцены с вниманием к деталям.',
    'Состояние сцены: настроение, энергия, стресс, комфорт, связь и ритм рутины.',
    'Подходит для камерных историй, бытовой мистики, романтики, взросления и городских зарисовок.',
  ],
} as const;

export const storyHubLayers: readonly StoryHubLayer[] = [
  {
    buttonLabel: 'Показать слой персонажей',
    icon: User,
    id: 'characters',
    label: 'Персонажи',
    summary: 'Кто действует в истории и кому нужен отдельный экран настройки.',
  },
  {
    buttonLabel: 'Показать слой групп',
    icon: Users,
    id: 'groups',
    label: 'Группы',
    summary: 'Семьи, компании, организации и другие коллективные акторы истории.',
  },
  {
    buttonLabel: 'Показать слой локаций',
    icon: MapPin,
    id: 'locations',
    label: 'Локации',
    summary: 'Где происходят события и какие места уже просматриваются из черновика.',
  },
  {
    buttonLabel: 'Показать слой канона',
    icon: BookOpen,
    id: 'canon',
    label: 'Канон',
    summary: 'Принятые факты, ограничения и решения, которые нельзя случайно переписать.',
  },
  {
    buttonLabel: 'Показать слой линий истории',
    icon: Route,
    id: 'storylines',
    label: 'Линии истории',
    summary: 'Конфликты, тайны, эмоциональные арки и открытые сюжетные нити.',
  },
  {
    buttonLabel: 'Показать слой сцен',
    icon: ScrollText,
    id: 'scenes',
    label: 'Сцены',
    summary: 'Будущие игровые сцены. Пока это подготовочный слой, не список сессий.',
  },
  {
    buttonLabel: 'Показать слой памяти',
    icon: Brain,
    id: 'memory',
    label: 'Память',
    summary: 'Черновик, рабочие заметки и будущий канон, которые питают историю.',
  },
] as const;
