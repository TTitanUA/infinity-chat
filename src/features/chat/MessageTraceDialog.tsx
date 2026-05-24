import type { JSX } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { IpcResponse } from '@shared/ipc';
import {
  ModalBackdrop,
  ModalBody,
  ModalDialog,
  ModalHeader,
  StatusChip,
  type StatusDotTone,
} from '@shared/ui';
import styles from './ChatScreen.module.css';

type MessageTrace = NonNullable<IpcResponse<'messageTraces:get'>>;
type MessageTraceNode = MessageTrace['graph']['nodes'][number];
type MessageTraceNodeStatus = MessageTraceNode['status'];

type MessageTraceDialogProps = {
  readonly assistantMessageId: string;
  readonly onClose: () => void;
  readonly sessionId: string;
};

export function isMessageTraceUiEnabled(): boolean {
  return import.meta.env.DEV;
}

export function MessageTraceDialog({
  assistantMessageId,
  onClose,
  sessionId,
}: MessageTraceDialogProps): JSX.Element | null {
  if (!isMessageTraceUiEnabled()) {
    return null;
  }

  return (
    <MessageTraceDialogContent
      assistantMessageId={assistantMessageId}
      onClose={onClose}
      sessionId={sessionId}
    />
  );
}

function MessageTraceDialogContent({
  assistantMessageId,
  onClose,
  sessionId,
}: MessageTraceDialogProps): JSX.Element {
  const { t } = useTranslation();
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const traceQuery = useQuery({
    queryKey: ['message-trace', sessionId, assistantMessageId] as const,
    queryFn: () => window.infinity.messageTraces.get({ assistantMessageId, sessionId }),
  });
  const nodes = useMemo(() => traceQuery.data?.graph.nodes ?? [], [traceQuery.data?.graph.nodes]);
  const selectedNode = nodes.find((node) => node.id === selectedNodeId) ?? nodes[0] ?? null;

  useEffect(() => {
    if (nodes.length === 0) {
      setSelectedNodeId(null);
      return;
    }

    if (selectedNodeId !== null && nodes.some((node) => node.id === selectedNodeId)) {
      return;
    }

    setSelectedNodeId(nodes[0]?.id ?? null);
  }, [nodes, selectedNodeId]);

  return (
    <ModalBackdrop>
      <ModalDialog className={styles.messageTraceDialog} labelledBy="message-trace-title">
        <ModalHeader
          closeLabel={t('chat.traceClose')}
          onClose={onClose}
          title={t('chat.traceTitle')}
          titleId="message-trace-title"
        />
        <ModalBody className={styles.messageTraceBody}>
          {traceQuery.isLoading ? (
            <p className={styles.messageTraceState} role="status">
              {t('chat.traceLoading')}
            </p>
          ) : null}
          {traceQuery.isError ? (
            <StatusChip dotLabel={t('chat.traceLoadError')} role="alert" tone="warning">
              {t('chat.traceLoadError')}
            </StatusChip>
          ) : null}
          {!traceQuery.isLoading && !traceQuery.isError && nodes.length === 0 ? (
            <p className={styles.messageTraceState}>{t('chat.traceNoData')}</p>
          ) : null}
          {!traceQuery.isLoading && !traceQuery.isError && nodes.length > 0 ? (
            <TraceContent
              nodes={nodes}
              onSelectNode={setSelectedNodeId}
              selectedNode={selectedNode}
              trace={traceQuery.data}
            />
          ) : null}
        </ModalBody>
      </ModalDialog>
    </ModalBackdrop>
  );
}

function TraceContent({
  nodes,
  onSelectNode,
  selectedNode,
  trace,
}: {
  readonly nodes: readonly MessageTraceNode[];
  readonly onSelectNode: (nodeId: string) => void;
  readonly selectedNode: MessageTraceNode | null;
  readonly trace: MessageTrace | null | undefined;
}): JSX.Element {
  const { t } = useTranslation();
  const edgeCount = trace?.graph.edges.length ?? 0;
  const createdAt = trace?.graph.createdAt ?? trace?.createdAt ?? '';
  const runId = trace?.graph.runId ?? trace?.runId ?? '';

  return (
    <>
      <div className={styles.messageTraceMeta} aria-label={t('chat.traceMetadataLabel')}>
        <span>{t('chat.traceRunId', { runId })}</span>
        <span>{t('chat.traceCreatedAt', { createdAt })}</span>
        <span>{t('chat.traceNodesCount', { count: nodes.length })}</span>
        <span>{t('chat.traceEdgesCount', { count: edgeCount })}</span>
      </div>
      <div className={styles.messageTraceLayout}>
        <ol className={styles.messageTraceNodeList}>
          {nodes.map((node, index) => {
            const isSelected = node.id === selectedNode?.id;
            const statusLabel = t(`chat.traceStatus.${node.status}`);

            return (
              <li key={node.id}>
                <button
                  aria-current={isSelected ? 'true' : undefined}
                  className={`${styles.messageTraceNodeButton} ${
                    isSelected ? styles.messageTraceNodeButtonSelected : ''
                  }`}
                  onClick={() => onSelectNode(node.id)}
                  type="button"
                >
                  <span className={styles.messageTraceNodeIndex}>
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <span className={styles.messageTraceNodeBody}>
                    <span className={styles.messageTraceNodeTitle}>{node.title}</span>
                    <span className={styles.messageTraceNodeMeta}>
                      <StatusChip dotLabel={statusLabel} tone={statusToneByStatus[node.status]}>
                        {statusLabel}
                      </StatusChip>
                      <span>{t(`chat.traceKind.${node.kind}`)}</span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        <section aria-label={t('chat.traceDetailsRegion')} className={styles.messageTraceDetails}>
          <h3 id="message-trace-node-details-title">{t('chat.traceNodeDetailsTitle')}</h3>
          <pre aria-label={t('chat.traceNodeDetails')} className={styles.messageTraceJson}>
            {selectedNode === null ? t('chat.traceNoData') : JSON.stringify(selectedNode, null, 2)}
          </pre>
        </section>
      </div>
    </>
  );
}

const statusToneByStatus: Record<MessageTraceNodeStatus, StatusDotTone> = {
  error: 'danger',
  pending: 'info',
  skipped: 'warning',
  success: 'success',
};
