// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import { createOpenAiCompatibleAdapter } from '@main/providers/openai-compatible-adapter';

function createSseResponse(chunks: readonly string[]): Response {
  return new Response(chunks.join(''), {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

describe('openai-compatible adapter', () => {
  it('completes chat with a non-streaming chat completion request', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        choices: [
          {
            message: { content: 'Готовый ответ' },
            finish_reason: 'stop',
          },
        ],
      }),
    );
    const adapter = createOpenAiCompatibleAdapter({ fetch: fetchMock });

    const result = await adapter.completeChat({
      providerId: 'provider-1',
      model: 'gpt-compatible',
      messages: [{ role: 'user', content: 'Привет' }],
      settings: {
        apiKey: 'secret-key',
        baseUrl: 'https://api.example.test/v1',
        timeoutMs: 30000,
        capabilityOverrides: {},
      },
      signal: new AbortController().signal,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.example.test/v1/chat/completions',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer secret-key',
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({
          model: 'gpt-compatible',
          messages: [{ role: 'user', content: 'Привет' }],
          stream: false,
        }),
      }),
    );
    expect(result).toEqual({
      content: 'Готовый ответ',
      finishReason: 'stop',
    });
  });

  it('streams chat completion delta content from SSE chunks', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        createSseResponse([
          'data: {"choices":[{"delta":{"content":"При"}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"вет"}}]}\n\n',
          'data: [DONE]\n\n',
        ]),
      );
    const adapter = createOpenAiCompatibleAdapter({ fetch: fetchMock });
    const deltas: string[] = [];

    for await (const event of adapter.streamChat({
      providerId: 'provider-1',
      model: 'gpt-compatible',
      messages: [{ role: 'user', content: 'Привет' }],
      settings: {
        apiKey: 'secret-key',
        baseUrl: 'https://api.example.test/v1',
        timeoutMs: 30000,
        capabilityOverrides: {},
      },
      signal: new AbortController().signal,
    })) {
      if (event.type === 'delta') {
        deltas.push(event.delta);
      }
    }

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.example.test/v1/chat/completions',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer secret-key',
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({
          model: 'gpt-compatible',
          messages: [{ role: 'user', content: 'Привет' }],
          stream: true,
        }),
      }),
    );
    expect(deltas.join('')).toBe('Привет');
  });

  it('forwards runtime sampling settings to chat completions', async () => {
    const fetchMock = vi.fn().mockResolvedValue(createSseResponse(['data: [DONE]\n\n']));
    const adapter = createOpenAiCompatibleAdapter({ fetch: fetchMock });

    for await (const event of adapter.streamChat({
      providerId: 'provider-1',
      model: 'gpt-compatible',
      messages: [{ role: 'user', content: 'Привет' }],
      settings: {
        apiKey: 'secret-key',
        baseUrl: 'https://api.example.test/v1',
        timeoutMs: 30000,
        capabilityOverrides: {},
        temperature: 0.35,
        topP: 0.82,
        topK: 40,
        repeatPenalty: 1.1,
        presencePenalty: 0.2,
        frequencyPenalty: 0.3,
        maxTokens: 4096,
        reasoningEffort: 'high',
      },
      signal: new AbortController().signal,
    })) {
      expect(event).toBeDefined();
    }

    const requestBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      readonly frequency_penalty?: number;
      readonly max_tokens?: number;
      readonly presence_penalty?: number;
      readonly reasoning_effort?: string;
      readonly repeat_penalty?: number;
      readonly temperature?: number;
      readonly top_k?: number;
      readonly top_p?: number;
    };

    expect(requestBody).toMatchObject({
      frequency_penalty: 0.3,
      max_tokens: 4096,
      presence_penalty: 0.2,
      reasoning_effort: 'high',
      repeat_penalty: 1.1,
      temperature: 0.35,
      top_k: 40,
      top_p: 0.82,
    });
  });

  it('lists models with deterministic capability inference and overrides', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        data: [
          { id: 'gpt-compatible' },
          { id: 'text-embedding-3-small' },
          { id: 'text-embedding-bge-reranker-v2-m3' },
          { id: 'vision-chat' },
        ],
      }),
    );
    const adapter = createOpenAiCompatibleAdapter({ fetch: fetchMock });

    await expect(
      adapter.listModels({
        providerId: 'provider-1',
        settings: {
          apiKey: 'secret-key',
          baseUrl: 'https://api.example.test/v1',
          timeoutMs: 30000,
          capabilityOverrides: {
            'gpt-compatible': { contextWindow: 128000, supportsVision: true },
          },
        },
      }),
    ).resolves.toEqual([
      expect.objectContaining({
        name: 'gpt-compatible',
        modelType: 'chat',
        contextWindow: 128000,
        supportsStreaming: true,
        supportsVision: true,
        supportsEmbeddings: false,
      }),
      expect.objectContaining({
        name: 'text-embedding-3-small',
        modelType: 'embedding',
        supportsEmbeddings: true,
      }),
      expect.objectContaining({
        name: 'text-embedding-bge-reranker-v2-m3',
        modelType: 'reranker',
        supportsEmbeddings: false,
        supportsStreaming: false,
      }),
      expect.objectContaining({
        name: 'vision-chat',
        modelType: 'chat',
        supportsVision: true,
      }),
    ]);
  });

  it('omits Authorization header for local providers without API keys', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ data: [{ id: 'local-chat' }] }));
    const adapter = createOpenAiCompatibleAdapter({ fetch: fetchMock });

    await adapter.listModels({
      providerId: 'provider-1',
      settings: {
        apiKey: '',
        baseUrl: 'http://127.0.0.1:1234/v1',
        timeoutMs: 30000,
        providerLocation: 'local',
        capabilityOverrides: {},
      },
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:1234/v1/models',
      expect.objectContaining({
        headers: expect.not.objectContaining({
          Authorization: expect.any(String),
        }),
        method: 'GET',
      }),
    );
  });

  it('normalizes provider HTTP errors without leaking secrets', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        Response.json(
          { error: { message: 'Incorrect API key provided: secret-key' } },
          { status: 401 },
        ),
      );
    const adapter = createOpenAiCompatibleAdapter({ fetch: fetchMock });

    await expect(
      adapter.listModels({
        providerId: 'provider-1',
        settings: {
          apiKey: 'secret-key',
          baseUrl: 'https://api.example.test/v1',
          timeoutMs: 30000,
          capabilityOverrides: {},
        },
      }),
    ).rejects.toMatchObject({
      name: 'ProviderError',
      code: 'provider_auth',
      message: expect.not.stringContaining('secret-key'),
      details: {
        status: 401,
        body: {
          error: {
            message: expect.not.stringContaining('secret-key'),
          },
        },
      },
    });
  });

  it('attaches plain text provider HTTP error details', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('gateway unavailable secret-key', {
        status: 503,
        headers: { 'content-type': 'text/plain' },
      }),
    );
    const adapter = createOpenAiCompatibleAdapter({ fetch: fetchMock });
    const stream = adapter.streamChat({
      providerId: 'provider-1',
      model: 'gpt-compatible',
      messages: [{ role: 'user', content: 'Привет' }],
      settings: {
        apiKey: 'secret-key',
        baseUrl: 'https://api.example.test/v1',
        timeoutMs: 30000,
        capabilityOverrides: {},
      },
      signal: new AbortController().signal,
    });

    await expect(stream[Symbol.asyncIterator]().next()).rejects.toMatchObject({
      name: 'ProviderError',
      code: 'provider_bad_request',
      status: 503,
      details: {
        status: 503,
        bodyText: expect.not.stringContaining('secret-key'),
      },
    });
  });

  it('normalizes provider network errors without leaking secrets', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('fetch failed secret-key'));
    const adapter = createOpenAiCompatibleAdapter({ fetch: fetchMock });

    await expect(
      adapter.listModels({
        providerId: 'provider-1',
        settings: {
          apiKey: 'secret-key',
          baseUrl: 'https://api.example.test/v1',
          timeoutMs: 30000,
          capabilityOverrides: {},
        },
      }),
    ).rejects.toMatchObject({
      name: 'ProviderError',
      code: 'provider_network',
      message: expect.not.stringContaining('secret-key'),
    });
  });

  it('normalizes malformed SSE chunks as stream parse errors', async () => {
    const fetchMock = vi.fn().mockResolvedValue(createSseResponse(['data: not-json\n\n']));
    const adapter = createOpenAiCompatibleAdapter({ fetch: fetchMock });

    await expect(async () => {
      for await (const event of adapter.streamChat({
        providerId: 'provider-1',
        model: 'gpt-compatible',
        messages: [{ role: 'user', content: 'Привет' }],
        settings: {
          apiKey: 'secret-key',
          baseUrl: 'https://api.example.test/v1',
          timeoutMs: 30000,
          capabilityOverrides: {},
        },
        signal: new AbortController().signal,
      })) {
        expect(event).toBeDefined();
        // Exhaust the stream to surface parser failures.
      }
    }).rejects.toMatchObject({
      name: 'ProviderError',
      code: 'provider_stream_parse',
      details: {
        chunk: 'not-json',
      },
    });
  });
});
