import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { useUiStore } from '@app/state';
import {
  StoryCodexTocPanel,
  StoryEntityWikiDocumentView,
} from '@features/story/StoryEntityWikiScreen';
import type {
  CharacterAgent,
  CharacterAgentDraft,
  ProfileFieldSchema,
} from '@features/story/story-character-profile-model';
import type { StoryEntityWikiDocument } from '@features/story/story-entity-wiki-model';
import { buildStoryCodexToc } from '@features/story/story-entity-wiki-model';

// Пропсы инлайн-редактирования сегмента (Ф3c), лида/агента (Ф0-снос классики) и карточки
// перспективы (Ф-perspectives-crud) обязательны у StoryEntityWikiDocumentView — большинство
// кейсов ниже ничего не редактирует, поэтому используют один и тот же набор заглушек (agent=null:
// секция агента рендерит «Настроить агента», не мешает остальным ассертам).
function noEditProps(): {
  readonly agent: CharacterAgent | null;
  readonly agentSaveError: string;
  readonly agentSaving: boolean;
  readonly editingFieldKey: string | null;
  readonly isAgentEditing: boolean;
  readonly isLeadEditing: boolean;
  readonly leadSaveError: string;
  readonly leadSaving: boolean;
  readonly onAgentEditCancel: () => void;
  readonly onAgentEditStart: () => void;
  readonly onAgentSave: (draft: CharacterAgentDraft) => Promise<void>;
  readonly onLeadEditCancel: () => void;
  readonly onLeadEditStart: () => void;
  readonly onLeadSave: (input: {
    readonly age: string;
    readonly gender: string;
    readonly importance: string;
    readonly name: string;
    readonly summary: string;
  }) => Promise<void>;
  readonly onOpenRelation: (relationId: string) => void;
  readonly onPerspectiveCreateStart: () => void;
  readonly onPerspectiveDeleteRequest: (stateId: string) => void;
  readonly onPerspectiveEditCancel: () => void;
  readonly onPerspectiveEditSave: (input: {
    readonly stateId: string;
    readonly kind: 'sentiment' | 'belief' | 'phantom' | 'desiredImage' | 'currentThought' | 'drive';
    readonly summary: string;
    readonly confidence: number;
    readonly band: number | null;
  }) => Promise<void>;
  readonly onPerspectiveEditStart: (stateId: string) => void;
  readonly onRelationCreateStart: () => void;
  readonly onSegmentEditCancel: () => void;
  readonly onSegmentEditStart: (fieldKey: string) => void;
  readonly onSegmentSave: (input: {
    readonly fieldKey: string;
    readonly value: string;
    readonly visibility: 'private' | 'public';
  }) => Promise<void>;
  readonly perspectiveEditError: string;
  readonly perspectiveEditingStateId: string | null;
  readonly perspectiveEditSaving: boolean;
  readonly profileFieldsByKey: ReadonlyMap<string, ProfileFieldSchema>;
} {
  return {
    agent: null,
    agentSaveError: '',
    agentSaving: false,
    editingFieldKey: null,
    isAgentEditing: false,
    isLeadEditing: false,
    leadSaveError: '',
    leadSaving: false,
    onAgentEditCancel: vi.fn(),
    onAgentEditStart: vi.fn(),
    onAgentSave: vi.fn(async () => {}),
    onLeadEditCancel: vi.fn(),
    onLeadEditStart: vi.fn(),
    onLeadSave: vi.fn(async () => {}),
    onOpenRelation: vi.fn(),
    onPerspectiveCreateStart: vi.fn(),
    onPerspectiveDeleteRequest: vi.fn(),
    onPerspectiveEditCancel: vi.fn(),
    onPerspectiveEditSave: vi.fn(async () => {}),
    onPerspectiveEditStart: vi.fn(),
    onRelationCreateStart: vi.fn(),
    onSegmentEditCancel: vi.fn(),
    onSegmentEditStart: vi.fn(),
    onSegmentSave: vi.fn(async () => {}),
    perspectiveEditError: '',
    perspectiveEditingStateId: null,
    perspectiveEditSaving: false,
    profileFieldsByKey: new Map(),
  };
}

