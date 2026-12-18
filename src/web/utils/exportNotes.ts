import type { Locale, MessageRecord, SessionRecord } from '../../shared/types.js';
import { LEARNING_DEPTH_META, parseNextConceptsSpec } from '../../shared/socratic.js';
import { normalizeMarkdownFences } from '../streaming/markdownStabilizer.js';

function escapeTableCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function chooseFence(text: string): string {
  const matches = text.match(/`{3,}/g);
  if (!matches) return '```';
  const longest = Math.max(...matches.map((m) => m.length));
  return '`'.repeat(longest + 1);
}

function cleanMessageForExport(content: string, locale: Locale): string {
  const normalized = normalizeMarkdownFences(content);
  let out = normalized.replace(/```depth-picker\s*\n[\s\S]*?```/gi, '');
  out = out.replace(/```next-concepts\s*\n([\s\S]*?)```/gi, (_m, raw: string) => {
    const spec = parseNextConceptsSpec(raw, locale);
    if (!spec) return '';
    const title = locale === 'zh' ? '**推荐继续学习的关联概念：**' : '**Recommended Next Concepts:**';
    const items = spec.concepts.map(
      (c) => `- **${c.title}** (${c.tag})${c.reason ? ` — ${c.reason}` : ''}`,
    );
    return [title, ...items].join('\n');
  });
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

export function buildMarkdownExport(
  session: SessionRecord,
  messages: MessageRecord[],
  locale: Locale,
): string {
  const isZh = locale === 'zh';
  const depthLabel = session.learningDepth
    ? LEARNING_DEPTH_META[session.learningDepth]?.label[locale]
    : null;
  const lines: string[] = [
    `# ${session.title}`,
    '',
    `- **${isZh ? '本地 Agent' : 'Agent'}**: \`${session.agentId}\`${session.modelId ? ` (\`${session.modelId}\`)` : ''}`,
    `- **${isZh ? '教学模式' : 'Mode'}**: ${
      session.tutorMode === 'socratic'
        ? isZh
          ? '苏格拉底引导'
          : 'Socratic'
        : isZh
          ? '直接问答'
          : 'Direct'
    }`,
    ...(depthLabel && session.tutorMode === 'socratic'
      ? [`- **${isZh ? '理解深度' : 'Depth'}**: ${depthLabel}`]
      : []),
    `- **${isZh ? '导出时间' : 'Exported'}**: ${new Date().toISOString()}`,
    '',
  ];

  if (session.skillMap) {
    lines.push(
      `## ${isZh ? '技能掌握图谱' : 'Skill Map'} — ${session.skillMap.topic} (${session.skillMap.overallPercent}%)`,
      '',
      isZh ? '| 子技能 | 等级 | 备注 |' : '| Subskill | Level | Note |',
      '| --- | --- | --- |',
      ...session.skillMap.skills.map((s) => {
        const focusTag = isZh ? '当前重点' : 'Current Focus';
        const note = s.isFocus ? (s.note ? `${focusTag} · ${s.note}` : focusTag) : s.note ?? '';
        return `| ${escapeTableCell(s.name)} | ${s.level}/${s.maxLevel} | ${escapeTableCell(note)} |`;
      }),
      '',
    );
  }

  lines.push(isZh ? '## 学习对话记录' : '## Transcript', '');
  for (const msg of messages) {
    const roleLabel =
      msg.role === 'user'
        ? isZh
          ? '学习者'
          : 'Learner'
        : isZh
          ? '苏格拉底导师'
          : 'Socratic Tutor';
    lines.push(`### ${roleLabel}`, '');
    if (msg.terminalContext) {
      const fence = chooseFence(msg.terminalContext);
      lines.push(
        `<details><summary>${isZh ? '实践终端输出' : 'Practice Lab Terminal Output'}</summary>`,
        '',
        `${fence}text`,
        msg.terminalContext,
        fence,
        '',
        '</details>',
        '',
      );
    }
    lines.push(cleanMessageForExport(msg.content, locale), '');
  }

  return lines.join('\n');
}
