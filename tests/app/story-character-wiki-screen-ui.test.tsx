import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import {
  StoryCharacterWikiDocumentView,
  StoryCodexTocPanel,
} from '@features/story/StoryCharacterWikiScreen';
import type { StoryCharacterWikiDocument } from '@features/story/story-character-wiki-model';
import { buildStoryCodexToc } from '@features/story/story-character-wiki-model';

describe('StoryCharacterWikiDocumentView', () => {
  it('renders the lead (summary/age/importance/gender)', () => {
    render(
      <StoryCharacterWikiDocumentView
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
      />,
    );

    expect(screen.getByText(/Городской писарь\./)).toBeInTheDocument();
    expect(screen.getByText('22 года')).toBeInTheDocument();
    expect(screen.getByText('Важность 3/5')).toBeInTheDocument();
    expect(screen.getByText(/Мужчина/)).toBeInTheDocument();
  });

  it('renders grouped sections with filled segments and hides empty ones by default', () => {
    render(
      <StoryCharacterWikiDocumentView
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
      <StoryCharacterWikiDocumentView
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
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Показать пустые (1)' }));
    expect(onShowEmptyFieldsChange).toHaveBeenCalledWith(true);
  });

  it('shows the empty segment placeholder once showEmptyFields is true', () => {
    render(
      <StoryCharacterWikiDocumentView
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
      />,
    );

    expect(screen.getByText('Одежда')).toBeInTheDocument();
    expect(screen.getByText(/\+ добавить…/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Скрыть пустые' })).toBeInTheDocument();
  });

  it('marks a private segment with a lock icon and data-visibility', () => {
    render(
      <StoryCharacterWikiDocumentView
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
      />,
    );

    const segment = screen.getByText('набраться смелости').closest('span');
    expect(segment).toHaveAttribute('data-visibility', 'private');
  });

  it('renders relations with direction arrows', () => {
    render(
      <StoryCharacterWikiDocumentView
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
      />,
    );

    expect(screen.getByText('Связи · 2')).toBeInTheDocument();
    expect(screen.getByText('→ дружит')).toBeInTheDocument();
    expect(screen.getByText('← робеет рядом')).toBeInTheDocument();
  });

  it('renders the agent block only when present, with human-readable initiative/voice', () => {
    const { rerender } = render(
      <StoryCharacterWikiDocumentView
        document={wikiDocument({ agent: null })}
        onShowEmptyFieldsChange={vi.fn()}
        showEmptyFields={false}
      />,
    );
    expect(screen.queryByText('Агент в сцене')).not.toBeInTheDocument();

    rerender(
      <StoryCharacterWikiDocumentView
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
      <StoryCharacterWikiDocumentView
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
      />,
    );

    expect(screen.getByText('Перспективы')).toBeInTheDocument();
    expect(screen.getByText('Как его видят')).toBeInTheDocument();
    expect(screen.getByText('он капитан корабля')).toBeInTheDocument();
    expect(screen.getByText('верно')).toBeInTheDocument();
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
});

function wikiDocument(
  overrides: Partial<StoryCharacterWikiDocument> = {},
): StoryCharacterWikiDocument {
  return {
    agent: null,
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