describe('StoryEntityWikiDocumentView', () => {
  it('renders the lead (summary/age/importance/gender)', () => {
    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          lead: {
            age: '22 года',
            gender: 'Мужчина',
            importance: 3,
            name: 'Тобиас',
            summary: 'Городской писарь.',
          },
        })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
      />,
    );

    expect(screen.getByText(/Городской писарь\./)).toBeInTheDocument();
    expect(screen.getByText('22 года')).toBeInTheDocument();
    expect(screen.getByText('Важность 3/5')).toBeInTheDocument();
    expect(screen.getByText(/Мужчина/)).toBeInTheDocument();
  });

  it('hides the importance line for a non-character kind (location)', () => {
    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          kindId: 'location',
          lead: { age: '', gender: '', importance: 0, name: 'Тихий Брод', summary: 'Двор.' },
        })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
      />,
    );

    expect(screen.queryByText(/Важность/)).not.toBeInTheDocument();
  });

  it('renders grouped sections with filled segments and hides empty ones by default', () => {
    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          sections: [
            {
              groupKey: 'appearance',
              label: 'Облик',
              segments: [
                {
                  fieldKey: 'appearance',
                  isEmpty: false,
                  label: 'Внешность',
                  text: 'Худой молодой человек.',
                  visibility: 'public',
                },
                {
                  fieldKey: 'clothing',
                  isEmpty: true,
                  label: 'Одежда',
                  text: '',
                  visibility: 'public',
                },
              ],
            },
          ],
          stats: { filled: 1, total: 2 },
        })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
      />,
    );

    expect(screen.getByText('Облик')).toBeInTheDocument();
    expect(screen.getByText('Худой молодой человек.')).toBeInTheDocument();
    expect(screen.queryByText('+ одежда…')).not.toBeInTheDocument();
    expect(screen.getByText('2 атрибутов, заполнено 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Показать пустые (1)' })).toBeInTheDocument();
  });

  it('toggles empty fields on via the "показать пустые" button', () => {
    const onShowEmptyFieldsChange = vi.fn();

    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          sections: [
            {
              groupKey: 'appearance',
              label: 'Облик',
              segments: [
                {
                  fieldKey: 'clothing',
                  isEmpty: true,
                  label: 'Одежда',
                  text: '',
                  visibility: 'public',
                },
              ],
            },
          ],
          stats: { filled: 0, total: 1 },
        })}
        onShowEmptyFieldsChange={onShowEmptyFieldsChange}
        showEmptyFields={false}
        {...noEditProps()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Показать пустые (1)' }));
    expect(onShowEmptyFieldsChange).toHaveBeenCalledWith(true);
  });

  it('shows the empty segment placeholder once showEmptyFields is true', () => {
    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          sections: [
            {
              groupKey: 'appearance',
              label: 'Облик',
              segments: [
                {
                  fieldKey: 'clothing',
                  isEmpty: true,
                  label: 'Одежда',
                  text: '',
                  visibility: 'public',
                },
              ],
            },
          ],
          stats: { filled: 0, total: 1 },
        })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields
        {...noEditProps()}
      />,
    );

    expect(screen.getByText('Одежда')).toBeInTheDocument();
    expect(screen.getByText(/\+ добавить…/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Скрыть пустые' })).toBeInTheDocument();
  });

  it('marks a private segment with a lock icon and data-visibility', () => {
    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          sections: [
            {
              groupKey: 'inner',
              label: 'Внутренний мир',
              segments: [
                {
                  fieldKey: 'goals',
                  isEmpty: false,
                  label: 'Цели',
                  text: 'набраться смелости',
                  visibility: 'private',
                },
              ],
            },
          ],
          stats: { filled: 1, total: 1 },
        })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
      />,
    );

    // Сегмент теперь <button> (Ф3c), не <span> — визуально идентичен прежнему тексту.
    const segment = screen.getByRole('button', { name: 'Изменить «Цели»' });
    expect(segment).toHaveAttribute('data-visibility', 'private');
    expect(screen.getByText('набраться смелости')).toBeInTheDocument();
  });

  it('renders relations with direction arrows', () => {
    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          relations: [
            {
              direction: 'outgoing',
              id: 'rel-1',
              otherEntityId: 'lira',
              otherLabel: 'Лира',
              relationType: 'дружит',
            },
            {
              direction: 'incoming',
              id: 'rel-2',
              otherEntityId: 'lira',
              otherLabel: 'Лира',
              relationType: 'робеет рядом',
            },
          ],
        })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
      />,
    );

    expect(screen.getByText('Связи · 2')).toBeInTheDocument();
    expect(screen.getByText('→ дружит')).toBeInTheDocument();
    expect(screen.getByText('← робеет рядом')).toBeInTheDocument();
  });

  /* -------------------------------------------------------------- */
  /* Управление связями с вики (Ф-relations-wiki 2a/2b)               */
  /* -------------------------------------------------------------- */

  it('clicking a relation row calls onOpenRelation with its id (Ф-relations-wiki 2a: relation rows are clickable buttons)', () => {
    const onOpenRelation = vi.fn();

    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          relations: [
            {
              direction: 'outgoing',
              id: 'rel-1',
              otherEntityId: 'lira',
              otherLabel: 'Лира',
              relationType: 'дружит',
            },
            {
              direction: 'incoming',
              id: 'rel-2',
              otherEntityId: 'fenwick',
              otherLabel: 'Фенвик',
              relationType: 'соперничает',
            },
          ],
        })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
        onOpenRelation={onOpenRelation}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Открыть связь с «Фенвик»' }));
    expect(onOpenRelation).toHaveBeenCalledWith('rel-2');
    expect(onOpenRelation).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Открыть связь с «Лира»' }));
    expect(onOpenRelation).toHaveBeenCalledWith('rel-1');
  });

  it('clicking "Добавить связь" calls onRelationCreateStart', () => {
    const onRelationCreateStart = vi.fn();

    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({ relations: [] })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
        onRelationCreateStart={onRelationCreateStart}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Добавить связь' }));
    expect(onRelationCreateStart).toHaveBeenCalledTimes(1);
  });

  it('shows the relations section with an empty-state message and the "+" button even with zero relations (character/location/faction can add the first relation)', () => {
    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({ kindId: 'character', relations: [] })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
      />,
    );

    expect(screen.getByText('Связи · 0')).toBeInTheDocument();
    expect(screen.getByText('Связей пока нет.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Добавить связь' })).toBeInTheDocument();
  });

  it('hides the relations section entirely for rule/quest (themed codex entities, not actors)', () => {
    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({ kindId: 'rule', relations: [] })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
      />,
    );

    expect(screen.queryByText(/Связи/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Добавить связь' })).not.toBeInTheDocument();
  });

  it('shows the "Агент выключен" placeholder for a character when no agent is configured (Ф0-снос классики: секция теперь видна всегда)', () => {
    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({ agent: null })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
      />,
    );

    expect(screen.getByText('Агент в сцене')).toBeInTheDocument();
    expect(screen.getByText('Агент выключен.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Настроить агента' })).toBeInTheDocument();
  });

  it('hides the agent section entirely for a non-character kind (location/faction)', () => {
    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({ kindId: 'location', agent: null })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
      />,
    );

    expect(screen.queryByText('Агент в сцене')).not.toBeInTheDocument();
  });

  it('renders the agent block only when present, with human-readable initiative/voice', () => {
    const { rerender } = render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({ agent: null })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
      />,
    );

    rerender(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          agent: {
            boundaries: ['не грубить'],
            displayName: 'Тобиас-агент',
            goals: ['набраться смелости'],
            initiative: 'low',
            voice: 'terse',
          },
        })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
      />,
    );

    expect(screen.getByText('Агент в сцене')).toBeInTheDocument();
    expect(screen.getByText(/сдержанная/)).toBeInTheDocument();
    expect(screen.getByText(/краткая/)).toBeInTheDocument();
    expect(screen.getByText('набраться смелости')).toBeInTheDocument();
    expect(screen.getByText('не грубить')).toBeInTheDocument();
  });

  it('renders the perspectives columns with kind/verdict badges', () => {
    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          perspectives: {
            asHolder: [],
            asTarget: [
              {
                entityId: 'lira',
                label: 'Лира',
                entries: [
                  {
                    aboutAttribute: 'role',
                    confidence: 0.8,
                    kind: 'belief',
                    otherEntityId: 'lira',
                    otherLabel: 'Лира',
                    stateId: 's-1',
                    summary: 'он капитан корабля',
                    verdict: 'correct',
                  },
                ],
              },
            ],
          },
        })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
      />,
    );

    expect(screen.getByText('Перспективы')).toBeInTheDocument();
    expect(screen.getByText('Как его видят')).toBeInTheDocument();
    expect(screen.getByText('он капитан корабля')).toBeInTheDocument();
    expect(screen.getByText('верно')).toBeInTheDocument();
  });

  it('renders only the "asTarget" perspective column for a non-character kind (location)', () => {
    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          kindId: 'location',
          perspectives: {
            asHolder: [],
            asTarget: [{ entityId: 'ally', label: 'Союзник', entries: [] }],
          },
        })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
      />,
    );

    expect(screen.getByText('Как его видят')).toBeInTheDocument();
    expect(screen.queryByText('Как он видит')).not.toBeInTheDocument();
  });

  /* -------------------------------------------------------------- */
  /* Карточка перспективы: клик/удаление/«+ Перспектива» (Ф-perspectives-crud) */
  /* -------------------------------------------------------------- */

  it('shows the "Добавить перспективу" button for a relational kind even with zero perspectives', () => {
    const onPerspectiveCreateStart = vi.fn();

    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({ perspectives: { asHolder: [], asTarget: [] } })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
        onPerspectiveCreateStart={onPerspectiveCreateStart}
      />,
    );

    expect(screen.getByText('Перспективы')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Добавить перспективу' }));
    expect(onPerspectiveCreateStart).toHaveBeenCalled();
  });

  it('hides the perspectives section entirely for a non-relational kind (rule/quest)', () => {
    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({ kindId: 'rule', perspectives: { asHolder: [], asTarget: [] } })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
      />,
    );

    expect(screen.queryByText('Перспективы')).not.toBeInTheDocument();
  });

  it('clicking a perspective card calls onPerspectiveEditStart with its stateId', () => {
    const onPerspectiveEditStart = vi.fn();

    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          perspectives: {
            asHolder: [],
            asTarget: [
              {
                entityId: 'lira',
                label: 'Лира',
                entries: [
                  {
                    aboutAttribute: 'role',
                    confidence: 0.8,
                    kind: 'belief',
                    otherEntityId: 'lira',
                    otherLabel: 'Лира',
                    stateId: 's-1',
                    summary: 'он капитан корабля',
                    verdict: 'correct',
                  },
                ],
              },
            ],
          },
        })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
        onPerspectiveEditStart={onPerspectiveEditStart}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Изменить перспективу…' }));
    expect(onPerspectiveEditStart).toHaveBeenCalledWith('s-1');
  });

  it('clicking the delete icon on a perspective card calls onPerspectiveDeleteRequest with its stateId', () => {
    const onPerspectiveDeleteRequest = vi.fn();

    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          perspectives: {
            asHolder: [],
            asTarget: [
              {
                entityId: 'lira',
                label: 'Лира',
                entries: [
                  {
                    aboutAttribute: null,
                    confidence: 0.8,
                    kind: 'sentiment',
                    otherEntityId: 'lira',
                    otherLabel: 'Лира',
                    stateId: 's-1',
                    summary: 'тепло относится',
                    verdict: 'unlinked',
                    band: 1,
                  },
                ],
              },
            ],
          },
        })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
        onPerspectiveDeleteRequest={onPerspectiveDeleteRequest}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Удалить перспективу' }));
    expect(onPerspectiveDeleteRequest).toHaveBeenCalledWith('s-1');
  });

  it('renders the inline editor in place of the card when perspectiveEditingStateId matches, with a sentiment band select', () => {
    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          perspectives: {
            asHolder: [],
            asTarget: [
              {
                entityId: 'lira',
                label: 'Лира',
                entries: [
                  {
                    aboutAttribute: null,
                    confidence: 0.9,
                    kind: 'sentiment',
                    otherEntityId: 'lira',
                    otherLabel: 'Лира',
                    stateId: 's-1',
                    summary: 'тепло относится',
                    verdict: 'unlinked',
                    band: 1,
                  },
                ],
              },
            ],
          },
        })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
        perspectiveEditingStateId="s-1"
      />,
    );

    expect(screen.getByRole('textbox', { name: 'Описание перспективы' })).toHaveValue(
      'тепло относится',
    );
    expect(screen.getByRole('combobox', { name: 'Тепло перспективы' })).toHaveValue('1');
    expect(
      screen.queryByRole('slider', { name: 'Уверенность перспективы' }),
    ).not.toBeInTheDocument();
  });

  it('renders a confidence slider (not a band select) for a belief in the inline editor', () => {
    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          perspectives: {
            asHolder: [],
            asTarget: [
              {
                entityId: 'lira',
                label: 'Лира',
                entries: [
                  {
                    aboutAttribute: 'role',
                    confidence: 0.8,
                    kind: 'belief',
                    otherEntityId: 'lira',
                    otherLabel: 'Лира',
                    stateId: 's-1',
                    summary: 'он капитан корабля',
                    verdict: 'correct',
                  },
                ],
              },
            ],
          },
        })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
        perspectiveEditingStateId="s-1"
      />,
    );

    expect(screen.getByRole('slider', { name: 'Уверенность перспективы' })).toHaveValue('0.8');
    expect(
      screen.queryByRole('combobox', { name: 'Тепло перспективы' }),
    ).not.toBeInTheDocument();
  });

  /* -------------------------------------------------------------- */
  /* Инлайн-редактирование сегмента (Ф3c)                            */
  /* -------------------------------------------------------------- */

  it('starts editing a filled segment on click, calling onSegmentEditStart with its fieldKey', () => {
    const onSegmentEditStart = vi.fn();

    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          sections: [textSection('goals', 'Цели', 'набраться смелости', 'public')],
          stats: { filled: 1, total: 1 },
        })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
        onSegmentEditStart={onSegmentEditStart}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Изменить «Цели»' }));
    expect(onSegmentEditStart).toHaveBeenCalledWith('goals');
  });

  it('shows an editable "+ добавить…" button for an empty segment too', () => {
    const onSegmentEditStart = vi.fn();

    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          sections: [textSection('extras', 'Заметки', '', 'public', true)],
          stats: { filled: 0, total: 1 },
        })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields
        {...noEditProps()}
        onSegmentEditStart={onSegmentEditStart}
      />,
    );

    const button = screen.getByRole('button', { name: 'Изменить «Заметки»' });
    expect(button).toHaveTextContent('+ добавить…');
    fireEvent.click(button);
    expect(onSegmentEditStart).toHaveBeenCalledWith('extras');
  });

  it('renders a textarea seeded with segment.text when editing, saves via onSegmentSave', async () => {
    const onSegmentSave = vi.fn(async () => {});

    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          sections: [textSection('goals', 'Цели', 'старая цель', 'public')],
          stats: { filled: 1, total: 1 },
        })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
        editingFieldKey="goals"
        onSegmentSave={onSegmentSave}
      />,
    );

    const textarea = screen.getByRole('textbox', { name: 'Цели' });
    expect(textarea).toHaveValue('старая цель');

    fireEvent.change(textarea, { target: { value: 'новая цель' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(onSegmentSave).toHaveBeenCalledWith({
      fieldKey: 'goals',
      value: 'новая цель',
      visibility: 'public',
    });
  });

  it('cancels editing via the "Отмена" button without saving', () => {
    const onSegmentEditCancel = vi.fn();
    const onSegmentSave = vi.fn(async () => {});

    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          sections: [textSection('goals', 'Цели', 'старая цель', 'public')],
          stats: { filled: 1, total: 1 },
        })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
        editingFieldKey="goals"
        onSegmentEditCancel={onSegmentEditCancel}
        onSegmentSave={onSegmentSave}
      />,
    );

    fireEvent.change(screen.getByRole('textbox', { name: 'Цели' }), {
      target: { value: 'черновик, который не сохранится' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));

    expect(onSegmentEditCancel).toHaveBeenCalled();
    expect(onSegmentSave).not.toHaveBeenCalled();
  });

  it('cancels editing on Escape without saving', () => {
    const onSegmentEditCancel = vi.fn();
    const onSegmentSave = vi.fn(async () => {});

    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          sections: [textSection('goals', 'Цели', 'старая цель', 'public')],
          stats: { filled: 1, total: 1 },
        })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
        editingFieldKey="goals"
        onSegmentEditCancel={onSegmentEditCancel}
        onSegmentSave={onSegmentSave}
      />,
    );

    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Цели' }), { key: 'Escape' });

    expect(onSegmentEditCancel).toHaveBeenCalled();
    expect(onSegmentSave).not.toHaveBeenCalled();
  });

  it('renders a <select> with options for a select-type field, including "Не задано"', () => {
    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          sections: [textSection('gender', 'Пол', 'Мужчина', 'public')],
          stats: { filled: 1, total: 1 },
        })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
        editingFieldKey="gender"
        profileFieldsByKey={
          new Map([
            [
              'gender',
              profileFieldSchema({
                key: 'gender',
                fieldType: 'select',
                isRequired: false,
                settings: { options: ['Мужчина', 'Женщина', 'Оно'] },
              }),
            ],
          ])
        }
      />,
    );

    const select = screen.getByRole('combobox', { name: 'Пол' });
    expect(select).toHaveValue('Мужчина');
    expect(screen.getByRole('option', { name: 'Не задано' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Женщина' })).toBeInTheDocument();
  });

  it('omits the "Не задано" option for a required select field', () => {
    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          sections: [textSection('gender', 'Пол', 'Мужчина', 'public')],
          stats: { filled: 1, total: 1 },
        })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
        editingFieldKey="gender"
        profileFieldsByKey={
          new Map([
            [
              'gender',
              profileFieldSchema({
                key: 'gender',
                fieldType: 'select',
                isRequired: true,
                settings: { options: ['Мужчина', 'Женщина', 'Оно'] },
              }),
            ],
          ])
        }
      />,
    );

    expect(screen.queryByRole('option', { name: 'Не задано' })).not.toBeInTheDocument();
  });

  it('toggles visibility in the editor, reflected in the onSegmentSave payload', () => {
    const onSegmentSave = vi.fn(async () => {});

    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          sections: [textSection('goals', 'Цели', 'секретная цель', 'private')],
          stats: { filled: 1, total: 1 },
        })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
        editingFieldKey="goals"
        onSegmentSave={onSegmentSave}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Поле «Цели» приватно: другие не видят его, пока не узнают по сюжету',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(onSegmentSave).toHaveBeenCalledWith({
      fieldKey: 'goals',
      value: 'секретная цель',
      visibility: 'public',
    });
  });

  it('shows the error message and keeps the editor open when onSegmentSave rejects', async () => {
    const onSegmentSave = vi.fn(async () => {
      throw new Error('Сеть недоступна');
    });

    render(
      <StoryEntityWikiDocumentView
        document={wikiDocument({
          sections: [textSection('goals', 'Цели', 'старая цель', 'public')],
          stats: { filled: 1, total: 1 },
        })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
        {...noEditProps()}
        editingFieldKey="goals"
        onSegmentSave={onSegmentSave}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(await screen.findByText('Сеть недоступна')).toBeInTheDocument();
    // Редактор остаётся открытым: textarea всё ещё в документе.
    expect(screen.getByRole('textbox', { name: 'Цели' })).toBeInTheDocument();
  });
});

