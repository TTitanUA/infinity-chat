import { describe, expect, it } from 'vitest';
import { createEmptyProfileFieldForm } from '@features/story/story-profile-fields-screen-model';
import {
  applyProfileFieldCreateProposalToForm,
  parseProfileFieldCreateToolCall,
  PROFILE_FIELD_CREATE_TOOL_NAME,
} from '@features/story/story-profile-field-assistant-tools';

describe('story profile field assistant tools', () => {
  it('parses a profile field creation tool-call and applies it to the draft form', () => {
    const toolCall = parseProfileFieldCreateToolCall(
      JSON.stringify({
        tool: PROFILE_FIELD_CREATE_TOOL_NAME,
        arguments: {
          summary: 'Поле для конфликтного стиля персонажа.',
          field: {
            defaultVisibility: 'private',
            description: 'Как персонаж действует в конфликте.',
            fieldType: 'select',
            genderScope: 'female',
            includeInContext: true,
            isRequired: false,
            key: 'combat_style',
            label: 'Боевой стиль',
            promptHint: 'Выбери один устойчивый стиль, не сценическое действие.',
            settings: {
              options: ['Фехтование', 'Магия', 'Фехтование'],
            },
            valueFormat: 'enum_one',
          },
        },
      }),
    );

    expect(toolCall).toEqual(
      expect.objectContaining({
        summary: 'Поле для конфликтного стиля персонажа.',
      }),
    );

    const form = applyProfileFieldCreateProposalToForm(
      createEmptyProfileFieldForm(),
      toolCall!.proposal,
    );

    expect(form).toMatchObject({
      defaultVisibility: 'private',
      description: 'Как персонаж действует в конфликте.',
      fieldType: 'select',
      genderScope: 'female',
      includeInContext: true,
      isRequired: false,
      key: 'combat_style',
      label: 'Боевой стиль',
      promptHint: 'Выбери один устойчивый стиль, не сценическое действие.',
      valueFormat: 'enum_one',
    });
    expect(form.settings.selectOptionsText).toBe('Фехтование\nМагия');
  });
});
