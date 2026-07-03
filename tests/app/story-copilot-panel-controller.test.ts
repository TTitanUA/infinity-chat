import { beforeEach, describe, expect, it } from 'vitest';
import { useCopilotPanelController } from '@features/story/copilot/copilot-panel-controller';

describe('copilot panel controller', () => {
  beforeEach(() => {
    useCopilotPanelController.setState({ isOpen: false, prefill: null });
  });

  it('open() без аргументов открывает панель без префилла', () => {
    useCopilotPanelController.getState().open();

    const state = useCopilotPanelController.getState();
    expect(state.isOpen).toBe(true);
    expect(state.prefill).toBeNull();
  });

  it('open(prefill) открывает панель и сохраняет scope/threadTitle/prompt точки входа', () => {
    useCopilotPanelController.getState().open({
      scope: { type: 'entity', id: 'char-1' },
      threadTitle: 'Обсудить: Тобиас',
      prompt: 'Обсудим персонажа «Тобиас».',
    });

    const state = useCopilotPanelController.getState();
    expect(state.isOpen).toBe(true);
    expect(state.prefill).toEqual({
      scope: { type: 'entity', id: 'char-1' },
      threadTitle: 'Обсудить: Тобиас',
      prompt: 'Обсудим персонажа «Тобиас».',
    });
  });

  it('consumePrefill() сбрасывает prefill, не закрывая панель', () => {
    useCopilotPanelController.getState().open({ prompt: 'Помоги с пунктом чек-листа: X.' });
    useCopilotPanelController.getState().consumePrefill();

    const state = useCopilotPanelController.getState();
    expect(state.isOpen).toBe(true);
    expect(state.prefill).toBeNull();
  });

  it('close() закрывает панель', () => {
    useCopilotPanelController.getState().open();
    useCopilotPanelController.getState().close();

    expect(useCopilotPanelController.getState().isOpen).toBe(false);
  });
});