describe('StoryCodexTocPanel', () => {
  it('renders TOC groups and emits onSelect for a non-active entity', () => {
    const onSelect = vi.fn();
    const toc = buildStoryCodexToc([
      { id: 'ch-1', kindId: 'character', label: 'Тобиас' },
      { id: 'ch-2', kindId: 'character', label: 'Лира' },
      { id: 'loc-1', kindId: 'location', label: 'Тихий Брод' },
    ]);

    render(
      <StoryCodexTocPanel
        activeEntityId="ch-1"
        onQueryChange={vi.fn()}
        onSelect={onSelect}
        query=""
        toc={toc}
      />,
    );

    expect(screen.getByText('Персонажи · 2')).toBeInTheDocument();
    expect(screen.getByText('Локации · 1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Лира' }));
    expect(onSelect).toHaveBeenCalledWith('ch-2', 'character');

    fireEvent.click(screen.getByRole('button', { name: 'Тихий Брод' }));
    expect(onSelect).toHaveBeenCalledWith('loc-1', 'location');
  });

  it('marks the active entity with aria-current', () => {
    const toc = buildStoryCodexToc([{ id: 'ch-1', kindId: 'character', label: 'Тобиас' }]);

    render(
      <StoryCodexTocPanel
        activeEntityId="ch-1"
        onQueryChange={vi.fn()}
        onSelect={vi.fn()}
        query=""
        toc={toc}
      />,
    );

    expect(screen.getByRole('button', { name: 'Тобиас' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('emits onQueryChange as the search input changes', () => {
    const onQueryChange = vi.fn();

    render(
      <StoryCodexTocPanel
        activeEntityId="ch-1"
        onQueryChange={onQueryChange}
        onSelect={vi.fn()}
        query=""
        toc={[]}
      />,
    );

    fireEvent.change(screen.getByLabelText('Поиск по кодексу'), {
      target: { value: 'тоб' },
    });
    expect(onQueryChange).toHaveBeenCalledWith('тоб');
  });

  it('shows an empty-state message when the TOC has no groups', () => {
    render(
      <StoryCodexTocPanel
        activeEntityId="ch-1"
        onQueryChange={vi.fn()}
        onSelect={vi.fn()}
        query="совсем не найдётся"
        toc={[]}
      />,
    );

    expect(screen.getByText('Ничего не найдено.')).toBeInTheDocument();
  });

  it('opens the story codex drawer overlay via the "Создать сущность" button (Ф0-снос классики: единственный оставшийся ручной вход создания)', () => {
    render(
      <StoryCodexTocPanel
        activeEntityId="ch-1"
        onQueryChange={vi.fn()}
        onSelect={vi.fn()}
        query=""
        toc={[]}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Создать сущность' }));
    expect(useUiStore.getState().activeOverlay).toBe('storyCodex');
  });
});

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

function wikiDocument(
  overrides: Partial<StoryEntityWikiDocument> = {},
): StoryEntityWikiDocument {
  return {
    agent: null,
    kindId: 'character',
    lead: {
      age: '',
      gender: '',
      importance: 0,
      name: 'Тобиас',
      summary: '',
    },
    perspectives: { asHolder: [], asTarget: [] },
    relations: [],
    sections: [],
    stats: { filled: 0, total: 0 },
    ...overrides,
  };
}

function textSection(
  fieldKey: string,
  label: string,
  text: string,
  visibility: 'private' | 'public',
  isEmpty = false,
): StoryEntityWikiDocument['sections'][number] {
  return {
    groupKey: 'notes',
    label,
    segments: [{ fieldKey, isEmpty, label, text, visibility }],
  };
}

function profileFieldSchema(overrides: Partial<ProfileFieldSchema> = {}): ProfileFieldSchema {
  return {
    id: `field-${overrides.key ?? 'x'}`,
    projectId: 'project-1',
    kindId: 'character',
    key: 'role',
    label: 'role',
    fieldType: 'short_text',
    valueFormat: 'free_text',
    storagePath: 'attributes.role',
    description: '',
    promptHint: '',
    settings: {},
    includeInContext: true,
    genderScope: 'all',
    isEnabled: true,
    isRequired: false,
    isSystem: false,
    sortOrder: 0,
    createdAt: '2026-07-02T10:00:00.000Z',
    updatedAt: '2026-07-02T10:00:00.000Z',
    ...overrides,
  } as ProfileFieldSchema;
}
