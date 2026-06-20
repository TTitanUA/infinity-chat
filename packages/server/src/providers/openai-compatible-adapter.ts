import { ProviderError } from './provider-errors';
import {
  inferOpenAiCompatibleModelDescriptor,
  parseOpenAiCompatibleSettings,
} from './openai-compatible-settings';
import { rewriteLoopbackHost } from './provider-loopback';
import type {
  ProviderAdapter,
  ProviderChatCompletionResult,
  ProviderChatStreamEvent,
  ProviderModelDescriptor,
} from './types';

type FetchLike = typeof fetch;

type OpenAiCompatibleAdapterOptions = {
  readonly fetch?: FetchLike;
  /** Rewrites loopback provider hosts to this host (Docker host gateway). */
  readonly loopbackHost?: string;
};

type ChatCompletionChunk = {
  readonly choices?: readonly {
    readonly delta?: { readonly content?: string };
    readonly finish_reason?: string | null;
  }[];
};

type ChatCompletionResponse = {
  readonly choices?: readonly {
    readonly message?: { readonly content?: string | null };
    readonly finish_reason?: string | null;
  }[];
};

function joinBaseUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

function sanitizeProviderMessage(message: string): string {
  return message.replace(/sk-[A-Za-z0-9_-]+/g, '[redacted]').replace(/secret-key/g, '[redacted]');
}

function sanitizeProviderDetails(value: unknown): unknown {
  if (typeof value === 'string') {
    return sanitizeProviderMessage(value);
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeProviderDetails(item));
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, sanitizeProviderDetails(item)]),
    );
  }

  return value;
}

function createProviderHeaders(
  apiKey: string,
  extraHeaders: Record<string, string> = {},
): Record<string, string> {
  return {
    ...(apiKey.length > 0 ? { Authorization: `Bearer ${apiKey}` } : {}),
    ...extraHeaders,
  };
}

function createSamplingBody(settings: {
  readonly frequencyPenalty?: number | undefined;
  readonly maxTokens?: number | undefined;
  readonly presencePenalty?: number | undefined;
  readonly reasoningEffort?: string | undefined;
  readonly repeatPenalty?: number | undefined;
  readonly temperature?: number | undefined;
  readonly topK?: number | undefined;
  readonly topP?: number | undefined;
}): Record<string, number | string> {
  return {
    ...(settings.frequencyPenalty === undefined
      ? {}
      : { frequency_penalty: settings.frequencyPenalty }),
    ...(settings.maxTokens === undefined ? {} : { max_tokens: settings.maxTokens }),
    ...(settings.presencePenalty === undefined
      ? {}
      : { presence_penalty: settings.presencePenalty }),
    ...(settings.reasoningEffort === undefined
      ? {}
      : { reasoning_effort: settings.reasoningEffort }),
    ...(settings.repeatPenalty === undefined ? {} : { repeat_penalty: settings.repeatPenalty }),
    ...(settings.temperature === undefined ? {} : { temperature: settings.temperature }),
    ...(settings.topK === undefined ? {} : { top_k: settings.topK }),
    ...(settings.topP === undefined ? {} : { top_p: settings.topP }),
  };
}

async function providerFetch(
  fetchImpl: FetchLike,
  url: string,
  init: RequestInit,
): Promise<Response> {
  try {
    return await fetchImpl(url, init);
  } catch (error) {
    const message =
      error instanceof Error ? sanitizeProviderMessage(error.message) : 'Provider request failed.';

    throw new ProviderError({
      code: 'provider_network',
      message,
      retryable: true,
    });
  }
}

async function throwForProviderResponse(response: Response): Promise<void> {
  if (response.ok) {
    return;
  }

  let message = `Provider returned HTTP ${response.status}.`;
  let details: unknown = { status: response.status };
  let bodyText = '';

  try {
    bodyText = await response.text();
    const payload = JSON.parse(bodyText) as { error?: { message?: string } };
    message = payload.error?.message ? sanitizeProviderMessage(payload.error.message) : message;
    details = { status: response.status, body: sanitizeProviderDetails(payload) };
  } catch {
    message = `Provider returned HTTP ${response.status}.`;
    if (bodyText.length > 0) {
      details = {
        status: response.status,
        bodyText: sanitizeProviderMessage(bodyText),
      };
    }
  }

  if (response.status === 401 || response.status === 403) {
    throw new ProviderError({ code: 'provider_auth', message, status: response.status, details });
  }

  if (response.status === 429) {
    throw new ProviderError({
      code: 'provider_rate_limit',
      message,
      retryable: true,
      status: response.status,
      details,
    });
  }

  throw new ProviderError({
    code: 'provider_bad_request',
    message,
    status: response.status,
    details,
  });
}

