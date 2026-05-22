import { createHash } from 'node:crypto';

export type EmbeddingRuntimeKind = 'hash-fallback' | 'transformers-local';

export type EmbeddingRuntimeMetadata = {
  readonly kind: EmbeddingRuntimeKind;
  readonly model: string;
  readonly name: string;
  readonly version: string;
  readonly dimensions: number;
  readonly localOnly: boolean;
};

export type EmbeddingRuntime = {
  readonly name: string;
  readonly version: string;
  readonly dimensions: number;
  readonly metadata: EmbeddingRuntimeMetadata;
  readonly isFallback: boolean;
  readonly embed: (texts: readonly string[]) => Promise<readonly (readonly number[])[]>;
};

type FeatureExtractionOptions = {
  readonly pooling: 'mean';
  readonly normalize: true;
};

type FeatureExtractor = (
  texts: readonly string[],
  options: FeatureExtractionOptions,
) => Promise<unknown> | unknown;

type TransformersEnv = {
  allowRemoteModels?: boolean;
  localModelPath?: string;
  cacheDir?: string;
  [key: string]: unknown;
};

type TransformersPipeline = (
  task: 'feature-extraction',
  model: string,
  options: { readonly dtype: 'fp32' },
) => Promise<FeatureExtractor> | FeatureExtractor;

type TransformersModule = {
  readonly env: TransformersEnv;
  readonly pipeline: TransformersPipeline;
};

export type CreateTransformersLocalEmbeddingRuntimeOptions = {
  readonly model?: string;
  readonly dimensions?: number;
  readonly localModelPath?: string;
  readonly cacheDir?: string;
  readonly loadTransformers?: () => Promise<TransformersModule>;
};

const HASH_DIMENSIONS = 64;
const HASH_METADATA: EmbeddingRuntimeMetadata = {
  kind: 'hash-fallback',
  model: 'local-hash',
  name: 'local-hash-v1',
  version: '1',
  dimensions: HASH_DIMENSIONS,
  localOnly: true,
};
const DEFAULT_TRANSFORMERS_MODEL = 'Xenova/all-MiniLM-L6-v2';
const DEFAULT_TRANSFORMERS_DIMENSIONS = 384;

function embedHashOne(text: string): number[] {
  const vector = Array.from({ length: HASH_DIMENSIONS }, () => 0);
  const normalized = text.normalize('NFKC').toLowerCase();
  const tokens = normalized.match(/[\p{L}\p{N}_]+/gu) ?? [normalized];

  for (const token of tokens) {
    const digest = createHash('sha256').update(token).digest();

    for (let index = 0; index < digest.length; index += 2) {
      const bucket = (digest[index] ?? 0) % HASH_DIMENSIONS;
      const sign = (digest[index + 1] ?? 0) % 2 === 0 ? 1 : -1;
      vector[bucket] = (vector[bucket] ?? 0) + sign;
    }
  }

  const magnitude = Math.hypot(...vector);

  if (magnitude === 0) {
    return vector;
  }

  return vector.map((value) => value / magnitude);
}

