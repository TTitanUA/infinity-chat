import type { IpcResponse } from '@shared/ipc';

type FileDto = IpcResponse<'files:listProjectFiles'>[number];
type JobDto = IpcResponse<'jobs:listActive'>[number];

export type FileStatusTone = 'info' | 'success' | 'warning';

export type FileStatusDescription = {
  readonly detail: string | null;
  readonly label: string;
  readonly tone: FileStatusTone;
};

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function trimTrailingDecimal(value: string): string {
  return value.endsWith('.0') ? value.slice(0, -2) : value;
}

export function formatFileSize(sizeBytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB'] as const;
  let value = sizeBytes;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  if (unitIndex === 0) {
    return `${sizeBytes} B`;
  }

  return `${trimTrailingDecimal(value.toFixed(1))} ${units[unitIndex]}`;
}

export function describeFileKind(file: FileDto): string {
  if (file.kind === 'rag-text') {
    return 'RAG текст';
  }

  if (file.kind === 'image-attachment') {
    return 'Изображение';
  }

  return 'Файл';
}

export function getIngestionError(metadata: FileDto['metadata']): string | null {
  if (!isRecord(metadata)) {
    return null;
  }

  const ingestion = metadata.ingestion;

  if (!isRecord(ingestion) || typeof ingestion.errorMessage !== 'string') {
    return null;
  }

  return ingestion.errorMessage;
}

export function getVisionWarning(file: FileDto): string | null {
  if (file.kind !== 'image-attachment' || !isRecord(file.metadata)) {
    return null;
  }

  const vision = file.metadata.vision;

  if (!isRecord(vision) || vision.available !== false) {
    return null;
  }

  return 'Текущая модель не поддерживает vision.';
}

export function describeFileStatus(input: {
  readonly activeJob?: JobDto | null | undefined;
  readonly file: FileDto;
}): FileStatusDescription {
  const { activeJob, file } = input;

  if (activeJob?.fileId === file.id) {
    return {
      detail: `${Math.round(activeJob.progress * 100)}%`,
      label: activeJob.userStatus,
      tone: 'info',
    };
  }

  switch (file.status) {
    case 'registered':
      return { detail: null, label: 'Ожидает индексации', tone: 'info' };
    case 'parsing':
      return { detail: null, label: 'Читаем файл', tone: 'info' };
    case 'chunking':
      return { detail: null, label: 'Разбиваем файл', tone: 'info' };
    case 'embedding':
      return { detail: null, label: 'Строим embeddings', tone: 'info' };
    case 'indexed':
      return { detail: null, label: 'Индекс готов', tone: 'success' };
    case 'error':
      return {
        detail: getIngestionError(file.metadata),
        label: 'Ошибка индексации',
        tone: 'warning',
      };
  }
}
