import test from 'node:test';
import assert from 'node:assert/strict';
import { speechRoutes } from '../tts.js';
import { speechChunks } from '../../web/utils/speechText.js';

test('speech excludes fenced diagrams, URLs and Markdown markup', () => {
  const text = '# 标题\n```mermaid\nA --> B\n```\n**你好** [链接](https://example.org)';
  assert.equal(speechChunks(text).join(' ').replace(/\s+/g, ' '), '标题 你好 链接');
  assert.deepEqual(speechChunks('~~~js\nfoo()\n~~~'), []);
});

test('long speech chunks fit the endpoint without losing words or splitting surrogate pairs', () => {
  for (const text of ['你好🍉'.repeat(100), 'hello '.repeat(120)]) {
    const chunks = speechChunks(text);
    assert.ok(chunks.length > 1);
    assert.ok(chunks.every(part => part.length <= 240 && Buffer.from(part).toString() === part));
    assert.equal(chunks.join('').replaceAll(' ', ''), text.replaceAll(' ', ''));
  }
});

test('speech validates input and sends uncached audio with the matching language', async () => {
  const languages: string[] = [];
  const app = speechRoutes(async (_, options) => {
    languages.push(options.language);
    return new Uint8Array([1, 2]);
  });
  const send = (text: unknown) => app.request('/', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }),
  });
  for (const text of [null, ' ', 1, 'x'.repeat(241), '\0']) {
    assert.equal((await send(text)).status, 400);
  }
  for (const text of ['中文', 'English']) {
    const res = await send(text);
    assert.equal(res.headers.get('content-type'), 'audio/wav');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.deepEqual([...new Uint8Array(await res.arrayBuffer())], [1, 2]);
  }
  assert.deepEqual(languages, ['zh', 'en']);
});
