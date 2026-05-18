export type SearchSnippetPart = {
  readonly text: string;
  readonly hit: boolean;
};

const HIT_OPEN = '\u0002';
const HIT_CLOSE = '\u0003';

export function splitSearchSnippet(snippet: string): SearchSnippetPart[] {
  const parts: SearchSnippetPart[] = [];
  let rest = snippet;

  while (rest.length > 0) {
    const openIndex = rest.indexOf(HIT_OPEN);

    if (openIndex === -1) {
      parts.push({ text: rest, hit: false });
      break;
    }

    const closeIndex = rest.indexOf(HIT_CLOSE, openIndex + HIT_OPEN.length);

    if (closeIndex === -1) {
      parts.push({
        text: rest.replaceAll(HIT_OPEN, '').replaceAll(HIT_CLOSE, ''),
        hit: false,
      });
      break;
    }

    if (openIndex > 0) {
      parts.push({ text: rest.slice(0, openIndex), hit: false });
    }

    parts.push({
      text: rest.slice(openIndex + HIT_OPEN.length, closeIndex),
      hit: true,
    });
    rest = rest.slice(closeIndex + HIT_CLOSE.length);
  }

  return parts.filter((part) => part.text.length > 0);
}
