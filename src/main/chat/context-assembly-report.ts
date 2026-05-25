import type { TokenCountSource, TokenizerMetadata, TokenizerProfile } from './tokenizer-runtime';

export type ChatContextSegmentId =
  | 'systemPrompt'
  | 'projectSettings'
  | 'pinnedMemory'
  | 'relevantMemory'
  | 'summary'
  | 'fileContext'
  | 'storyCanon'
  | 'recentMessages'
  | 'transientInstruction';

export type ChatContextSegmentReport = {
  readonly id: ChatContextSegmentId;
  readonly label: string;
  readonly tokenCountBefore: number;
  readonly tokenCountAfter: number;
  readonly budget: number | null;
  readonly source: TokenCountSource;
  readonly included: boolean;
};

export type ChatContextAssemblyDecision = {
  readonly segmentId: ChatContextSegmentId;
  readonly action: 'include' | 'trim' | 'drop';
  readonly reason: string;
};

export type ChatContextAssemblyReport = {
  readonly version: 1;
  readonly totalInputTokens: number;
  readonly inputBudget: number;
  readonly outputHeadroom: number;
  readonly contextWindow: number;
  readonly source: TokenCountSource;
  readonly tokenizerProfile: TokenizerProfile;
  readonly tokenizer: TokenizerMetadata;
  readonly segments: readonly ChatContextSegmentReport[];
  readonly decisions: readonly ChatContextAssemblyDecision[];
};
