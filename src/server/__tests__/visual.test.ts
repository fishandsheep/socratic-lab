import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToReadableStream } from 'react-dom/server';
import {
  evalVisualCondition,
  evalVisualExpr,
  evalVisualNumber,
  formatVisualNumber,
  interpolateVisualText,
} from '../../shared/visualExpr.js';
import {
  extractStreamingVisualMeta,
  parseVisualSpec,
} from '../../shared/visual.js';
import {
  buildTutorSystemInstructions,
  SOCRATIC_QUICK_ACTIONS,
} from '../../shared/socratic.js';
import {
  normalizeMarkdownFences,
  stabilizeStreamingMarkdown,
} from '../../web/streaming/markdownStabilizer.js';
import { MarkdownMessage } from '../../web/components/MarkdownMessage.js';
import {
  computeEdgeCurve,
  computeGraphLayout,
} from '../../web/components/visual/graphLayout.js';

describe('Visual Concept Engine — Safe Expression Evaluator', () => {
  it('evaluates arithmetic precedence, right-associative power, logic, ternary, and math functions', () => {
    assert.equal(evalVisualNumber('2 + 3 * 4'), 14);
    assert.equal(evalVisualNumber('2 ^ 3 ^ 2'), 512);
    assert.equal(evalVisualNumber('1 / ((1 - p) + p / x)', { p: 0.75, x: 4 }), 1 / (0.25 + 0.75 / 4));
    assert.equal(evalVisualNumber('ceil(log(rows) / log(fanout))', { rows: 1000000, fanout: 100 }), 3);
    assert.equal(evalVisualNumber('clamp(x * 2, 0, 10)', { x: 8 }), 10);
    assert.equal(evalVisualExpr('loss ? "重传" : "正常"', { loss: true }), '重传');
    assert.equal(evalVisualExpr('loss ? "重传" : "正常"', { loss: false }), '正常');
    assert.equal(evalVisualCondition('cwnd >= ssthresh && !loss', { cwnd: 16, ssthresh: 16, loss: false }), true);
    assert.equal(evalVisualCondition('cwnd >= ssthresh && !loss', { cwnd: 16, ssthresh: 16, loss: true }), false);
  });

  it('interpolates {{expr}} templates and guards against division by zero or excessive nesting', () => {
    assert.equal(
      interpolateVisualText('cwnd={{cwnd}} MSS ({{round(cwnd * 1.46, 1)}} KB)', { cwnd: 10 }),
      'cwnd=10 MSS (14.6 KB)',
    );
    assert.equal(evalVisualNumber('1 / 0'), null);
    assert.equal(evalVisualExpr('('.repeat(60) + '1' + ')'.repeat(60)), null);
    assert.equal(formatVisualNumber(0.4567, 'pct'), '45.7%');
  });
});

