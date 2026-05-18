import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
}: {
  readonly complete?: ElectronBridge['setup']['complete'];
  readonly getStatus?: ElectronBridge['setup']['getStatus'];
} = {}): void {
  Object.defineProperty(window, 'infinity', {
    configurable: true,
    value: {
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
  expect(screen.getByRole('tab', { name: 'Настроить позже', selected: true })).toBeInTheDocument();
}

async function walkToConfirmStep(): Promise<void> {
  await walkToProviderStep();
  fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
  expect(screen.getByRole('button', { name: 'Завершить' })).toBeInTheDocument();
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

  it('can choose mock provider', async () => {
    render(<SetupScreen />);

    await walkToProviderStep();

    fireEvent.click(screen.getByRole('tab', { name: 'Mock-провайдер' }));
    fireEvent.click(screen.getByRole('button', { name: 'Продолжить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Завершить' }));

    await waitFor(() => {
      expect(window.infinity.setup.complete).toHaveBeenCalledWith({
        dataDirectoryConfirmed: true,
        locale: 'ru',
        providerMode: 'mock',
      });
    });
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
