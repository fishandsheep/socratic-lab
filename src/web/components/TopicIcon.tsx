import {
  Binary, Braces, Cable, Cloud, Cpu, Database, FileCode2, GitBranch, Globe,
  KeyRound, Lightbulb, MessageSquareText, Network, ShieldCheck, Sparkles,
  SquareFunction, Workflow, type LucideIcon,
} from 'lucide-react';
import type { VisualTone } from '../../shared/visual.js';

// Stable starter IDs take precedence over localized or generated text.
const subjects: [id: string | null, pattern: RegExp, icon: LucideIcon, color: VisualTone][] = [
  ['tls-certificates', /\b(tls|https|ssl)\b|证书|安全|security/i, ShieldCheck, 'emerald'],
  ['asymmetric-crypto', /加密|密码|签名|crypto|encrypt/i, KeyRound, 'amber'],
  [null, /\bai\b|机器学习|神经网络|neural networks?|大模型|语言模型|llm/i, Sparkles, 'violet'],
  ['tcp-handshake', /\b(tcp|udp|ip)\b|网络|network/i, Network, 'blue'],
  ['git-object-model', /\bgit\b|版本控制/i, GitBranch, 'rose'],
  ['btree-index', /sql|索引|数据库|database|redis/i, Database, 'violet'],
  ['linux-pipes-fds', /linux|shell|管道|进程/i, Cable, 'emerald'],
  ['python-closures', /python|闭包|closure/i, Braces, 'amber'],
  ['c-stack-heap', /内存|指针|cpu|memory|stack|heap/i, Cpu, 'blue'],
  [null, /容器|docker|云计算|kubernetes|cloud/i, Cloud, 'blue'],
  [null, /web|http|浏览器|前端|dns/i, Globe, 'emerald'],
  [null, /算法|数据结构|排序|algorithm/i, Workflow, 'rose'],
  [null, /数学|积分|概率|代数|math|calculus/i, SquareFunction, 'blue'],
  [null, /rust|所有权|java|编程|代码|typescript/i, FileCode2, 'amber'],
  [null, /编码|进制|binary|unicode/i, Binary, 'violet'],
];

export function TopicIcon({ id, label, compact = false }: {
  id?: string;
  label: string;
  compact?: boolean;
}) {
  const subject = subjects.find(([key]) => key === id)
    ?? subjects.find(([, pattern]) => pattern.test(label));
  const Icon = subject?.[2] ?? (compact ? MessageSquareText : Lightbulb);
  const color = subject?.[3] ?? (compact ? 'neutral' : 'amber');

  if (compact) {
    return <Icon aria-hidden className="size-4 shrink-0" style={{ color: `var(--vis-${color}-accent)` }} />;
  }
  return (
    <span
      aria-hidden
      className="topic-icon"
      style={{ color: `var(--vis-${color}-accent)`, backgroundColor: `var(--vis-${color}-badge-bg)` }}
    >
      <Icon size={19} strokeWidth={1.8} />
    </span>
  );
}
