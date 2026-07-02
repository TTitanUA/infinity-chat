import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import { StoryStageSamplingDialog } from '@features/story/StoryStageSamplingDialog';
import {
  STORY_EXTRACTION_SAMPLING_CHAT_KEY,
  STORY_NARRATOR_SAMPLING_CHAT_KEY,
  STORY_PLANNER_SAMPLING_CHAT_KEY,
  storyNpcSamplingChatKey,
} from '@shared/story-stage-sampling';
import type { ElectronBridge } from '@shared/lib/electron-api';

const TIMESTAMP = '2026-06-23T00:00:00.000Z';

// Диалог рендерит NumberSliderControl (@radix-ui/react-slider), которому нужен ResizeObserver — в
// jsdom его нет. Минимальная заглушка (без реальных измерений — Slider их не требует для рендера/
// onChange в тестах), локально для этого файла, чтобы не трогать общий tests/setup/vitest.setup.ts.
class StubResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

function stageSettingsRow(chatKey: string, overrides: Record<string, unknown> = {}) {
  return {
    id: `row-${chatKey}`,
    projectId: 'project-1',
    chatKey,
    providerId: null,
    chatModelId: null,
    temperature: 0.7,
    topP: 1,
    settings: {},
    createdAt: TIMESTAMP,
    updatedAt: TIMESTAMP,
    ...overrides,
  };
}

function providerFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: 'provider-role',
    name: 'Role Provider',
    kind: 'openai-compatible',
    baseUrl: null,
    enabled: true,
    settings: {},
    createdAt: TIMESTAMP,
    updatedAt: TIMESTAMP,
    ...overrides,
  };
}

function modelFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: 'model-role',
    providerId: 'provider-role',
    providerModelId: 'role-chat-id',
    displayName: 'Role Chat',
    name: 'role-chat',
    modelType: 'chat',
    contextWindow: 8192,
    supportsStreaming: true,
    supportsVision: false,
    supportsEmbeddings: false,
    tokenizerProfile: { kind: 'estimated' },
    createdAt: TIMESTAMP,
    updatedAt: TIMESTAMP,
    ...overrides,
  };
}

function setupBridge(input: { readonly rows?: readonly ReturnType<typeof stageSettingsRow>[] } = {}) {
  const rows = input.rows ?? [];
  const updateSettings = vi.fn(
    async (payload: Record<string, unknown>) => stageSettingsRow(payload.chatKey as string, payload),
  );
  const deleteSettings = vi.fn(async () => ({ deleted: true }));
  const listSettings = vi.fn(async () => rows);
  const listProviders = vi.fn(async () => [providerFixture()]);
  const getProviderSelections = vi.fn(async () => ({
    providerId: 'provider-role',
    selectedModels: [modelFixture()],
    defaultChatModelId: null,
    defaultEmbeddingModelId: null,
    defaultRerankerModelId: null,
  }));

  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      projectAiChats: {
        listSettings,
        updateSettings,
        deleteSettings,
      },
      providers: {
        list: listProviders,
      },
      models: {
        getProviderSelections,
      },
    } as unknown as ElectronBridge,
  });

  return { deleteSettings, getProviderSelections, listProviders, listSettings, updateSettings };
}

function renderDialog() {
  return render(
    <StoryStageSamplingDialog
      npcs={[{ entityId: 'anna', label: 'Анна' }]}
      onClose={() => undefined}
      projectId="project-1"
    />,
  );
}

// Панель стадий и заголовок детальной секции показывают ОДИН И ТОТ ЖЕ текст (имя стадии) —
// getByText неоднозначен. Кнопка навигации — role 'button', заголовок детали — role 'heading'.
function stageNavButton(name: string): HTMLElement {
  return screen.getByRole('button', { name: new RegExp(`^${name}`, 'u') });
}

function detailHeading(name: string): HTMLElement {
  return screen.getByRole('heading', { name });
}