describe('Visual Concept Engine — Tolerant DSL Parser', () => {
  it('parses graph, sequence, and chart specs cleanly', () => {
    const graphRes = parseVisualSpec(
      JSON.stringify({
        kind: 'graph',
        title: 'Git 三区流转',
        layout: 'lr',
        groups: [{ id: 'local', label: '本地仓库', tone: 'blue' }],
        nodes: [
          { id: 'wd', label: '工作区', slots: ['app.ts*'], group: 'local', tone: 'amber' },
          { id: 'idx', label: '暂存区', group: 'local', tone: 'emerald' },
          { id: 'repo', label: '.git 对象库', value: 'HEAD->C1', group: 'local', tone: 'blue' },
        ],
        edges: [
          { from: 'wd', to: 'idx', label: 'git add' },
          { from: 'idx', to: 'repo', label: 'git commit' },
        ],
        steps: [
          {
            title: '暂存修改',
            explain: '写入 blob 对象并更新 index',
            active: ['wd', 'idx', 'wd->idx'],
            packet: { from: 'wd', to: 'idx', label: 'blob 9f2a' },
            patch: { idx: { value: 'staged', slots: ['app.ts'] } },
          },
        ],
      }),
    );
    assert.equal(graphRes.ok, true);
    if (graphRes.ok && graphRes.spec.kind === 'graph') {
      assert.equal(graphRes.spec.nodes.length, 3);
      assert.equal(graphRes.spec.edges[0].id, 'wd->idx');
      assert.equal(graphRes.spec.steps[0].packets?.length, 1);
      assert.equal(graphRes.spec.steps[0].patch?.idx?.value, 'staged');
    }

    const seqRes = parseVisualSpec(
      JSON.stringify({
        kind: 'sequence',
        title: 'TCP 三次握手',
        params: [{ id: 'loss', label: '模拟丢包', value: false }],
        actors: [
          { id: 'c', label: 'Client', tone: 'blue' },
          { id: 's', label: 'Server', tone: 'emerald' },
        ],
        messages: [
          { from: 'c', to: 's', label: 'SYN', state: { c: 'SYN_SENT' } },
          { from: 's', to: 'c', label: 'SYN-ACK 丢失', style: 'lost', when: 'loss' },
          { from: 's', to: 'c', label: 'SYN-ACK', state: { s: 'SYN_RCVD' } },
        ],
      }),
    );
    assert.equal(seqRes.ok, true);
    if (seqRes.ok && seqRes.spec.kind === 'sequence') {
      assert.equal(seqRes.spec.params[0].type, 'toggle');
      assert.equal(seqRes.spec.messages[1].style, 'lost');
    }

    const chartRes = parseVisualSpec(
      JSON.stringify({
        kind: 'chart',
        title: 'Amdahl 定律加速比',
        chartType: 'line',
        params: [{ id: 'p', label: '可并行比例', min: 0.1, max: 0.99, step: 0.01, value: 0.8 }],
        x: { label: 'CPU 核心数', min: 1, max: 32 },
        series: [{ label: '加速比 S(N)', expr: '1 / ((1 - p) + p / x)', tone: 'blue' }],
        metrics: [{ label: '理论上限', expr: '1 / (1 - p)', fmt: '2f', unit: 'x' }],
      }),
    );
    assert.equal(chartRes.ok, true);
    if (chartRes.ok && chartRes.spec.kind === 'chart') {
      assert.equal(chartRes.spec.chartType, 'line');
      assert.equal(chartRes.spec.series.length, 1);
      assert.equal(chartRes.spec.metrics.length, 1);
    }
  });

  it('tolerates minor LLM JSON glitches (comments, trailing commas, aliases) and rejects invalid payloads gracefully', () => {
    const loose = `{
      // alias "type" & "links" plus trailing commas
      "type": "flow",
      "title": "缓存读取",
      "nodes": [
        {"id": "a", "label": "App"},
        {"id": "b", "label": "Redis"},
      ],
      "links": [
        {"source": "a", "target": "b", "label": "GET"},
      ],
    }`;
    const res = parseVisualSpec(loose);
    assert.equal(res.ok, true);
    if (res.ok && res.spec.kind === 'graph') {
      assert.equal(res.spec.nodes.length, 2);
      assert.equal(res.spec.edges.length, 1);
      assert.equal(res.spec.edges[0].from, 'a');
    }

    const bad = parseVisualSpec('{not valid json');
    assert.equal(bad.ok, false);

    const meta = extractStreamingVisualMeta('{"kind":"sequence","title":"TCP 握手演示","actors":[');
    assert.equal(meta.kind, 'sequence');
    assert.equal(meta.title, 'TCP 握手演示');
  });
});

