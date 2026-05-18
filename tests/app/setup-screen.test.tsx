import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@shared/i18n';
import type { IpcResponse } from '@shared/ipc';
import type { ElectronBridge } from '@shared/lib/electron-api';
import { SetupScreen } from '@features/setup/SetupScreen';

function setupStatus(configured = false): IpcResponse<'setup:getStatus'> {
  return {
    configured,
    dataDirectory: 'F:\\mock-user-data\\data',
    databasePath: 'F:\\mock-user-data\\data\\infinity.sqlite',
    embeddings: {
      configured: false,
      count: 0,
    },
    locale: 'ru',
    models: {
      chatConfigured: false,
      chatCount: 0,
    },
    providers: {
      configured: false,
      count: 0,
      enabledCount: 0,
    },
    vision: {
      available: false,
      count: 0,
    },
  };
}

function mockInfinity({
  complete = vi.fn().mockResolvedValue(setupStatus(true)),
  getStatus = vi.fn().mockResolvedValue(setupStatus(false)),
  probeOpenAiCompatible = vi.fn().mockResolvedValue({ chatModelCount: 1, modelCount: 1 }),
}: {
  readonly complete?: ElectronBridge['setup']['complete'];
  readonly getStatus?: ElectronBridge['setup']['getStatus'];
  readonly probeOpenAiCompatible?: ElectronBridge['providers']['probeOpenAiCompatible'];
} = {}): void {
  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
      providers: {
        list: vi.fn(),
        listModels: vi.fn(),
        probeOpenAiCompatible,
        saveOpenAiCompatible: vi.fn(),
        syncModels: vi.fn(),
      },
      setup: {
        complete,
        getStatus,
      },
    } satisfies Partial<ElectronBridge>,
  });
}

async function walkToProviderStep(): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: 'Начать настройку' }));
  expect(screen.getByText('Русский')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
  expect(screen.getByText('F:\\mock-user-data\\data')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить директорию' }));
  expect(screen.getByLabelText('Название')).toHaveValue('Local OpenAI-compatible');
  expect(screen.getByRole('tab', { name: 'Локальный' })).toBeInTheDocument();
  expect(screen.queryByLabelText('Timeout')).not.toBeInTheDocument();
  expect(screen.queryByRole('tab', { name: 'Mock-провайдер' })).not.toBeInTheDocument();
}

async function walkToConfirmStep(): Promise<void> {
  await walkToProviderStep();
  fireEvent.click(screen.getByRole('tab', { name: 'Настроить позже' }));
  fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
  expect(screen.getByRole('button', { name: 'Завершить' })).toBeInTheDocument();
}

function fillLocalOpenAiCompatibleProvider(): void {
  fireEvent.change(screen.getByLabelText('Название'), {
    target: { value: 'LM Studio' },
  });
  fireEvent.change(screen.getByLabelText('Base URL'), {
    target: { value: '  http://127.0.0.1:1234/v1///  ' },
  });
}

function deferred<T>(): {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
} {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });

  return { promise, resolve };
}

