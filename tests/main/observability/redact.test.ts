// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { redactJournalValue } from '@main/observability/redact';

describe('journal redaction', () => {
  it('keeps LLM message content while redacting secrets and local paths', () => {
    expect(
      redactJournalValue({
        apiKey: 'sk-secret-123456789',
        headers: { Authorization: 'Bearer token-value' },
        messages: [{ role: 'user', content: 'Почему модель молчит?' }],
        filePath: 'F:\\projects\\infinity-chat\\private.md',
        postgresUrl: 'postgres://user:pass@127.0.0.1:17001/infinity_chat',
        nested: {
          token: 'file-vault-token',
          publicUrl: 'http://127.0.0.1:6333',
        },
      }),
    ).toEqual({
      apiKey: '[redacted]',
      headers: { Authorization: '[redacted]' },
      messages: [{ role: 'user', content: 'Почему модель молчит?' }],
      filePath: '[local-path]',
      postgresUrl: 'postgres://[redacted]@127.0.0.1:17001/infinity_chat',
      nested: {
        token: '[redacted]',
        publicUrl: 'http://127.0.0.1:6333',
      },
    });
  });

  it('redacts secret-like strings inside arrays and error payloads', () => {
    expect(
      redactJournalValue({
        error: 'request failed with sk-live-abcdef123456',
        values: ['Authorization: Bearer abc123', 'C:/Users/tester/private.txt', 'hello'],
        password: 'plain-password',
      }),
    ).toEqual({
      error: 'request failed with [redacted]',
      values: ['Authorization: [redacted]', '[local-path]', 'hello'],
      password: '[redacted]',
    });
  });
});