describe('Visual Concept Engine — Graph Layout & Streaming Stabilization', () => {
  it('lays out cyclic graphs, grouped swimlanes, grid, and ring modes without NaN', () => {
    const nodes = [
      { id: 'a', label: 'A', group: 'g1' },
      { id: 'b', label: 'B', group: 'g1' },
      { id: 'c', label: 'C', group: 'g2' },
    ];
    const edges = [
      { id: 'a->b', from: 'a', to: 'b' },
      { id: 'b->c', from: 'b', to: 'c' },
      { id: 'c->a', from: 'c', to: 'a' },
      { id: 'a->a', from: 'a', to: 'a' },
    ];
    const groups = [
      { id: 'g1', label: 'Zone 1' },
      { id: 'g2', label: 'Zone 2' },
    ];

    for (const mode of ['lr', 'tb', 'grid', 'ring'] as const) {
      const layout = computeGraphLayout(nodes, edges, groups, mode);
      assert.ok(Number.isFinite(layout.width) && layout.width > 0);
      assert.ok(Number.isFinite(layout.height) && layout.height > 0);
      for (const n of nodes) {
        const box = layout.boxes[n.id];
        assert.ok(box && Number.isFinite(box.x) && Number.isFinite(box.y));
      }
      assert.equal(layout.groups.length, 2);
      const selfLoop = computeEdgeCurve(edges[3], layout.boxes, false, 0);
      assert.ok(selfLoop && selfLoop.d.startsWith('M '));
    }
  });

  it('replaces unclosed visual fences with visual-loading placeholder and reveals full visual block on close', () => {
    const partial = '看这张图：\n```visual\n{"kind":"graph","title":"B-Tree 分裂","nodes":[';
    const stabilizedPartial = stabilizeStreamingMarkdown(partial);
    assert.ok(stabilizedPartial.includes('```visual-loading'));
    assert.ok(stabilizedPartial.includes('B-Tree 分裂'));
    assert.ok(!stabilizedPartial.includes('"nodes":['));

    const complete = '看这张图：\n```visual\n{"kind":"graph","title":"B-Tree 分裂","nodes":[{"id":"r","label":"Root"}]}\n```\n你发现了什么？';
    const stabilizedComplete = stabilizeStreamingMarkdown(complete);
    assert.ok(stabilizedComplete.includes('```visual\n{"kind":"graph"'));
    assert.ok(!stabilizedComplete.includes('visual-loading'));
    assert.ok(stabilizedComplete.includes('你发现了什么？'));
  });

  it('exposes visual protocol instructions in both languages and visualize quick action', () => {
    assert.ok(buildTutorSystemInstructions('socratic', 'zh').includes('```visual'));
    assert.ok(buildTutorSystemInstructions('socratic', 'en').includes('```visual'));
    assert.ok(SOCRATIC_QUICK_ACTIONS.some((a) => a.id === 'visualize'));
  });

  it('repairs stray extra closing braces and missing trailing delimiters in visual JSON', () => {
    // Exact unbalanced-brace glitch captured from a Python object-model history message (`}}}]}`)
    const strayBraceJson =
      '{"kind":"graph","title":"赋值即贴标签：名字 → 对象","layout":"tb","nodes":[{"id":"a","label":"名字 a"},{"id":"b","label":"名字 b"},{"id":"lst","label":"list 对象","value":"[1, 2, 3]"}],"edges":[{"from":"a","to":"lst","label":"引用"},{"from":"b","to":"lst","label":"引用"}],"steps":[{"title":"④ print(a)","explain":"读取同一对象","active":["a","lst"],"patch":{"a":{"sub":"打印 [1, 2, 3, 4]"}},"packet":{"from":"lst","to":"a","label":"读取"}}}]}';

    const res = parseVisualSpec(strayBraceJson);
    assert.equal(res.ok, true);
    if (res.ok && res.spec.kind === 'graph') {
      assert.equal(res.spec.title, '赋值即贴标签：名字 → 对象');
      assert.equal(res.spec.nodes.length, 3);
      assert.equal(res.spec.steps.length, 1);
      assert.equal(res.spec.steps[0].packets?.[0]?.label, '读取');
      assert.equal(res.spec.steps[0].patch?.a?.sub, '打印 [1, 2, 3, 4]');
    }

    // Missing trailing container close
    const truncatedTail =
      '{"kind":"graph","title":"Missing Close","nodes":[{"id":"a","label":"A"}]';
    const res2 = parseVisualSpec(truncatedTail);
    assert.equal(res2.ok, true);

    // Genuinely broken payloads must still fail cleanly
    assert.equal(parseVisualSpec('{not valid json').ok, false);
    assert.equal(parseVisualSpec('[]').ok, false);
  });

  it('normalizes inline-glued visual fences without breaking inline prose mentions', () => {
    const glued =
      '重点观察第 3 步 `b.append(4)` 到底改了什么：```visual\n{"kind":"graph","title":"赋值即贴标签","nodes":[{"id":"a","label":"a"}]}\n```现在趁热打铁，继续追问。';

    const normalized = normalizeMarkdownFences(glued);
    assert.ok(normalized.includes('到底改了什么：\n\n```visual\n'));
    assert.ok(normalized.includes('\n```\n\n现在趁热打铁，继续追问。'));

    // Streaming partial glued visual block should hide raw JSON behind visual-loading
    const gluedPartial = '重点观察：```visual\n{"kind":"graph","title":"赋值即贴标签","nodes":[';
    const stabilizedPartial = stabilizeStreamingMarkdown(gluedPartial);
    assert.ok(stabilizedPartial.includes('```visual-loading'));
    assert.ok(stabilizedPartial.includes('赋值即贴标签'));
    assert.ok(!stabilizedPartial.includes('"nodes":['));

    // Prose mention of ```visual must NOT be turned into a fenced block
    const proseMention =
      '请用一张紧凑的 ```visual 交互图直观演示我们当前讨论的概念（支持点击、步骤播放或参数调节）。';
    assert.equal(normalizeMarkdownFences(proseMention), proseMention);

    // Inline code mention must NOT be split
    const inlineCodeMention = '请用 ` ```visual ` 语法包裹图表，\n不要忘记换行。';
    assert.equal(normalizeMarkdownFences(inlineCodeMention), inlineCodeMention);

    // Nested fence inside a markdown code block must remain untouched
    const nestedMd = '````markdown\n```visual\n{"kind":"graph"}\n```\n````';
    assert.equal(normalizeMarkdownFences(nestedMd), nestedMd);
  });

  it('renders MarkdownMessage end-to-end when a historical visual block has glued fences and a stray brace', async () => {
    const brokenHistoryMsg =
      '好，用一个可交互的图来演示 **名字 → 对象** 的绑定关系。重点观察第 3 步 `b.append(4)` 到底改了什么：```visual\n{"kind":"graph","title":"赋值即贴标签：名字 → 对象","subtitle":"b = a 复制的是引用，不是列表本身","layout":"tb","nodes":[{"id":"a","label":"名字 a","tone":"blue"},{"id":"b","label":"名字 b","tone":"violet"},{"id":"lst","label":"list 对象","value":"[1, 2, 3]","slots":["[1, 2, 3]"],"tone":"emerald"}],"edges":[{"from":"a","to":"lst","label":"引用"},{"from":"b","to":"lst","label":"引用"}],"steps":[{"title":"④ print(a)","explain":"读取同一对象","active":["a","lst"],"patch":{"a":{"sub":"打印 [1, 2, 3, 4]"}},"packet":{"from":"lst","to":"a","label":"读取"}}}]}' +
      '\n```现在趁热打铁，**追问**：\n\n```bash\npython3 -c "print(1)"\n```';

    const stream = await renderToReadableStream(
      React.createElement(MarkdownMessage, {
        locale: 'zh',
        content: brokenHistoryMsg,
        streaming: false,
      }),
    );
    await stream.allReady;
    const html = await new Response(stream).text();

    assert.ok(html.includes('关系 / 状态图'), 'Expected VisualDiagramCard graph badge to render');
    assert.ok(html.includes('赋值即贴标签：名字 → 对象'), 'Expected diagram title to render');
    assert.ok(!html.includes('```visual'), 'Raw ```visual fence must not leak into rendered prose');
    assert.ok(!html.includes('交互图协议解析失败'), 'Diagram must not fall back to parse error card');
    assert.ok(html.includes('现在趁热打铁'), 'Follow-up prose after closing fence must remain visible');
    assert.ok(html.includes('python3'), 'Follow-up bash block must still render');
  });
});

it('repairs a misplaced closing quote on a visual label without changing literal text', () => {
  const result = parseVisualSpec('{"kind":"sequence","actors":[{"id":"a","label":"Client"},{"id":"b","label:".com TLD","sub":"root"}],"messages":[{"from":"a","to":"b","label":"lookup"}]}');
  assert.ok(result.ok && result.spec.kind === 'sequence');
  assert.equal(result.spec.actors[1].label, '.com TLD');
  assert.equal(result.spec.actors[1].sub, 'root');
  const valid = parseVisualSpec('{"kind":"sequence","actors":[{"id":"a","label":"label:"},"b"],"messages":[{"from":"a","to":"b","label":"lookup"}]}');
  assert.ok(valid.ok && valid.spec.kind === 'sequence');
  assert.equal(valid.spec.actors[0].label, 'label:');
});
