const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
const byteOrderMark = '\uFEFF';

function isAllowedControlCode(codePoint: number): boolean {
  return codePoint === 9 || codePoint === 10 || codePoint === 13;
}

function assertTextIsUsable(text: string): void {
  if (text.trim().length === 0) {
    throw new Error('Text file is empty.');
  }

  let suspiciousControlCharacters = 0;

  for (const character of text) {
    const codePoint = character.codePointAt(0);

    if (codePoint === undefined) {
      continue;
    }

    if (codePoint === 0) {
      throw new Error('Text file appears to be binary.');
    }

    if (codePoint < 32 && !isAllowedControlCode(codePoint)) {
      suspiciousControlCharacters += 1;
    }
  }

  if (suspiciousControlCharacters > Math.max(1, text.length * 0.01)) {
    throw new Error('Text file appears to be binary.');
  }
}

export function parseTextContent(content: string): string {
  const text = content.startsWith(byteOrderMark) ? content.slice(1) : content;

  assertTextIsUsable(text);

  return text;
}

export function parseTextFile(bytes: Uint8Array): string {
  try {
    return parseTextContent(utf8Decoder.decode(bytes));
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error('Text file must be valid UTF-8.', { cause: error });
    }

    throw error;
  }
}
