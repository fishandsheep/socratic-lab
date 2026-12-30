import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ApprovalCard } from '../../web/components/ApprovalCard.js';
import { MarkdownMessage } from '../../web/components/MarkdownMessage.js';

test('approval cards retain the full provider decision set and do not offer Run', () => {
  const html = renderToStaticMarkup(createElement(ApprovalCard, {
    locale: 'zh',
    approval: {
      approvalId: 'request', sessionId: 'session', agentId: 'codex', createdAt: 1,
      title: '请求运行命令', command: 'echo example',
      options: [
        { id: 'one', kind: 'allow_once', label: '本次允许' },
        { id: 'all', kind: 'allow_always', label: '始终允许' },
        { id: 'no', kind: 'deny', label: '拒绝' },
      ],
    },
    onDecision: async () => {},
  }));

  assert.match(html, /本次允许/);
  assert.match(html, /始终允许/);
  assert.match(html, /拒绝/);
  assert.match(html, /example/);
  assert.doesNotMatch(html, /在终端运行/);
});

test('code actions retain shell execution, wrapping and localized copy', () => {
  const markdown = (language: string) => renderToStaticMarkup(createElement(MarkdownMessage, {
    locale: 'zh',
    content: ['```' + language, 'echo example', '```'].join('\n'),
    onRunInTerminal: () => {},
  }));

  const shell = markdown('sh');
  assert.match(shell, /在终端运行/);
  assert.match(shell, /aria-label="自动换行"/);
  assert.match(shell, /aria-label="复制代码"/);
  assert.doesNotMatch(markdown('text'), /在终端运行/);
});
