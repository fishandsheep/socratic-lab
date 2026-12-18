/**
 * Stabilizes in-progress streamed Markdown:
 * - Completely hides internal structured metadata fences (`lab-setup`, `skill-map`)
 *   so raw JSON setup/progress payloads never flash in the chat bubble
 * - Replaces unclosed `visual` fences with a compact `visual-loading` placeholder
 *   carrying extracted title/kind so raw JSON never flashes while streaming
 * - Shows a regular fenced code block only from its first complete line (auto-closing the open fence)
 * - Shows a Markdown table only once its header row + separator row are complete
 * - Treats unclosed **bold**, *italic*, and `code` runs as closed
 * - Hides dangling half-written trailing markers (*, **, `, ~~)
 */
const HIDDEN_FENCE_LANGS = new Set(['lab-setup', 'skill-map']);
const VISUAL_FENCE_LANGS = new Set(['visual', 'visual-diagram']);
const CARD_FENCE_LANGS = new Set(['depth-picker', 'next-concepts']);
const STRUCTURED_FENCE_LANGS = new Set([
  'visual',
  'visual-diagram',
  'depth-picker',
  'next-concepts',
  'lab-setup',
  'skill-map',
]);
const PROSE_NESTING_LANGS = new Set(['markdown', 'md']);

/**
 * Returns true if the end of `text` is outside any open inline backtick code span.
 * Follows CommonMark rules: a run of N backticks opens a span closed only by an exact run of N.
 */
function isOutsideInlineCode(text: string): boolean {
  let openTickLen = 0;
  for (let i = 0; i < text.length; ) {
    if (text[i] === '`') {
      let j = i;
      while (j < text.length && text[j] === '`') j += 1;
      const runLen = j - i;
      if (openTickLen === 0) {
        openTickLen = runLen;
      } else if (openTickLen === runLen) {
        openTickLen = 0;
      }
      i = j;
    } else {
      i += 1;
    }
  }
  return openTickLen === 0;
}

/**
 * Finds a closing fence run (` ``` ` or ` ~~~ `) outside JSON double-quoted string literals.
 */
function findUnquotedFenceRun(
  line: string,
  fenceChar: string,
  fenceLen: number,
): { index: number; length: number } | null {
  let inString = false;
  let escape = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === '\\') {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === fenceChar) {
      let j = i;
      while (j < line.length && line[j] === fenceChar) j += 1;
      const runLen = j - i;
      if (runLen >= fenceLen) {
        return { index: i, length: runLen };
      }
      i = j - 1;
    }
  }

  return null;
}

/**
 * Normalizes fenced code blocks whose opening or closing fence was glued onto adjacent prose
 * without newlines (e.g., `说明：```visual\n{...}\n```后续追问`), so CommonMark parses them
 * reliably in both streaming and settled historical messages.
 *
 * Preserves inline prose mentions (e.g., `请用一张紧凑的 ```visual 交互图`), inline code spans,
 * and nested fences inside `markdown`/`md` code blocks.
 */
