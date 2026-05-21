import {
  OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL,
  type IpcRequest,
  type IpcResponse,
  type JsonValue,
} from '@shared/ipc';

export { OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL };

export type Provider = IpcResponse<'providers:list'>[number];
export type ProviderModel = IpcResponse<'providers:listModels'>[number];
export type ProviderLocation = 'local' | 'external';

export type ProviderFormState = {
  readonly providerId: string | null;
  readonly name: string;
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly providerLocation: ProviderLocation;
  readonly enabled: boolean;
  readonly timeoutMs: string;
  readonly externalDataNoticeAccepted: boolean;
};

export type ProviderFormErrors = Partial<Record<keyof ProviderFormState, string>>;

type RedactedOpenAiSettings = {
  readonly hasApiKey: boolean;
  readonly providerLocation: ProviderLocation;
  readonly timeoutMs: number;
  readonly externalDataNoticeAccepted: boolean;
};

function isJsonObject(value: JsonValue): value is Record<string, JsonValue> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function getOpenAiCompatibleRedactedSettings(provider: Provider): RedactedOpenAiSettings {
  const settings = isJsonObject(provider.settings) ? provider.settings : {};
  const providerLocation = settings.providerLocation === 'external' ? 'external' : 'local';
  const timeoutMs = typeof settings.timeoutMs === 'number' ? settings.timeoutMs : 30000;
  const hasApiKey =
    settings.hasApiKey === true ||
    (typeof settings.apiKey === 'string' && settings.apiKey.length > 0);
  const externalDataNoticeAccepted =
    settings.externalDataNoticeAccepted === true ||
    (typeof settings.externalDataNoticeAcceptedAt === 'string' &&
      settings.externalDataNoticeAcceptedAt.length > 0);

  return {
    externalDataNoticeAccepted,
    hasApiKey,
    providerLocation,
    timeoutMs,
  };
}

export function createProviderFormDefaults(): ProviderFormState {
  return {
    apiKey: '',
    baseUrl: 'http://127.0.0.1:1234/v1',
    enabled: true,
    externalDataNoticeAccepted: false,
    name: '',
    providerId: null,
    providerLocation: 'local',
    timeoutMs: '30000',
  };
}

export function createProviderFormFromProvider(provider: Provider): ProviderFormState {
  const settings = getOpenAiCompatibleRedactedSettings(provider);

  return {
    apiKey: settings.hasApiKey ? OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL : '',
    baseUrl: provider.baseUrl ?? '',
    enabled: provider.enabled,
    externalDataNoticeAccepted: settings.externalDataNoticeAccepted,
    name: provider.name,
    providerId: provider.id,
    providerLocation: settings.providerLocation,
    timeoutMs: String(settings.timeoutMs),
  };
}

export function validateProviderForm(form: ProviderFormState): ProviderFormErrors {
  const errors: ProviderFormErrors = {};

  if (form.name.trim().length === 0) {
    errors.name = 'Название обязательно.';
  }

  if (form.baseUrl.trim().length === 0) {
    errors.baseUrl = 'Base URL обязателен.';
  }

  if (form.providerLocation === 'external') {
    if (form.apiKey.trim().length === 0) {
      errors.apiKey = 'Для внешнего провайдера нужен API key.';
    }

    if (!form.externalDataNoticeAccepted) {
      errors.externalDataNoticeAccepted =
        'Подтвердите отправку данных внешнему провайдеру.';
    }
  }

  const timeoutMs = Number(form.timeoutMs);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120000) {
    errors.timeoutMs = 'Timeout должен быть от 1000 до 120000 мс.';
  }

  return errors;
}

export function providerFormHasErrors(errors: ProviderFormErrors): boolean {
  return Object.keys(errors).length > 0;
}

export function providerLocationLabel(location: ProviderLocation): string {
  return location === 'external' ? 'external' : 'local';
}

export function providerFormToSaveInput(
  form: ProviderFormState,
): IpcRequest<'providers:saveOpenAiCompatible'> {
  return {
    apiKey: form.apiKey === OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL ? '' : form.apiKey.trim(),
    baseUrl: form.baseUrl.trim(),
    capabilityOverrides: {},
    enabled: form.enabled,
    externalDataNoticeAccepted: form.externalDataNoticeAccepted,
    name: form.name.trim(),
    providerLocation: form.providerLocation,
    timeoutMs: Number(form.timeoutMs),
  };
}

export function providerFormToProbeInput(
  form: ProviderFormState,
): IpcRequest<'providers:probeOpenAiCompatible'> {
  return {
    ...providerFormToSaveInput(form),
    apiKey:
      form.apiKey === OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL
        ? OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL
        : form.apiKey.trim(),
    ...(form.providerId ? { providerId: form.providerId } : {}),
  };
}

export function providerFormToUpdateInput(
  form: ProviderFormState,
): IpcRequest<'providers:updateOpenAiCompatible'> {
  if (!form.providerId) {
    throw new Error('Provider id is required for update.');
  }

  return {
    ...providerFormToSaveInput(form),
    apiKey:
      form.apiKey === OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL
        ? OPENAI_COMPATIBLE_KEEP_API_KEY_SENTINEL
        : form.apiKey.trim(),
    providerId: form.providerId,
  };
}

export function modelCountLabel(count: number): string {
  return `Моделей: ${count}`;
}

export function probeResultLabel(result: IpcResponse<'providers:probeOpenAiCompatible'>): string {
  return `Моделей: ${result.modelCount}, chat: ${result.chatModelCount}`;
}
