/**
 * Stabilizes in-progress streamed Markdown:
 * - Completely hides internal structured metadata fences (`lab-setup`, `skill-map`)
 *   so raw JSON setup/progress payloads never flash in the chat bubble
 * - Shows a regular fenced code block only from its first complete line (auto-closing the open fence)
 * - Shows a Markdown table only once its header row + separator row are complete
 * - Treats unclosed **bold**, *italic*, and `code` runs as closed
 * - Hides dangling half-written trailing markers (*, **, `, ~~)
 */
const HIDDEN_FENCE_LANGS = new Set(['lab-setup', 'skill-map']);

export function stabilizeStreamingMarkdown(raw: string): string {
  if (!raw) return '';

  const lines = raw.split('\n');
  const outLines: string[] = [];

  let inFence = false;
  let fenceHidden = false;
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
        fenceOpenIndex = outLines.length;
        fenceBodyCompleteLines = 0;
        if (!fenceHidden) {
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
          if (nextLine !== null && sepRegex.test(nextLine) && nextIsLast && !raw.endsWith('\n')) {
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
        fenceHidden = false;
        fenceOpenIndex = -1;
        if (!wasHidden) {
          outLines.push(line);
        }
        continue;
      }

      if (fenceHidden) {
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