export function normalizeMarkdownFences(raw: string): string {
  if (!raw || (!raw.includes('```') && !raw.includes('~~~'))) {
    return raw;
  }

  const queue = raw.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];

  let inFence = false;
  let fenceChar = '`';
  let fenceLen = 3;
  let fenceLang = '';

  for (let idx = 0; idx < queue.length; idx++) {
    const line = queue[idx];
    const hasFollowingLine = idx + 1 < queue.length;

    if (!inFence) {
      // 1. Standard opening fence at start of line
      const stdOpen = /^\s*(`{3,})([^`]*)$/.exec(line) ?? /^\s*(~{3,})(.*)$/.exec(line);
      if (stdOpen) {
        fenceChar = stdOpen[1][0];
        fenceLen = stdOpen[1].length;
        const rest = stdOpen[2].trim();

        // Handle single-line structured JSON payload starting right after opening fence on the same line
        const inlineStructured = /^(visual(?:-diagram)?|depth-picker|next-concepts)\s+(\{[\s\S]*)$/.exec(
          rest,
        );
        if (inlineStructured) {
          fenceLang = inlineStructured[1].toLowerCase();
          inFence = true;
          out.push(`${stdOpen[1]}${inlineStructured[1]}`);
          queue.splice(idx + 1, 0, inlineStructured[2]);
          continue;
        }

        fenceLang = (rest.split(/\s+/)[0] || '').toLowerCase();
        inFence = true;
        out.push(line);
        continue;
      }

      // 2a. Glued opening fence at end of a prose line followed by body lines
      const gluedEol = /^(.*\S)\s*(`{3,})\s*([a-zA-Z][\w-]*)\s*$/.exec(line);
      if (gluedEol && hasFollowingLine && isOutsideInlineCode(gluedEol[1])) {
        out.push(gluedEol[1], '', `${gluedEol[2]}${gluedEol[3]}`);
        inFence = true;
        fenceChar = '`';
        fenceLen = gluedEol[2].length;
        fenceLang = gluedEol[3].toLowerCase();
        continue;
      }

      // 2b. Glued single-line structured JSON block mid-line: `说明：```visual {"kind":...}`
      const gluedInlineStructured =
        /^(.*\S)\s*(`{3,})\s*(visual(?:-diagram)?|depth-picker|next-concepts)\s+(\{[\s\S]*)$/.exec(
          line,
        );
      if (gluedInlineStructured && isOutsideInlineCode(gluedInlineStructured[1])) {
        out.push(
          gluedInlineStructured[1],
          '',
          `${gluedInlineStructured[2]}${gluedInlineStructured[3]}`,
        );
        inFence = true;
        fenceChar = '`';
        fenceLen = gluedInlineStructured[2].length;
        fenceLang = gluedInlineStructured[3].toLowerCase();
        queue.splice(idx + 1, 0, gluedInlineStructured[4]);
        continue;
      }

      out.push(line);
      continue;
    }

    // Inside an open fence:
    // 1. Standard closing fence on its own line
    const stdClose = new RegExp(`^\\s*${fenceChar}{${fenceLen},}\\s*$`);
    if (stdClose.test(line)) {
      out.push(line);
      inFence = false;
      fenceLang = '';
      continue;
    }

    // 2. Closing fence at line start glued directly to trailing prose (e.g., ```` ```现在趁热打铁 ````)
    if (!PROSE_NESTING_LANGS.has(fenceLang)) {
      const gluedCloseStart = new RegExp(`^\\s*(${fenceChar}{${fenceLen},})(.+)$`).exec(line);
      if (gluedCloseStart) {
        out.push(gluedCloseStart[1]);
        inFence = false;
        fenceLang = '';
        const trailing = gluedCloseStart[2].trimStart();
        if (trailing) {
          out.push('');
          queue.splice(idx + 1, 0, trailing);
        }
        continue;
      }
    }

    // 3. Closing fence glued to the end of a structured JSON line (e.g., `{"kind":"graph",...}```后续`)
    if (STRUCTURED_FENCE_LANGS.has(fenceLang)) {
      const unquotedClose = findUnquotedFenceRun(line, fenceChar, fenceLen);
      if (unquotedClose) {
        const before = line.slice(0, unquotedClose.index);
        const after = line.slice(unquotedClose.index + unquotedClose.length).trimStart();
        if (before.trim().length > 0) {
          out.push(before);
        }
        out.push(fenceChar.repeat(unquotedClose.length));
        inFence = false;
        fenceLang = '';
        if (after) {
          out.push('');
          queue.splice(idx + 1, 0, after);
        }
        continue;
      }
    }

    out.push(line);
  }

  return out.join('\n');
}

function extractPartialVisualMeta(partial: string): {
  kind: string | null;
  title: string | null;
} {
  const kindMatch = /"(?:kind|type)"\s*:\s*"(graph|flow|state|dag|sequence|protocol|timeline|chart|plot|bar|line)"/i.exec(
    partial,
  );
  const titleMatch = /"title"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(partial);
  let title: string | null = null;
  if (titleMatch) {
    try {
      title = JSON.parse(`"${titleMatch[1]}"`) as string;
    } catch {
      title = titleMatch[1];
    }
  }
  return { kind: kindMatch ? kindMatch[1].toLowerCase() : null, title };
}

