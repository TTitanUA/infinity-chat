// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';

const prepareStorySendTurnMock = vi.fn();
const createStoryNarratorResponseMock = vi.fn();

vi.mock('@main/story/story-runtime-send-turn', () => ({
  prepareStorySendTurn: prepareStorySendTurnMock,
}));

vi.mock('@main/story/story-runtime-narrator-response', () => ({
  createStoryNarratorResponse: createStoryNarratorResponseMock,
}));

// Imported after the mocks above so `createStoryRuntimeService` picks up the mocked
// collaborators instead of the real (DB/model-backed) turn machinery.
const { createStoryRuntimeService } = await import('@main/services/story-runtime-service');

/**
 * Unit-level coverage for `playTurnSync`: proves it reuses the exact same
 * `executeSendTurn` body as `sendTurn` (same `prepareStorySendTurn` +
 * `createStoryNarratorResponse` calls, same `runId`/message shape) but drives it
 * with a no-op emit and returns the turn result directly — no SSE, no DB, no model.
 * The `{ result, trace }` composition itself lives in the IPC handler and is
 * covered by `tests/main/ipc/register-ipc-handlers.test.ts`.
 */
describe('story runtime service playTurnSync', () => {
  it('runs the same turn body as sendTurn with a no-op emit and returns the result', async () => {
    const preparedTurn = {
      project: { id: 'project-1' },
      session: { id: 'session-1' },
      userMessage: { id: 'user-message-1' },
      responsePlan: { modelSelection: { chatModel: {} } },
      runId: 'run-1',
      storyEntities: [],
      storyEntityRefs: [],
    };
    prepareStorySendTurnMock.mockResolvedValue(preparedTurn);

    const turnResult = {
      runId: 'run-1',
      userMessage: { id: 'user-message-1' },
      assistantMessage: { id: 'assistant-message-1', content: 'Ответ рассказчика.' },
    };
    createStoryNarratorResponseMock.mockResolvedValue(turnResult);

    const repositories = {} as never;
    const adapterRegistry = { get: vi.fn() } as never;

    const service = createStoryRuntimeService(repositories, adapterRegistry);

    const result = await service.playTurnSync({
      projectId: 'project-1',
      sessionId: 'session-1',
      content: 'Открываю дверь.',
    });

    expect(result).toEqual(turnResult);

    expect(prepareStorySendTurnMock).toHaveBeenCalledWith(
      expect.objectContaining({
        repositories,
        projectId: 'project-1',
        sessionId: 'session-1',
        content: 'Открываю дверь.',
      }),
    );

    expect(createStoryNarratorResponseMock).toHaveBeenCalledWith(
      expect.objectContaining({
        repositories,
        adapterRegistry,
        project: preparedTurn.project,
        session: preparedTurn.session,
        userMessage: preparedTurn.userMessage,
        runId: preparedTurn.runId,
        emit: expect.any(Function),
      }),
    );

    // The emit passed to the turn body is a no-op (unlike sendTurn's SSE-pushing emit).
    const call = createStoryNarratorResponseMock.mock.calls[0]?.[0] as { emit: () => void };
    expect(() => call.emit()).not.toThrow();
  });

  it('parses input through the playTurnSync contract before delegating', async () => {
    prepareStorySendTurnMock.mockResolvedValue({
      project: { id: 'project-1' },
      session: { id: 'session-1' },
      userMessage: { id: 'user-message-1' },
      responsePlan: { modelSelection: { chatModel: {} } },
      runId: 'run-2',
      storyEntities: [],
      storyEntityRefs: [],
    });
    createStoryNarratorResponseMock.mockResolvedValue({
      runId: 'run-2',
      userMessage: { id: 'user-message-1' },
      assistantMessage: { id: 'assistant-message-2', content: 'Ответ.' },
    });

    const repositories = {} as never;
    const adapterRegistry = { get: vi.fn() } as never;
    const service = createStoryRuntimeService(repositories, adapterRegistry);

    await expect(
      service.playTurnSync({
        projectId: 'project-1',
        sessionId: 'session-1',
        content: 'Осматриваюсь.',
        // @ts-expect-error -- deliberately invalid extra field to prove `.strict()` parsing runs
        unexpectedField: 'nope',
      }),
    ).rejects.toThrow();
  });
});
