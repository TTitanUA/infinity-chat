import type { JSX } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Paperclip, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { IpcResponse } from '@shared/ipc';
import {
  Badge,
  Button,
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalHeader,
  StatusChip,
} from '@shared/ui';
import {
  describeFileKind,
  describeFileStatus,
  formatFileSize,
  getVisionWarning,
} from './file-status-model';
import { filesQueryKeys } from './files-query-keys';
import styles from './FileUploadOverlay.module.css';

type FileDto = IpcResponse<'files:listProjectFiles'>[number];
type JobDto = IpcResponse<'jobs:listActive'>[number];
type RejectedFile = IpcResponse<'files:selectAndRegister'>['rejected'][number];

type FileUploadOverlayProps = {
  readonly onClose: () => void;
  readonly projectId: string;
  readonly sessionId: string;
};

export function FileUploadOverlay({
  onClose,
  projectId,
  sessionId,
}: FileUploadOverlayProps): JSX.Element {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canUploadFromBrowser = typeof window.infinity.files.uploadFiles === 'function';
  const [rejectedFiles, setRejectedFiles] = useState<readonly RejectedFile[]>([]);
  const filesQuery = useQuery({
    queryKey: filesQueryKeys.projectFiles(projectId),
    queryFn: () => window.infinity.files.listProjectFiles({ projectId }),
  });
  const activeJobsQuery = useQuery({
    queryKey: filesQueryKeys.activeJobs(),
    queryFn: () => window.infinity.jobs.listActive(),
    refetchInterval: 1500,
  });
  const activeJobsByFileId = useMemo(
    () => mapActiveFileJobs(activeJobsQuery.data ?? [], projectId),
    [activeJobsQuery.data, projectId],
  );
  const uploadMutation = useMutation({
    mutationFn: (selected?: FileList | null) => {
      const uploadFiles = window.infinity.files.uploadFiles;

      if (uploadFiles !== undefined && selected !== null && selected !== undefined) {
        return uploadFiles({ projectId, sessionId, files: Array.from(selected) });
      }

      return window.infinity.files.selectAndRegister({ projectId, sessionId });
    },
    onError: (error) => {
      setRejectedFiles([
        {
          originalName: t('files.rejectedTitle'),
          message: getUploadErrorMessage(error, t('files.uploadError')),
        },
      ]);
    },
    onSuccess: (result) => {
      setRejectedFiles(result.rejected);

      if (!result.cancelled) {
        void queryClient.invalidateQueries({ queryKey: filesQueryKeys.projectFiles(projectId) });
        void queryClient.invalidateQueries({ queryKey: filesQueryKeys.activeJobs() });
      }
    },
  });

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);

    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <ModalBackdrop className={styles.backdrop}>
      <ModalDialog className={styles.surface} labelledBy="files-title">
        <ModalHeader
          closeLabel={t('files.close')}
          onClose={onClose}
          title={t('files.title')}
          titleId="files-title"
        />
        <ModalBody className={styles.body}>
          <p className={styles.description}>{t('files.description')}</p>
          <div className={styles.toolbar}>
            {canUploadFromBrowser ? (
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".txt,.md,.jpg,.jpeg,.png,.webp,.gif"
                hidden
                onChange={(event) => {
                  const selected = event.target.files;
                  if (selected !== null && selected.length > 0) {
                    uploadMutation.mutate(selected);
                  }
                  event.target.value = '';
                }}
              />
            ) : null}
            <Button
              disabled={uploadMutation.isPending}
              onClick={() => {
                if (canUploadFromBrowser) {
                  fileInputRef.current?.click();
                } else {
                  uploadMutation.mutate(undefined);
                }
              }}
              variant="primary"
            >
              <Upload size={16} aria-hidden="true" />
              {t('files.add')}
            </Button>
            <p className={styles.note}>{t('files.supported')}</p>
          </div>

          <RejectedFiles files={rejectedFiles} />
          <div className={styles.scrollRegion}>
            <FileList
              activeJobsByFileId={activeJobsByFileId}
              files={filesQuery.data ?? []}
              isError={filesQuery.isError}
              isLoading={filesQuery.isLoading}
            />
          </div>
        </ModalBody>
      </ModalDialog>
    </ModalBackdrop>
  );
}

function RejectedFiles({ files }: { readonly files: readonly RejectedFile[] }): JSX.Element | null {
  const { t } = useTranslation();

  if (files.length === 0) {
    return null;
  }

  return (
    <div className={styles.rejectedList} role="status">
      <strong>{t('files.rejectedTitle')}</strong>
      {files.map((file) => (
        <p key={`${file.originalName}:${file.message}`}>
          <span>{file.originalName}</span>
          {file.message}
        </p>
      ))}
    </div>
  );
}

function FileList({
  activeJobsByFileId,
  files,
  isError,
  isLoading,
}: {
  readonly activeJobsByFileId: ReadonlyMap<string, JobDto>;
  readonly files: readonly FileDto[];
  readonly isError: boolean;
  readonly isLoading: boolean;
}): JSX.Element {
  const { t } = useTranslation();

  if (isLoading) {
    return <p className={styles.quietState}>{t('files.loading')}</p>;
  }

  if (isError) {
    return (
      <div className={styles.quietState}>
        <StatusChip dotLabel={t('files.loadError')} tone="warning">
          {t('files.loadError')}
        </StatusChip>
      </div>
    );
  }

  if (files.length === 0) {
    return (
      <div className={styles.emptyState}>
        <Paperclip size={18} aria-hidden="true" />
        <p>{t('files.empty')}</p>
      </div>
    );
  }

  return (
    <ol className={styles.list}>
      {files.map((file) => (
        <FileRow activeJob={activeJobsByFileId.get(file.id)} file={file} key={file.id} />
      ))}
    </ol>
  );
}

function FileRow({
  activeJob,
  file,
}: {
  readonly activeJob: JobDto | undefined;
  readonly file: FileDto;
}): JSX.Element {
  const status = describeFileStatus({ activeJob, file });
  const visionWarning = getVisionWarning(file);

  return (
    <li className={styles.row}>
      <div className={styles.identity}>
        <span className={styles.name}>{file.originalName}</span>
        <span className={styles.meta}>{formatFileSize(file.sizeBytes)}</span>
        {status.detail === null ? null : <p className={styles.detail}>{status.detail}</p>}
        {visionWarning === null ? null : <p className={styles.detail}>{visionWarning}</p>}
      </div>
      <div className={styles.badges}>
        <Badge>{describeFileKind(file)}</Badge>
        <StatusChip dotLabel={status.label} tone={status.tone}>
          {status.label}
        </StatusChip>
      </div>
    </li>
  );
}

function mapActiveFileJobs(
  jobs: readonly JobDto[],
  projectId: string,
): ReadonlyMap<string, JobDto> {
  const byFileId = new Map<string, JobDto>();

  for (const job of jobs) {
    if (job.type !== 'file.ingest' || job.projectId !== projectId || job.fileId === null) {
      continue;
    }

    byFileId.set(job.fileId, job);
  }

  return byFileId;
}

function getUploadErrorMessage(error: unknown, fallback: string): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    'userFacing' in error &&
    typeof error.userFacing === 'object' &&
    error.userFacing !== null &&
    'message' in error.userFacing &&
    typeof error.userFacing.message === 'string'
  ) {
    return error.userFacing.message;
  }

  return fallback;
}
