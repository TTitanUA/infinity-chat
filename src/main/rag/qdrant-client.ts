import { QdrantClient } from '@qdrant/js-client-rest';

export interface QdrantConfig {
  readonly url: string;
  readonly apiKey?: string;
}

export function createQdrantClient(config: QdrantConfig): QdrantClient {
  const clientConfig = {
    url: config.url,
    ...(config.apiKey === undefined ? {} : { apiKey: config.apiKey }),
  };

  return new QdrantClient(clientConfig);
}
