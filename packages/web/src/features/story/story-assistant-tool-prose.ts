/**
 * Вырезает JSON tool-call из ответа ассистента, оставляя обычную прозу (например, реплику в режиме
 * «говорить от лица персонажа»). Раньше при наличии tool-call в сообщении пряталось ВСЁ — теперь
 * скрывается только сам JSON, а текст остаётся.
 *
 * Предикат `isToolContent` валидирует кандидата-строку как нужный tool-call (обычно
 * `(s) => parseXxxToolCall(s) !== null`). Точность важнее агрессивности: вырезаем только тот span,
 * который реально распознан как tool-call, иначе прозу не трогаем.
 */
export function stripAssistantToolCallJson(
  content: string,
  isToolContent: (candidate: string) => boolean,
): string {
  // 1) Огороженный блок ```json … ``` — убираем первый, чей JSON распознан как tool-call.
  const fencedPattern = /```(?:json)?\s*([\s\S]*?)```/giu;
  let fenced = fencedPattern.exec(content);

  while (fenced !== null) {
    const inner = fenced[1];

    if (inner !== undefined && isToolContent(inner.trim())) {
      return collapseBlankLines(
        content.slice(0, fenced.index) + content.slice(fenced.index + fenced[0].length),
      );
    }

    fenced = fencedPattern.exec(content);
  }

  // 2) Сырой JSON-объект без огораживания — убираем span, только если он сам по себе tool-call.
  const firstBrace = content.indexOf('{');
  const lastBrace = content.lastIndexOf('}');

  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const span = content.slice(firstBrace, lastBrace + 1);

    if (isToolContent(span)) {
      return collapseBlankLines(content.slice(0, firstBrace) + content.slice(lastBrace + 1));
    }
  }

  return collapseBlankLines(content);
}

function collapseBlankLines(text: string): string {
  return text.replace(/\n{3,}/gu, '\n\n').trim();
}