export function createLocalHashEmbeddingRuntime(): EmbeddingRuntime {
  return {
    name: HASH_METADATA.name,
    version: HASH_METADATA.version,
    dimensions: HASH_METADATA.dimensions,
    metadata: HASH_METADATA,
    isFallback: true,
    embed: async (texts) => texts.map(embedHashOne),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isTransformersEnv(value: unknown): value is TransformersEnv {
  return isRecord(value);
}

function isTransformersModule(value: unknown): value is TransformersModule {
  return (
    isRecord(value) &&
    isTransformersEnv(value.env) &&
    typeof value.pipeline === 'function'
  );
}

async function loadDefaultTransformers(): Promise<TransformersModule> {
  const module: unknown = await import('@huggingface/transformers');

  if (!isTransformersModule(module)) {
    throw new Error('Transformers.js module does not expose env and pipeline.');
  }

  return module;
}

function toNumberMatrix(value: unknown): readonly (readonly number[])[] {
  if (!Array.isArray(value)) {
    throw new Error('Embedding output is not a vector batch.');
  }

  return value.map((vector) => {
    if (!Array.isArray(vector)) {
      throw new Error('Embedding output contains a non-vector entry.');
    }

    return vector.map((component) => {
      if (typeof component !== 'number' || !Number.isFinite(component)) {
        throw new Error('Embedding output contains a non-finite number.');
      }

      return component;
    });
  });
}

function outputToVectorBatch(output: unknown): readonly (readonly number[])[] {
  if (!isRecord(output) || typeof output.tolist !== 'function') {
    throw new Error('Embedding output does not expose tolist().');
  }

  return toNumberMatrix(output.tolist());
}

export function createTransformersLocalEmbeddingRuntime(
  options: CreateTransformersLocalEmbeddingRuntimeOptions = {},
): EmbeddingRuntime {
  const model = options.model ?? DEFAULT_TRANSFORMERS_MODEL;
  const dimensions = options.dimensions ?? DEFAULT_TRANSFORMERS_DIMENSIONS;
  const metadata: EmbeddingRuntimeMetadata = {
    kind: 'transformers-local',
    model,
    name: 'local-transformers-v1',
    version: '1',
    dimensions,
    localOnly: true,
  };
  const loadTransformers = options.loadTransformers ?? loadDefaultTransformers;
  let extractorPromise: Promise<FeatureExtractor> | undefined;

  const getExtractor = async (): Promise<FeatureExtractor> => {
    extractorPromise ??= loadTransformers().then(async (module) => {
      module.env.allowRemoteModels = false;

      if (options.localModelPath !== undefined) {
        module.env.localModelPath = options.localModelPath;
      }

      if (options.cacheDir !== undefined) {
        module.env.cacheDir = options.cacheDir;
      }

      return module.pipeline('feature-extraction', model, { dtype: 'fp32' });
    });

    return extractorPromise;
  };

  return {
    name: metadata.name,
    version: metadata.version,
    dimensions,
    metadata,
    isFallback: false,
    embed: async (texts) => {
      const extractor = await getExtractor();
      const output = await extractor([...texts], { pooling: 'mean', normalize: true });
      const vectors = outputToVectorBatch(output);
      assertEmbeddingBatchDimensions(vectors, texts.length, dimensions);

      return vectors;
    },
  };
}

export function createConfiguredEmbeddingRuntime(input?: {
  readonly cacheDir?: string;
  readonly localModelPath?: string;
}): EmbeddingRuntime {
  if (process.env.INFINITY_EMBEDDING_RUNTIME === 'transformers') {
    const options: CreateTransformersLocalEmbeddingRuntimeOptions = {
      model: process.env.INFINITY_LOCAL_EMBEDDING_MODEL ?? DEFAULT_TRANSFORMERS_MODEL,
      dimensions: DEFAULT_TRANSFORMERS_DIMENSIONS,
    };

    if (input?.cacheDir !== undefined) {
      return createTransformersLocalEmbeddingRuntime({
        ...options,
        cacheDir: input.cacheDir,
        ...(input.localModelPath === undefined ? {} : { localModelPath: input.localModelPath }),
      });
    }

    if (input?.localModelPath !== undefined) {
      return createTransformersLocalEmbeddingRuntime({
        ...options,
        localModelPath: input.localModelPath,
      });
    }

    return createTransformersLocalEmbeddingRuntime(options);
  }

  return createLocalHashEmbeddingRuntime();
}

export function embeddingRuntimePayload(
  runtime: EmbeddingRuntime,
): Record<string, string | number | boolean> {
  return embeddingRuntimePayloadFromMetadata(runtime.metadata);
}

export function embeddingRuntimePayloadFromMetadata(
  metadata: EmbeddingRuntimeMetadata,
): Record<string, string | number | boolean> {
  return {
    embeddingRuntimeName: metadata.name,
    embeddingRuntimeVersion: metadata.version,
    embeddingRuntimeKind: metadata.kind,
    embeddingRuntimeModel: metadata.model,
    embeddingRuntimeDimensions: metadata.dimensions,
  };
}

export function assertEmbeddingBatchDimensions(
  vectors: readonly (readonly number[])[],
  expectedCount: number,
  dimensions: number,
): void {
  if (vectors.length !== expectedCount) {
    throw new Error('Embedding count does not match expected count.');
  }

  for (const vector of vectors) {
    if (vector.length !== dimensions) {
      throw new Error('Embedding dimensions do not match runtime dimensions.');
    }
  }
}