export function stabilizeStreamingMarkdown(raw: string): string {
  if (!raw) return '';

  const normalized = normalizeMarkdownFences(raw);
  const lines = normalized.split('\n');
  const outLines: string[] = [];

  let inFence = false;
  let fenceHidden = false;
  let fenceVisual = false;
  let fenceCardLang: string | null = null;
  let visualBuffer: string[] = [];
  let cardBuffer: string[] = [];
  let fenceChar = '`';
  let fenceLen = 3;
  let fenceOpenIndex = -1;
  let fenceBodyCompleteLines = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const isLastLine = i === lines.length - 1;

    if (!inFence) {
      const openMatch = /^\s*(`{3,}|~{3,})\s*([^\s`~]*)/.exec(line);
      if (openMatch) {
        // If the opening fence line itself isn't finished yet (no newline after it), hide it
        if (isLastLine) {
          break;
        }
        inFence = true;
        fenceChar = openMatch[1][0];
        fenceLen = openMatch[1].length;
        const lang = (openMatch[2] || '').toLowerCase();
        fenceHidden = HIDDEN_FENCE_LANGS.has(lang);
        fenceVisual = VISUAL_FENCE_LANGS.has(lang);
        fenceCardLang = CARD_FENCE_LANGS.has(lang) ? lang : null;
        visualBuffer = [];
        cardBuffer = [];
        fenceOpenIndex = outLines.length;
        fenceBodyCompleteLines = 0;
        if (!fenceHidden && !fenceVisual && !fenceCardLang) {
          outLines.push(line);
        }
        continue;
      }

      // Check for an incomplete table starting at the tail (header without complete separator row)
      if (/^\s*\|/.test(line)) {
        const prevLine = outLines.length > 0 ? outLines[outLines.length - 1] : '';
        const prevIsTable = /^\s*\|/.test(prevLine);
        if (!prevIsTable) {
          const nextLine = i + 1 < lines.length ? lines[i + 1] : null;
          const nextIsLast = i + 1 === lines.length - 1;
          const sepRegex = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/;
          if (nextLine === null || (!sepRegex.test(nextLine) && nextIsLast)) {
            break;
          }
          if (nextLine !== null && sepRegex.test(nextLine) && nextIsLast && !normalized.endsWith('\n')) {
            break;
          }
        }
      }

      outLines.push(line);
    } else {
      const closeRegex = new RegExp(`^\\s*${fenceChar}{${fenceLen},}\\s*$`);
      if (closeRegex.test(line)) {
        inFence = false;
        const wasHidden = fenceHidden;
        const wasVisual = fenceVisual;
        const wasCardLang = fenceCardLang;
        fenceHidden = false;
        fenceVisual = false;
        fenceCardLang = null;
        fenceOpenIndex = -1;
        if (wasVisual) {
          outLines.push('```visual', ...visualBuffer, '```');
          visualBuffer = [];
        } else if (wasCardLang) {
          outLines.push(`\`\`\`${wasCardLang}`, ...cardBuffer, '```');
          cardBuffer = [];
        } else if (!wasHidden) {
          outLines.push(line);
        }
        continue;
      }

      if (fenceHidden) {
        continue;
      }

      if (fenceVisual) {
        visualBuffer.push(line);
        continue;
      }

      if (fenceCardLang) {
        cardBuffer.push(line);
        continue;
      }

      if (!isLastLine) {
        fenceBodyCompleteLines += 1;
        outLines.push(line);
      } else if (fenceBodyCompleteLines >= 1) {
        outLines.push(line);
      }
    }
  }

  if (inFence && fenceVisual) {
    const partial = visualBuffer.join('\n');
    const meta = extractPartialVisualMeta(partial);
    outLines.push(
      '```visual-loading',
      JSON.stringify({
        kind: meta.kind,
        title: meta.title,
        chars: partial.length,
      }),
      '```',
    );
    return outLines.join('\n');
  }

  if (inFence && fenceCardLang) {
    outLines.push(`\`\`\`${fenceCardLang}-loading`, '{}', '```');
    return outLines.join('\n');
  }

  if (inFence && !fenceHidden) {
    if (fenceBodyCompleteLines < 1) {
      outLines.splice(fenceOpenIndex);
    } else {
      outLines.push(fenceChar.repeat(fenceLen));
      return outLines.join('\n');
    }
  }

  if (outLines.length === 0) return '';

  const lastIdx = outLines.length - 1;
  outLines[lastIdx] = stabilizeInlineLine(outLines[lastIdx]);
  return outLines.join('\n');
}

function stabilizeInlineLine(line: string): string {
  if (!line) return line;

  let s = line.replace(/(?:^|(?<=\s))(\*{1,2}|`|~~)$/, '');

  let inCode = false;
  let inBold = false;
  let inItalic = false;

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && i + 1 < s.length) {
      i += 1;
      continue;
    }
    if (ch === '`') {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;

    if (ch === '*' && s[i + 1] === '*') {
      inBold = !inBold;
      i += 1;
      continue;
    }
    if (ch === '*') {
      inItalic = !inItalic;
    }
  }

  if (inCode && s.endsWith('`')) {
    s = s.slice(0, -1);
    inCode = false;
  } else if (inBold && s.endsWith('**')) {
    s = s.slice(0, -2);
    inBold = false;
  } else if (inItalic && s.endsWith('*')) {
    s = s.slice(0, -1);
    inItalic = false;
  }

  if (inCode) s += '`';
  if (inItalic) s += '*';
  if (inBold) s += '**';

  return s;
}
