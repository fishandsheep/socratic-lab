import {
  Braces, Cable, Cpu, Database, GitBranch, KeyRound, Lightbulb, Network, ShieldCheck,
  type LucideIcon,
} from 'lucide-react';

const topics = new Map<string, [LucideIcon, string]>([
  ['tls-certificates', [ShieldCheck, 'emerald']],
  ['asymmetric-crypto', [KeyRound, 'amber']],
  ['tcp-handshake', [Network, 'blue']],
  ['git-object-model', [GitBranch, 'rose']],
  ['btree-index', [Database, 'violet']],
  ['linux-pipes-fds', [Cable, 'emerald']],
  ['python-closures', [Braces, 'amber']],
  ['c-stack-heap', [Cpu, 'blue']],
]);

export function TopicIcon({ id }: { id: string }) {
  const [Icon, color] = topics.get(id) ?? [Lightbulb, 'amber'];
  return (
    <span
      aria-hidden
      style={{ color: `var(--vis-${color}-accent)`, backgroundColor: `var(--vis-${color}-badge-bg)` }}
      className="grid size-7 shrink-0 place-items-center rounded-lg"
    >
      <Icon className="size-4" />
    </span>
  );
}