async function* parseChatCompletionSse(response: Response): AsyncIterable<ProviderChatStreamEvent> {
  if (!response.body) {
    throw new ProviderError({
      code: 'provider_stream_parse',
      message: 'Provider stream body is empty.',
    });
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });

    const frames = buffer.split('\n\n');
    buffer = frames.pop() ?? '';

    for (const frame of frames) {
      const dataLine = frame
        .split('\n')
        .map((line) => line.trim())
        .find((line) => line.startsWith('data:'));
      const data = dataLine?.slice('data:'.length).trim();

      if (!data) {
        continue;
      }

      if (data === '[DONE]') {
        yield { type: 'completed', finishReason: 'stop' };
        return;
      }

      let chunk: ChatCompletionChunk;

      try {
        chunk = JSON.parse(data) as ChatCompletionChunk;
      } catch {
        throw new ProviderError({
          code: 'provider_stream_parse',
          message: 'Provider stream chunk is not valid JSON.',
          details: { chunk: sanitizeProviderMessage(data) },
        });
      }

      const choice = chunk.choices?.[0];
      const delta = choice?.delta?.content;

      if (delta) {
        yield { type: 'delta', delta };
      }

      if (choice?.finish_reason) {
        yield { type: 'completed', finishReason: choice.finish_reason };
      }
    }

    if (done) {
      return;
    }
  }
}

export function createOpenAiCompatibleAdapter(
  options: OpenAiCompatibleAdapterOptions = {},
): ProviderAdapter {
  const fetchImpl = options.fetch ?? fetch;
  const resolveUrl = (url: string): string => rewriteLoopbackHost(url, options.loopbackHost);

  return {
    kind: 'openai-compatible',

    async listModels(config): Promise<readonly ProviderModelDescriptor[]> {
      const settings = parseOpenAiCompatibleSettings(config.settings);
      const response = await providerFetch(fetchImpl, resolveUrl(joinBaseUrl(settings.baseUrl, '/models')), {
        headers: createProviderHeaders(settings.apiKey),
        method: 'GET',
        signal: AbortSignal.timeout(settings.timeoutMs),
      });

      await throwForProviderResponse(response);

      const payload = (await response.json()) as { data?: Array<{ id?: string }> };

      return (payload.data ?? [])
        .map((model) => model.id)
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        .map((id) => inferOpenAiCompatibleModelDescriptor(id, settings));
    },

    async completeChat(input): Promise<ProviderChatCompletionResult> {
      const settings = parseOpenAiCompatibleSettings(input.settings);
      const response = await providerFetch(
        fetchImpl,
        resolveUrl(joinBaseUrl(settings.baseUrl, '/chat/completions')),
        {
          body: JSON.stringify({
            model: input.model,
            messages: input.messages,
            ...createSamplingBody(settings),
            stream: false,
          }),
          headers: createProviderHeaders(settings.apiKey, {
            'Content-Type': 'application/json',
          }),
          method: 'POST',
          signal: input.signal,
        },
      );

      await throwForProviderResponse(response);

      const payload = (await response.json()) as ChatCompletionResponse;
      const choice = payload.choices?.[0];

      return {
        content: choice?.message?.content ?? '',
        finishReason: choice?.finish_reason ?? null,
      };
    },

    async *streamChat(input) {
      const settings = parseOpenAiCompatibleSettings(input.settings);
      const response = await providerFetch(
        fetchImpl,
        resolveUrl(joinBaseUrl(settings.baseUrl, '/chat/completions')),
        {
          body: JSON.stringify({
            model: input.model,
            messages: input.messages,
            ...createSamplingBody(settings),
            stream: true,
          }),
          headers: createProviderHeaders(settings.apiKey, {
            'Content-Type': 'application/json',
          }),
          method: 'POST',
          signal: input.signal,
        },
      );

      await throwForProviderResponse(response);

      yield* parseChatCompletionSse(response);
    },
  };
}
