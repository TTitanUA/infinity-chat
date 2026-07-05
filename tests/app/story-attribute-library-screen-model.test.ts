import { describe, expect, it } from 'vitest';
import type { IpcResponse } from '@shared/ipc';
import {
  createEmptyLibraryTemplateForm,
  createLibraryTemplateFormFromCopilotDraft,
  createLibraryTemplateFormFromTemplate,
  describeLibraryFieldGroup,
  getLibraryFieldGroupOptions,
  libraryTemplateToProfileFieldForm,
  sortLibraryTemplates,
  validateLibraryTemplateForm,
} from '@features/library/story-attribute-library-screen-model';

type StoryAttributeLibraryTemplate = IpcResponse<'storyLibrary:listTemplates'>[number];

const timestamp = '2026-06-18T12:00:00.000Z';

describe('story attribute library screen model', () => {
  it('builds an empty template draft with the NSFW flag off', () => {
    expect(createEmptyLibraryTemplateForm()).toMatchObject({
      // Приватность по умолчанию (Ф7a, `4453e296`): новые поля/шаблоны стартуют private —
      // тест переиспользует `createEmptyProfileFieldForm()`, которому и сменили дефолт.
      defaultVisibility: 'private',
      fieldType: 'tag_list',
      isNsfw: false,
      valueFormat: 'compact_tags',
    });
  });

  it('maps a tag-list template into the editable form, carrying NSFW + separator', () => {
    const form = createLibraryTemplateFormFromTemplate(
      template({
        key: 'intimate_preferences',
        label: 'Интимные предпочтения (18+)',
        fieldType: 'tag_list',
        valueFormat: 'compact_tags',
        defaultVisibility: 'private',
        isNsfw: true,
        settings: { separator: '; ' },
      }),
    );

    expect(form).toMatchObject({
      key: 'intimate_preferences',
      label: 'Интимные предпочтения (18+)',
      fieldType: 'tag_list',
      valueFormat: 'compact_tags',
      defaultVisibility: 'private',
      isNsfw: true,
    });
    expect(form.settings.tagSeparator).toBe('; ');
  });

  it('maps a select template options into the editable text area', () => {
    const form = createLibraryTemplateFormFromTemplate(
      template({
        key: 'combat_style',
        fieldType: 'select',
        valueFormat: 'enum_one',
        settings: { options: ['Фехтование', 'Магия'] },
      }),
    );

    expect(form.settings.selectOptionsText).toBe('Фехтование\nМагия');
  });

  it('strips the NSFW flag when projecting a template into a project field form', () => {
    const projectForm = libraryTemplateToProfileFieldForm(
      template({ key: 'appearance', isNsfw: true, defaultVisibility: 'private' }),
    );

    expect(projectForm).not.toHaveProperty('isNsfw');
    expect(projectForm).toMatchObject({ key: 'appearance', defaultVisibility: 'private' });
  });

  it('validates the reused profile-field rules (key format)', () => {
    expect(
      validateLibraryTemplateForm({ ...createEmptyLibraryTemplateForm(), label: 'X', key: 'Bad Key' }),
    ).toBe('Ключ поля должен быть в формате latin_snake_case.');
    expect(
      validateLibraryTemplateForm({ ...createEmptyLibraryTemplateForm(), label: 'X', key: 'good_key' }),
    ).toBeNull();
  });

  it('offers the loaded global groups without the "+ new category" entry', () => {
    const options = getLibraryFieldGroupOptions([
      { key: 'appearance', label: 'Облик' },
      { key: 'inner', label: 'Внутренний мир' },
      { key: 'social', label: 'Связи и социальное' },
      { key: 'notes', label: 'Заметки' },
    ]);

    expect(options.map((option) => option.label)).toEqual([
      'Без категории (Прочее)',
      'Облик',
      'Внутренний мир',
      'Связи и социальное',
      'Заметки',
    ]);
    // Категории создаются на своём экране («Категории»), а не инлайн из формы шаблона — «+ Новая
    // категория…» из проектного селекта здесь отсутствует.
    expect(options.some((option) => option.label.startsWith('+'))).toBe(false);
  });

  it('offers a custom (non-seed) global group alongside the system ones', () => {
    const options = getLibraryFieldGroupOptions([
      { key: 'appearance', label: 'Облик' },
      { key: 'g_custom_gear', label: 'Снаряжение' },
    ]);

    expect(options.map((option) => option.label)).toEqual([
      'Без категории (Прочее)',
      'Облик',
      'Снаряжение',
    ]);
  });

  it('describes the template category by the loaded global group label', () => {
    const groups = [
      { key: 'appearance', label: 'Облик' },
      { key: 'inner', label: 'Внутренний мир' },
    ];

    expect(
      describeLibraryFieldGroup(template({ settings: { separator: '; ', group: 'inner' } }), groups),
    ).toBe('Внутренний мир');
    expect(
      describeLibraryFieldGroup(template({ settings: { separator: '; ' } }), groups),
    ).toBeNull();
    // Неизвестный (легаси/рукописный, отсутствующий в справочнике) ключ показываем как есть.
    expect(
      describeLibraryFieldGroup(template({ settings: { group: 'g_custom_123' } }), groups),
    ).toBe('g_custom_123');
  });

  // Направление «Принять заполняет форму»: черновик соавтора (уже резолвнутый payload-схемой —
  // дефолты применены) маппится в ту же форму, что редактирование существующего шаблона.
  it('maps a copilot proposal draft into the editable form', () => {
    const form = createLibraryTemplateFormFromCopilotDraft({
      kindId: 'character',
      key: 'combat_style',
      label: 'Боевой стиль',
      description: 'Как персонаж дерётся.',
      fieldType: 'select',
      valueFormat: 'enum_one',
      genderScope: 'all',
      defaultVisibility: 'private',
      includeInContext: true,
      isRequired: false,
      isNsfw: false,
      promptHint: 'Подсказка.',
      settings: { options: ['Фехтование', 'Магия'] },
    });

    expect(form).toMatchObject({
      key: 'combat_style',
      label: 'Боевой стиль',
      description: 'Как персонаж дерётся.',
      fieldType: 'select',
      valueFormat: 'enum_one',
      genderScope: 'all',
      defaultVisibility: 'private',
      includeInContext: true,
      isRequired: false,
      isNsfw: false,
      promptHint: 'Подсказка.',
    });
    expect(form.settings.selectOptionsText).toBe('Фехтование\nМагия');
  });

  it('sorts templates by sort order then key', () => {
    expect(
      sortLibraryTemplates([
        template({ id: 'c', key: 'c', sortOrder: 200 }),
        template({ id: 'a', key: 'a', sortOrder: 100 }),
        template({ id: 'b', key: 'b', sortOrder: 100 }),
      ]).map((entry) => entry.id),
    ).toEqual(['a', 'b', 'c']);
  });
});

function template(
  overrides: Partial<StoryAttributeLibraryTemplate> = {},
): StoryAttributeLibraryTemplate {
  return {
    id: 'template-1',
    kindId: 'character',
    key: 'appearance',
    label: 'Внешность',
    description: 'Видимые признаки.',
    fieldType: 'tag_list',
    valueFormat: 'sd_visual_tags',
    genderScope: 'all',
    defaultVisibility: 'public',
    includeInContext: true,
    isRequired: false,
    isNsfw: false,
    promptHint: '',
    settings: { separator: '; ' },
    sortOrder: 100,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}
