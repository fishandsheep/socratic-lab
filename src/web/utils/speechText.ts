export function speechChunks(markdown: string): string[] {
  const text = markdown
    .replace(/^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^\s*\1\s*$|(?![\s\S]))/gm, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^\s*(?:#+|>|[-*+])\s+/gm, '')
    .replace(/[`*~|]/g, '')
    .trim();
  const chunks: string[] = [];
  const limit = /\p{Script=Han}/u.test(text) ? 64 : 200;
  let current = '';
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(text)) {
    for (const word of segment.split(/(?<=\s|，|、|；)/u)) {
      if (current.length + word.length > limit && current.trim()) {
        chunks.push(current.trim());
        current = '';
      }
      for (const char of word) {
        if (current.length + char.length > limit) {
          chunks.push(current.trim());
          current = '';
        }
        current += char;
      }
    }
  }
  chunks.push(current.trim());
  return chunks.filter((chunk) => /[\p{L}\p{N}]/u.test(chunk));
}
