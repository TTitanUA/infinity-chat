import { describe, expect, it } from 'vitest';
import { describeFileStatus, formatFileSize, getVisionWarning } from '@features/files';
import type { IpcResponse } from '@shared/ipc';

type FileDto = IpcResponse<'files:listProjectFiles'>[number];
type JobDto = IpcResponse<'jobs:listActive'>[number];

function file(overrides: Partial<FileDto> = {}): FileDto {
  return {
    id: 'file-1',
    projectId: 'project-1',
    sessionId: 'session-1',
    originalName: 'notes.md',
    mimeType: 'text/markdown',
    kind: 'rag-text',
    sha256: 'a'.repeat(64),
    sizeBytes: 1536,
    status: 'registered',
    metadata: {},
    createdAt: '2026-05-19T10:00:00.000Z',
    updatedAt: '2026-05-19T10:00:00.000Z',
    ...overrides,
  };
}

function job(overrides: Partial<JobDto> = {}): JobDto {
  return {
    id: 'job-1',
    type: 'file.ingest',
    status: 'running',
    scopeType: 'file',
    projectId: 'project-1',
    sessionId: 'session-1',
    fileId: 'file-1',
    progress: 0.45,
    userStatus: 'Разбиваем файл на фрагменты',
    details: { phase: 'chunking' },
    error: null,
    createdAt: '2026-05-19T10:00:00.000Z',
    updatedAt: '2026-05-19T10:00:00.000Z',
    startedAt: '2026-05-19T10:00:00.000Z',
    finishedAt: null,
    ...overrides,
  };
}

describe('file status model', () => {
  it('formats compact file sizes', () => {
    expect(formatFileSize(1536)).toBe('1.5 KB');
    expect(formatFileSize(2_621_440)).toBe('2.5 MB');
  });

  it('prefers active job progress over persisted file status', () => {
    expect(describeFileStatus({ activeJob: job(), file: file({ status: 'chunking' }) })).toEqual({
      detail: '45%',
      label: 'Разбиваем файл на фрагменты',
      tone: 'info',
    });
  });

  it('returns ingestion error details from file metadata', () => {
    expect(
      describeFileStatus({
        file: file({
          status: 'error',
          metadata: {
            ingestion: {
              errorMessage: 'Text file did not produce any chunks.',
            },
          },
        }),
      }),
    ).toEqual({
      detail: 'Text file did not produce any chunks.',
      label: 'Ошибка индексации',
      tone: 'warning',
    });
  });

  it('detects unavailable image vision metadata', () => {
    expect(
      getVisionWarning(
        file({
          kind: 'image-attachment',
          metadata: { vision: { available: false, reason: 'model-unavailable' } },
        }),
      ),
    ).toBe('Текущая модель не поддерживает vision.');
  });
});