describe('StoryStageSamplingDialog', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'ResizeObserver', {
      configurable: true,
      value: StubResizeObserver,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lists the narrator, planner, extraction, and NPC stages', async () => {
    setupBridge();
    renderDialog();

    await waitFor(() => expect(detailHeading('Рассказчик')).toBeInTheDocument());
    expect(stageNavButton('Планировщик')).toBeInTheDocument();
    expect(stageNavButton('Экстракция')).toBeInTheDocument();
    expect(stageNavButton('Анна')).toBeInTheDocument();
  });

  it('shows the model selects with "inherits project model" as the default option', async () => {
    setupBridge();
    renderDialog();

    await waitFor(() => expect(detailHeading('Рассказчик')).toBeInTheDocument());

    expect(screen.getByLabelText('Провайдер')).toHaveValue('');
    expect(screen.getByText('Наследует модель проекта')).toBeInTheDocument();
    expect(screen.getByLabelText('Модель')).toBeDisabled();
  });

  it('switching to the planner stage shows its own row when one exists', async () => {
    const providerRow = stageSettingsRow(STORY_PLANNER_SAMPLING_CHAT_KEY, {
      providerId: 'provider-role',
      chatModelId: 'model-role',
      temperature: 0.3,
    });
    setupBridge({ rows: [providerRow] });
    renderDialog();

    await waitFor(() => expect(detailHeading('Рассказчик')).toBeInTheDocument());
    fireEvent.click(stageNavButton('Планировщик'));

    await waitFor(() => {
      expect(detailHeading('Планировщик')).toBeInTheDocument();
      expect(screen.getByLabelText('Провайдер')).toHaveValue('provider-role');
    });
  });

  it('selecting a provider loads its models and persists providerId+chatModelId', async () => {
    const bridge = setupBridge();
    renderDialog();

    await waitFor(() => expect(detailHeading('Рассказчик')).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('Провайдер'), { target: { value: 'provider-role' } });

    await waitFor(() => {
      expect(bridge.getProviderSelections).toHaveBeenCalledWith({ providerId: 'provider-role' });
    });

    await waitFor(() => {
      expect(bridge.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'project-1',
          chatKey: STORY_NARRATOR_SAMPLING_CHAT_KEY,
          providerId: 'provider-role',
          chatModelId: 'model-role',
        }),
      );
    });
  });

  it('picking "not selected" back on the model select clears chatModelId but keeps providerId', async () => {
    const bridge = setupBridge({
      rows: [
        stageSettingsRow(STORY_EXTRACTION_SAMPLING_CHAT_KEY, {
          providerId: 'provider-role',
          chatModelId: 'model-role',
        }),
      ],
    });
    renderDialog();

    await waitFor(() => expect(detailHeading('Рассказчик')).toBeInTheDocument());
    fireEvent.click(stageNavButton('Экстракция'));
    await waitFor(() => expect(screen.getByLabelText('Провайдер')).toHaveValue('provider-role'));

    fireEvent.change(screen.getByLabelText('Модель'), { target: { value: '' } });

    await waitFor(() => {
      expect(bridge.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          chatKey: STORY_EXTRACTION_SAMPLING_CHAT_KEY,
          chatModelId: null,
        }),
      );
    });
  });

  it('the retrieval Top-K control only shows for NPC stages, not narrator/planner/extraction', async () => {
    setupBridge();
    renderDialog();

    await waitFor(() => expect(detailHeading('Рассказчик')).toBeInTheDocument());
    expect(screen.queryAllByLabelText('Глубина контекста (Top-K)')).toHaveLength(0);

    fireEvent.click(stageNavButton('Планировщик'));
    await waitFor(() => expect(detailHeading('Планировщик')).toBeInTheDocument());
    expect(screen.queryAllByLabelText('Глубина контекста (Top-K)')).toHaveLength(0);

    fireEvent.click(stageNavButton('Анна'));
    await waitFor(() => expect(detailHeading('Анна')).toBeInTheDocument());
    // NumberSliderControl рендерит и <input aria-label>, и Slider.Root aria-label с тем же именем —
    // оба элемента ожидаемо совпадают по label, поэтому здесь длина списка, а не единичный getBy.
    expect(screen.getAllByLabelText('Глубина контекста (Top-K)').length).toBeGreaterThan(0);
  });

  it('resetting a stage with a model deletes the whole row (model + sampling)', async () => {
    const bridge = setupBridge({
      rows: [
        stageSettingsRow(storyNpcSamplingChatKey('anna'), {
          providerId: 'provider-role',
          chatModelId: 'model-role',
        }),
      ],
    });
    renderDialog();

    await waitFor(() => expect(detailHeading('Рассказчик')).toBeInTheDocument());
    fireEvent.click(stageNavButton('Анна'));
    await waitFor(() => expect(detailHeading('Анна')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByText('Сбросить')).toBeInTheDocument());

    fireEvent.click(screen.getByText('Сбросить'));

    await waitFor(() => {
      expect(bridge.deleteSettings).toHaveBeenCalledWith({
        projectId: 'project-1',
        chatKey: storyNpcSamplingChatKey('anna'),
      });
    });
  });
});
