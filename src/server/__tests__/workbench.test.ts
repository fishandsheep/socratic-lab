import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  clampSplitRatio,
  getNextActivePaneId,
  listPaneIds,
  MAX_SPLIT_RATIO,
  MIN_SPLIT_RATIO,
  removePaneNode,
  splitPaneNode,
  updateSplitRatio,
  type TerminalLayoutNode,
} from '../../web/utils/terminalLayout.js';
import { parseSkillMapCodeBlock } from '../../shared/socratic.js';
import { MarkdownMessage } from '../../web/components/MarkdownMessage.js';

describe('Practice Lab tmux-style split layout', () => {
  it('splits vertically by default, supports nested splits, clamps ratios, and collapses cleanly on close', () => {
    let tree: TerminalLayoutNode = { type: 'pane', id: 'pane-1' };
    assert.deepEqual(listPaneIds(tree), ['pane-1']);

    // First split: top / bottom (vertical)
    tree = splitPaneNode(tree, 'pane-1', 'pane-2', 'vertical', 'split-1');
    assert.equal(tree.type, 'split');
    assert.equal(tree.direction, 'vertical');
    assert.equal(tree.ratio, 0.5);
    assert.deepEqual(listPaneIds(tree), ['pane-1', 'pane-2']);

    // Nested split on pane-2: left / right (horizontal)
    tree = splitPaneNode(tree, 'pane-2', 'pane-3', 'horizontal', 'split-2');
    assert.deepEqual(listPaneIds(tree), ['pane-1', 'pane-2', 'pane-3']);

    // Ratio clamping
    tree = updateSplitRatio(tree, 'split-1', 0.99);
    assert.equal(tree.type, 'split');
    assert.equal(tree.ratio, MAX_SPLIT_RATIO);

    tree = updateSplitRatio(tree, 'split-2', 0.01);
    assert.equal(tree.type, 'split');
    assert.equal(tree.second.type, 'split');
    assert.equal(tree.second.ratio, MIN_SPLIT_RATIO);
    assert.equal(clampSplitRatio(Number.NaN), 0.5);

    // Next active pane falls back to adjacent pane before removing
    assert.equal(getNextActivePaneId(tree, 'pane-3'), 'pane-2');
    assert.equal(getNextActivePaneId(tree, 'pane-2'), 'pane-1');

    // Removing pane-3 collapses split-2 directly back to pane-2
    const afterClose3 = removePaneNode(tree, 'pane-3');
    assert.ok(afterClose3 && afterClose3.type === 'split');
    assert.deepEqual(listPaneIds(afterClose3), ['pane-1', 'pane-2']);
    assert.equal(afterClose3.second.type, 'pane');
    assert.equal(afterClose3.second.id, 'pane-2');

    // Removing pane-2 collapses split-1 back to single primary pane-1
    const afterClose2 = removePaneNode(afterClose3, 'pane-2');
    assert.deepEqual(afterClose2, { type: 'pane', id: 'pane-1' });
  });
});

describe('Skill progress card & Markdown overflow protection', () => {
  it('recognizes CJK/English ASCII skill progress blocks and ignores ordinary text blocks', () => {
    const asciiProgress = [
      'Topic: TLS 证书链与 CA 信任                  overall: ██████░░░░ 58%',
      '-----------------------------------------------------------------',
      '公钥与数字签名基础      [████████░░]  4/5  * 已独立掌握',
      '证书链验证流程          [██████░░░░]  3/5  <- 当前重点',
      '根 CA 信任锚与吊销机制   [██░░░░░░░░]  1/5',
      '-----------------------------------------------------------------',
    ].join('\n');

    const parsed = parseSkillMapCodeBlock(asciiProgress, 'zh');
    assert.ok(parsed);
    assert.equal(parsed.topic, 'TLS 证书链与 CA 信任');
    assert.equal(parsed.overallPercent, 58);
    assert.equal(parsed.skills.length, 3);
    assert.equal(parsed.skills[0].level, 4);
    assert.equal(parsed.skills[1].isFocus, true);
    assert.equal(parsed.skills[2].level, 1);

    // Alternative Unicode square bar glyphs without brackets
    const altProgress = [
      '主题：TCP 三次握手   总进度：60%',
      'SYN/ACK 序列号同步 ■■■■□ 4/5',
      '半连接队列与重传   ■■□□□ 2/5 ← 当前重点',
    ].join('\n');
    const parsedAlt = parseSkillMapCodeBlock(altProgress, 'zh');
    assert.ok(parsedAlt);
    assert.equal(parsedAlt.skills.length, 2);
    assert.equal(parsedAlt.skills[1].isFocus, true);

    // Ordinary text output must NOT be misclassified as a skill map
    const plainText = [
      'GET /index.html HTTP/1.1',
      'Host: example.com',
      'User-Agent: curl/8.5.0',
      'Accept: */*',
    ].join('\n');
    assert.equal(parseSkillMapCodeBlock(plainText, 'zh'), null);
  });

  it('renders skill progress blocks as aligned SkillProgressCard without raw pre or copy button, and wraps Markdown tables in overflow-x-auto', () => {
    const md = [
      '下面是你目前的掌握进度：',
      '',
      '```text',
      'Topic: TCP 三次握手   overall: ██████░░░░ 60%',
      '-----------------------------------------------------------------',
      '序列号与确认号机制    [████████░░] 4/5 * 已独立掌握',
      '半连接队列与超时重传  [████░░░░░░] 2/5 <- 当前重点',
      '-----------------------------------------------------------------',
      '```',
      '',
      '| 阶段 | 客户端状态 | 服务端状态 | 关键标志位 |',
      '| --- | --- | --- | --- |',
      '| 第 1 次 | SYN_SENT | LISTEN | SYN |',
      '| 第 2 次 | SYN_SENT | SYN_RCVD | SYN+ACK |',
    ].join('\n');

    const html = renderToStaticMarkup(
      React.createElement(MarkdownMessage, { locale: 'zh', content: md }),
    );

    // SkillProgressCard rendered cleanly without falling back to raw <pre> or copy button
    assert.ok(html.includes('TCP 三次握手'));
    assert.ok(html.includes('60%'));
    assert.ok(html.includes('4/5'));
    assert.ok(html.includes('2/5'));
    assert.ok(html.includes('当前重点'));
    assert.ok(!html.includes('<pre>'));
    assert.ok(!html.includes('复制'));

    // Markdown table wrapped inside overflow-x-auto container
    assert.ok(html.includes('overflow-x-auto'));
    assert.ok(html.includes('<table'));
    assert.ok(html.includes('SYN+ACK'));
  });
});
