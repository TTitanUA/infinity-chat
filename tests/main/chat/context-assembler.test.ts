// @vitest-environment node

import { describe, expect, it } from 'vitest';
import type { MessageRow, ProjectRow, SessionRow } from '@main/db/schema';
import { assembleChatContextV0, buildProjectSystemPrompt } from '@main/chat';

const now = '2026-05-18T09:00:00.000Z';

const projectSettingsJson = JSON.stringify({
  chat: {
    memoryEnabled: true,
    filesEnabled: true,
  },
  createdBy: 'stage-5-create-project-wizard',
  settingsVersion: 1,
});

function project(overrides: Partial<ProjectRow> = {}): ProjectRow {
  return {
    id: 'project-1',
    type: 'chat',
    title: 'Исследование Infinity Chat',
    language: 'ru',
    nsfw: 0,
    tags_json: '[]',
    provider_id: 'provider-1',
    chat_model_id: 'model-1',
    embedding_model_id: null,
    settings_json: projectSettingsJson,
    created_at: now,
    updated_at: now,
    last_opened_at: now,
    ...overrides,
  };
}

function session(overrides: Partial<SessionRow> = {}): SessionRow {
  return {
    id: 'session-1',
    project_id: 'project-1',
    title: 'Планирование v1',
    status: 'active',
    settings_json: '{}',
    created_at: now,
    updated_at: now,
    last_message_at: now,
    ...overrides,
  };
}

function message(overrides: Partial<MessageRow> = {}): MessageRow {
  return {
    id: 'message-1',
    project_id: 'project-1',
    session_id: 'session-1',
    order_index: 0,
    role: 'user',
    status: 'complete',
    content: 'Что уже готово?',
    metadata_json: '{}',
    token_count: null,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

describe('buildProjectSystemPrompt', () => {
  it('includes project title, session title, and Russian language instruction', () => {
    const prompt = buildProjectSystemPrompt(project(), session());

    expect(prompt).toContain('Исследование Infinity Chat');
    expect(prompt).toContain('Планирование v1');
    expect(prompt).toContain('Язык ответа: Русский.');
  });
});

describe('assembleChatContextV0', () => {
  it('returns system prompt, settings prompt, and recent user/assistant messages in provider format', () => {
    const messages = [
      message({ id: 'user-1', order_index: 1, role: 'user', content: 'Что уже готово?' }),
      message({
        id: 'assistant-1',
        order_index: 2,
        role: 'assistant',
        content: 'Готов backend runtime.',
      }),
    ];

    const providerMessages = assembleChatContextV0({
      project: project(),
      session: session(),
      recentMessages: messages,
    });

    expect(providerMessages).toEqual([
      expect.objectContaining({
        role: 'system',
        content: expect.stringContaining('Infinity Chat'),
      }),
      expect.objectContaining({
        role: 'system',
        content: expect.stringContaining('Память проекта'),
      }),
      { role: 'user', content: 'Что уже готово?' },
      { role: 'assistant', content: 'Готов backend runtime.' },
    ]);
  });
});