describe('SetupScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInfinity();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('walks through first launch setup and completes without provider', async () => {
    const onCompleted = vi.fn();
    render(<SetupScreen onCompleted={onCompleted} />);

    expect(await screen.findByRole('heading', { name: 'Первичная настройка' })).toBeInTheDocument();
    await walkToProviderStep();

    fireEvent.click(screen.getByRole('tab', { name: 'Настроить позже' }));
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Завершить' }));

    await waitFor(() => {
      expect(window.infinity.setup.complete).toHaveBeenCalledWith({
        dataDirectoryConfirmed: true,
        locale: 'ru',
        providerMode: 'skip',
      });
    });
    expect(onCompleted).toHaveBeenCalledTimes(1);
  });

  it('configures a local OpenAI-compatible provider during first launch', async () => {
    render(<SetupScreen />);

    await walkToProviderStep();

    fillLocalOpenAiCompatibleProvider();
    expect(screen.getByLabelText('Base URL')).toHaveValue('http://127.0.0.1:1234/v1');
    expect(
      screen.getByText(/http:\/\/127\.0\.0\.1:1234\/v1\/chat\/completions/),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Для локальных провайдеров API key обычно не нужен.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Этот провайдер внешний:/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    expect(await screen.findByRole('button', { name: 'Завершить' })).toBeInTheDocument();
    expect(window.infinity.providers.probeOpenAiCompatible).toHaveBeenCalledWith({
      apiKey: '',
      baseUrl: 'http://127.0.0.1:1234/v1',
      externalDataNoticeAccepted: false,
      name: 'LM Studio',
      providerLocation: 'local',
      timeoutMs: 30000,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Завершить' }));

    await waitFor(() => {
      expect(window.infinity.setup.complete).toHaveBeenCalledWith({
        dataDirectoryConfirmed: true,
        locale: 'ru',
        providerMode: 'openai-compatible',
        openAiCompatibleProvider: {
          apiKey: '',
          baseUrl: 'http://127.0.0.1:1234/v1',
          externalDataNoticeAccepted: false,
          name: 'LM Studio',
          providerLocation: 'local',
          timeoutMs: 30000,
        },
      });
    });
  });

  it('requires external provider acknowledgement before continuing', async () => {
    render(<SetupScreen />);

    await walkToProviderStep();

    fireEvent.click(screen.getByRole('tab', { name: 'Внешний' }));
    const externalNotice = screen
      .getByText(/^Этот провайдер внешний:/)
      .closest('[data-provider-notice-layout]');
    expect(externalNotice).toHaveAttribute('data-provider-notice-layout', 'full-width');
    expect(externalNotice?.closest('[data-provider-grid="fields"]')).toBeNull();

    fireEvent.change(screen.getByLabelText('API key'), {
      target: { value: 'external-key' },
    });

    expect(screen.getByRole('button', { name: 'Продолжить' })).toBeDisabled();

    fireEvent.click(
      screen.getByRole('checkbox', {
        name: 'Я понимаю, что данные могут отправляться внешнему провайдеру',
      }),
    );
    expect(screen.getByRole('button', { name: 'Продолжить' })).not.toBeDisabled();
  });

  it('keeps provider step open and shows auto-hiding toast when connection check fails', async () => {
    const probeOpenAiCompatible = vi.fn().mockRejectedValue({
      userFacing: {
        message: 'Не удалось подключиться к серверу модели.',
      },
    });
    mockInfinity({ probeOpenAiCompatible });
    render(<SetupScreen />);

    await walkToProviderStep();
    fillLocalOpenAiCompatibleProvider();
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));

    await act(async () => {
      await Promise.resolve();
    });

    const toast = screen.getByRole('alert');
    expect(toast).toHaveAttribute('data-toast-layout', 'wide');
    expect(toast).toHaveAttribute('data-toast-placement', 'top-center');
    expect(toast).toHaveTextContent('Не удалось подключиться к серверу модели.');
    expect(screen.getByRole('heading', { name: 'Базовый провайдер' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Завершить' })).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('requires API key for external providers only', async () => {
    render(<SetupScreen />);

    await walkToProviderStep();

    expect(screen.getByRole('button', { name: 'Продолжить' })).not.toBeDisabled();

    fireEvent.click(screen.getByRole('tab', { name: 'Внешний' }));
    fireEvent.click(
      screen.getByRole('checkbox', {
        name: 'Я понимаю, что данные могут отправляться внешнему провайдеру',
      }),
    );

    expect(screen.getByRole('button', { name: 'Продолжить' })).toBeDisabled();
  });

  it('shows load error when setup status cannot be loaded', async () => {
    mockInfinity({
      getStatus: vi.fn().mockRejectedValue(new Error('load failed')),
    });

    render(<SetupScreen />);

    expect(
      await screen.findByText('Не удалось загрузить состояние настройки.'),
    ).toBeInTheDocument();
  });

  it('shows user-facing complete error and does not complete locally', async () => {
    const onCompleted = vi.fn();
    mockInfinity({
      complete: vi.fn().mockRejectedValue({
        userFacing: {
          message: 'Провайдер временно недоступен.',
        },
      }),
    });
    render(<SetupScreen onCompleted={onCompleted} />);

    await walkToProviderStep();
    fireEvent.click(screen.getByRole('tab', { name: 'Настроить позже' }));
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Завершить' }));

    expect(await screen.findByText('Провайдер временно недоступен.')).toBeInTheDocument();
    expect(onCompleted).not.toHaveBeenCalled();
  });

  it('ignores duplicate finish clicks while setup completion is pending', async () => {
    const onCompleted = vi.fn();
    const completeDeferred = deferred<IpcResponse<'setup:complete'>>();
    const complete = vi.fn().mockReturnValue(completeDeferred.promise);
    mockInfinity({ complete });
    render(<SetupScreen onCompleted={onCompleted} />);

    await walkToConfirmStep();
    const finishButton = screen.getByRole('button', { name: 'Завершить' });

    finishButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    finishButton.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(complete).toHaveBeenCalledTimes(1);

    await act(async () => {
      completeDeferred.resolve(setupStatus(true));
      await completeDeferred.promise;
    });

    expect(onCompleted).toHaveBeenCalledTimes(1);
  });
});
