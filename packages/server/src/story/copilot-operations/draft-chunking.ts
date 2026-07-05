/**
 * Детерминированное разбиение черновика на куски под операции соавтора, которые обходят ВЕСЬ текст
 * (draft.extract, beliefs.extract). Раньше эти операции просто обрезали черновик на 24k символов
 * (`truncateText`), поэтому сущности/убеждения, описанные в хвосте большого черновика, молча
 * терялись. Чанкер режет черновик по границам markdown-заголовков (секции остаются семантически
 * цельными) и жадно пакует секции в куски до бюджета символов; секцию, которая одна превышает
 * бюджет, режет по размеру с нахлёстом (сущность на стыке видна в обеих половинах — дедуп по имени
 * это переживает). Никакого участия модели: локальная модель хрупка в многошаговых тул-циклах, а для
 * «извлеки ВСЁ» ей всё равно пришлось бы прочитать весь черновик — детерминированный свип и надёжнее,
 * и дешевле модель-лупа.
 */

// Куски дальше этого числа отбрасываются с логом (защита от неограниченного числа LLM-вызовов на
// гигантском черновике). 6 × дефолтный бюджет 24k = 144k символов — покрывает подавляющее
// большинство черновиков (лимит поля черновика — 200k); хвост сверх этого режется явно.
export const COPILOT_DRAFT_MAX_CHUNKS = 6;

// Нахлёст применяется ТОЛЬКО при жёстком дроблении одной сверхбольшой секции — чтобы сущность/
// убеждение, упомянутое ровно на границе, не выпало между половинами. Между цельными секциями
// нахлёст не нужен (граница проходит по заголовку, а не посреди предложения).
const COPILOT_DRAFT_CHUNK_OVERLAP_CHARS = 800;

export type DraftChunking = {
  readonly chunks: readonly string[];
  // Число кусков ДО применения капа COPILOT_DRAFT_MAX_CHUNKS. Если totalChunks > chunks.length —
  // хвост черновика отброшен, и вызывающая сторона должна сообщить об этом (emitProgress/log).
  readonly totalChunks: number;
};

export function chunkDraftMarkdown(
  draftMarkdown: string,
  options: { readonly maxChars: number; readonly maxChunks?: number },
): DraftChunking {
  const maxChars = Math.max(1, options.maxChars);
  const maxChunks = Math.max(1, options.maxChunks ?? COPILOT_DRAFT_MAX_CHUNKS);
  const trimmed = draftMarkdown.trim();

  if (trimmed.length === 0) {
    return { chunks: [], totalChunks: 0 };
  }

  if (trimmed.length <= maxChars) {
    // Единственный кусок — тот же путь, что и старый прямой промпт: одночанковые (маленькие)
    // черновики ведут себя ровно как раньше, без лишних вызовов.
    return { chunks: [trimmed], totalChunks: 1 };
  }

  const sections = splitIntoSections(trimmed);
  const allChunks = packSections(sections, maxChars);

  return { chunks: allChunks.slice(0, maxChunks), totalChunks: allChunks.length };
}

// Режем текст по началу markdown-заголовков (`# … ###### `), заголовок остаётся с телом своей
// секции до следующего заголовка. Преамбула до первого заголовка — отдельная первая секция.
function splitIntoSections(text: string): string[] {
  const lines = text.split('\n');
  const sections: string[] = [];
  let current: string[] = [];

  for (const line of lines) {
    if (/^#{1,6}\s/u.test(line) && current.length > 0) {
      sections.push(current.join('\n'));
      current = [line];
    } else {
      current.push(line);
    }
  }

  if (current.length > 0) {
    sections.push(current.join('\n'));
  }

  return sections;
}

function packSections(sections: readonly string[], maxChars: number): string[] {
  const chunks: string[] = [];
  let current = '';

  const flush = (): void => {
    if (current.trim().length > 0) {
      chunks.push(current.trim());
    }
    current = '';
  };

  for (const section of sections) {
    if (section.length > maxChars) {
      // Секция одна превышает бюджет — сбрасываем накопленное и дробим её по размеру с нахлёстом.
      flush();
      for (const piece of hardSplitSection(section, maxChars)) {
        chunks.push(piece);
      }
      continue;
    }

    const candidate = current.length === 0 ? section : `${current}\n\n${section}`;

    if (candidate.length > maxChars) {
      flush();
      current = section;
    } else {
      current = candidate;
    }
  }

  flush();

  return chunks;
}

function hardSplitSection(section: string, maxChars: number): string[] {
  const pieces: string[] = [];
  // Нахлёст ограничен четвертью бюджета — при большом боевом бюджете (24k) это фикс 800, но при
  // маленьком бюджете шаг не вырождается в 1 символ (иначе кусок на каждый символ).
  const overlap = Math.min(COPILOT_DRAFT_CHUNK_OVERLAP_CHARS, Math.floor(maxChars / 4));
  const step = Math.max(1, maxChars - overlap);

  for (let start = 0; start < section.length; start += step) {
    pieces.push(section.slice(start, start + maxChars).trim());

    if (start + maxChars >= section.length) {
      break;
    }
  }

  return pieces.filter((piece) => piece.length > 0);
}
