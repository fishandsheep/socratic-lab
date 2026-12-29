import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PacedBuffer, segmentUnits } from '../../web/streaming/units.js';
import { stabilizeStreamingMarkdown } from '../../web/streaming/markdownStabilizer.js';

describe('Streaming text engine (Section 2, 6, 9 checks)', () => {
  it('segments CJK word-mode by character with closing punctuation kept together', () => {
    const units = segmentUnits('你好，世界！hello world', 'word', true);
    const texts = units.map((u) => u.text);
    assert.deepEqual(texts, ['你', '好，', '世', '界！', 'hello ', 'world']);
  });

  it('holds incomplete phrases until their delimiter arrives, then reveals as one', () => {
    const partial = segmentUnits('First phrase, second unfinished', 'phrase', false);
    assert.equal(partial.length, 2);
    assert.equal(partial[0].text, 'First phrase, ');
    assert.equal(partial[0].complete, true);
    assert.equal(partial[1].text, 'second unfinished');
    assert.equal(partial[1].complete, false);

    const buf = new PacedBuffer('phrase', 110);
    buf.update('First phrase, second unfinished', false);
    let last = buf.step(0.5);
    // Only the complete phrase may appear; nothing of the unfinished second phrase!
    assert.equal(last.revealedText, 'First phrase, ');

    // Once stream finishes, the second phrase reveals in full
    buf.update('First phrase, second unfinished', true);
    for (let i = 0; i < 20; i++) {
      last = buf.step(1 / 60);
    }
    assert.equal(last.revealedText, 'First phrase, second unfinished');
    assert.equal(last.settled, true);
  });

  it('paces uneven stream bursts smoothly and finishes within 0.3s after stream end', () => {
    const buf = new PacedBuffer('letter', 110);
    const full = 'A'.repeat(180);

    // Feed an uneven burst: 60 chars at t=0, pause, 120 chars at t=0.4s, end at t=0.6s
    buf.update(full.slice(0, 60), false);
    for (let f = 0; f < 24; f++) {
      buf.step(1 / 60);
    }
    const mid = buf.step(1 / 60);
    assert.ok(mid.revealedChars > 10 && mid.revealedChars < 60, `Expected buffered pace, got ${mid.revealedChars}`);

    buf.update(full, true);
    let elapsedAfterDone = 0;
    let settledAt = -1;
    for (let f = 0; f < 30; f++) {
      const res = buf.step(1 / 60, 7);
      elapsedAfterDone += 1 / 60;
      if (res.settled) {
        settledAt = elapsedAfterDone;
        break;
      }
    }
    assert.ok(settledAt > 0 && settledAt <= 0.38, `Expected drain near ~0.3s, got ${settledAt}s`);
  });

  it('stabilizes in-progress Markdown: inline markers, fenced code blocks, and tables', () => {
    // 1. Auto-close unclosed bold, italic, and inline code
    assert.equal(stabilizeStreamingMarkdown('Hello **bol'), 'Hello **bol**');
    assert.equal(stabilizeStreamingMarkdown('Run `git sta'), 'Run `git sta`');
    assert.equal(stabilizeStreamingMarkdown('Check *ital'), 'Check *ital*');
    // Hide dangling half-written markers
    assert.equal(stabilizeStreamingMarkdown('Hello **'), 'Hello ');
    assert.equal(stabilizeStreamingMarkdown('Hello `'), 'Hello ');

    // 2. Hide code fence until its first complete line arrives
    assert.equal(stabilizeStreamingMarkdown('Intro\n```bash'), 'Intro');
    assert.equal(stabilizeStreamingMarkdown('Intro\n```bash\npartial_line'), 'Intro');
    assert.equal(
      stabilizeStreamingMarkdown('Intro\n```bash\necho hi\n'),
      'Intro\n```bash\necho hi\n\n```',
    );

    // 3. Hide table until header + separator row are complete
    assert.equal(stabilizeStreamingMarkdown('Intro\n| Col A | Col B |'), 'Intro');
    assert.equal(
      stabilizeStreamingMarkdown('Intro\n| Col A | Col B |\n| --- |'),
      'Intro',
    );
    const completeHeader = 'Intro\n| Col A | Col B |\n| --- | --- |\n| 1 | 2 |';
    assert.equal(stabilizeStreamingMarkdown(completeHeader), completeHeader);

    // 4. Hide internal ```lab-setup fences while streaming so raw JSON never flashes
    assert.equal(
      stabilizeStreamingMarkdown('Setup:\n```lab-setup\n{"packages":["git"]}\n```\nReady!'),
      'Setup:\nReady!',
    );
    assert.equal(
      stabilizeStreamingMarkdown('Setup:\n```lab-setup\n{"packages":["gi'),
      'Setup:',
    );

    // 5. Replace unclosed depth-picker / next-concepts fences with loading skeletons and normalize glued fences
    assert.equal(
      stabilizeStreamingMarkdown('概览\n```depth-picker\n{"concept":"TLS'),
      '概览\n```depth-picker-loading\n{}\n```',
    );
    assert.equal(
      stabilizeStreamingMarkdown('总结\n```next-concepts\n{"concepts":[{"title":"A'),
      '总结\n```next-concepts-loading\n{}\n```',
    );
    const closedDepth = stabilizeStreamingMarkdown(
      '概览：```depth-picker {"concept":"TLS"}\n```请选择',
    );
    assert.ok(closedDepth.includes('```depth-picker\n{"concept":"TLS"}\n```'));
    assert.ok(closedDepth.includes('请选择'));
  });
});

it('reveals a single large prose batch progressively without waiting for another delta', () => {
  const buf = new PacedBuffer('word', 110);
  buf.update('字'.repeat(500), true);
  assert.ok(buf.step(1 / 60).revealedChars > 0);
  for (let i = 1; i < 24; i++) buf.step(1 / 60);
  assert.ok(buf.step(1 / 60).revealedChars < 500);
  for (let i = 0; i < 70; i++) buf.step(1 / 60);
  assert.ok(buf.step(1 / 60).settled);
});
