import { parentPort } from 'node:worker_threads';
import { runFileIngestionTask } from './file-ingestion-task';

if (!parentPort) {
  throw new Error('file-ingestion-worker must run inside worker_threads.');
}

parentPort.on('message', (payload: unknown) => {
  void runFileIngestionTask(payload as Parameters<typeof runFileIngestionTask>[0])
    .then((result) => parentPort?.postMessage({ ok: true, result }))
    .catch((error: unknown) => {
      parentPort?.postMessage({
        ok: false,
        error: error instanceof Error ? error.message : 'Не удалось обработать файл.',
      });
    });
});
