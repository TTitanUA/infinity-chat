export type StoryAgenticInputSplit = {
  readonly rawInput: string;
  readonly playerAction: string;
  readonly oocDirective: string;
};

const OOC_BLOCK_PATTERN = /\(OOC:\s*([\s\S]*?)\)/giu;

export function splitStoryAgenticInput(input: string): StoryAgenticInputSplit {
  const rawInput = input;
  const directives: string[] = [];
  const playerAction = input
    .replace(OOC_BLOCK_PATTERN, (_match, directive: string) => {
      const trimmedDirective = directive.trim();

      if (trimmedDirective.length > 0) {
        directives.push(trimmedDirective);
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
    oocDirective: directives.join('\n'),
  };
}
