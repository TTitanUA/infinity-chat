export type StoryAgenticInputSplit = {
  readonly rawInput: string;
  readonly playerAction: string;
  readonly playerSelfReport: string;
  readonly oocDirective: string;
};

const OOC_BLOCK_PATTERN = /\(OOC:\s*([\s\S]*?)\)/giu;
const SELF_BLOCK_PATTERN = /\(Я:\s*([\s\S]*?)\)/giu;

export function splitStoryAgenticInput(input: string): StoryAgenticInputSplit {
  const rawInput = input;
  const directives: string[] = [];
  const selfReports: string[] = [];
  const playerAction = input
    .replace(OOC_BLOCK_PATTERN, (_match, directive: string) => {
      const trimmedDirective = directive.trim();

      if (trimmedDirective.length > 0) {
        directives.push(trimmedDirective);
      }

      return '\n';
    })
    .replace(SELF_BLOCK_PATTERN, (_match, selfReport: string) => {
      const trimmedSelfReport = selfReport.trim();

      if (trimmedSelfReport.length > 0) {
        selfReports.push(trimmedSelfReport);
      }

      return '\n';
    })
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');

  return {
    rawInput,
    playerAction,
    playerSelfReport: selfReports.join('\n'),
    oocDirective: directives.join('\n'),
  };
}
