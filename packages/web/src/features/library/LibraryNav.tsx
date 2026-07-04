import type { JSX } from 'react';
import styles from './StoryAttributeLibraryScreen.module.css';

export type LibrarySection = 'attributes' | 'groups';

export type LibraryNavProps = {
  readonly active: LibrarySection;
  readonly onSelectAttributes: () => void;
  readonly onSelectGroups: () => void;
};

/**
 * Навигация «Атрибуты | Категории» библиотеки: два раздела ведут на РАЗНЫЕ роуты (/library и
 * /library/groups), поэтому активный сегмент определяется текущим роутом (проп `active`), а не
 * локальным стейтом — в отличие от табов настроек (SettingsSurface), которые переключают панель
 * внутри одного экрана. Паттерн разметки (role="tablist"/role="tab") тот же, что уже есть в
 * SettingsSurface — переиспользуем стили `.tabs`/`.tab`-эквивалент (`.nav`/`.navLink`) из
 * StoryAttributeLibraryScreen.module.css, общего для обоих экранов библиотеки.
 */
export function LibraryNav({ active, onSelectAttributes, onSelectGroups }: LibraryNavProps): JSX.Element {
  return (
    <nav aria-label="Разделы библиотеки" className={styles.nav} role="tablist">
      <button
        aria-selected={active === 'attributes'}
        className={styles.navLink}
        onClick={onSelectAttributes}
        role="tab"
        tabIndex={active === 'attributes' ? 0 : -1}
        type="button"
      >
        Атрибуты
      </button>
      <button
        aria-selected={active === 'groups'}
        className={styles.navLink}
        onClick={onSelectGroups}
        role="tab"
        tabIndex={active === 'groups' ? 0 : -1}
        type="button"
      >
        Категории
      </button>
    </nav>
  );
}
