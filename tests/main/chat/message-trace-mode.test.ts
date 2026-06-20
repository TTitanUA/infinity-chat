// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { resolveChatMessageTraceMode } from '@main/chat/message-trace-recorder';

function env(values: Record<string, string | undefined>): NodeJS.ProcessEnv {
  return values as NodeJS.ProcessEnv;
}

describe('resolveChatMessageTraceMode', () => {
  it('honors an explicit INFINITY_TRACE_MODE over NODE_ENV', () => {
    // Докер-образ всегда NODE_ENV=production, но dev/manual включают трейс явной переменной.
    expect(
      resolveChatMessageTraceMode(env({ INFINITY_TRACE_MODE: 'development', NODE_ENV: 'production' })),
    ).toBe('development');
    expect(
      resolveChatMessageTraceMode(env({ INFINITY_TRACE_MODE: 'production', NODE_ENV: 'development' })),
    ).toBe('production');
    expect(
      resolveChatMessageTraceMode(env({ INFINITY_TRACE_MODE: '  Development  ' })),
    ).toBe('development');
  });

  it('falls back to NODE_ENV when the override is unset or invalid', () => {
    expect(resolveChatMessageTraceMode(env({ NODE_ENV: 'production' }))).toBe('production');
    expect(resolveChatMessageTraceMode(env({ NODE_ENV: 'development' }))).toBe('development');
    expect(resolveChatMessageTraceMode(env({}))).toBe('development');
    expect(
      resolveChatMessageTraceMode(env({ INFINITY_TRACE_MODE: 'verbose', NODE_ENV: 'production' })),
    ).toBe('production');
  });
});
