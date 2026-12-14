import { useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import { Check, Copy, Play } from 'lucide-react';
import type { Locale } from '../../shared/types.js';
import { MESSAGES } from '../i18n.js';

interface MarkdownMessageProps {
  locale: Locale;
  content: string;
  onRunInTerminal?: (command: string) => void;
}

const RUNNABLE_LANGS = new Set([
  'sh',
  'bash',
  'shell',
  'zsh',
  'console',
  'ash',
]);

function extractPlainText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractPlainText).join('');
  }
  if (node && typeof node === 'object' && 'props' in node) {
    const props = (node as { props?: { children?: ReactNode } }).props;
    return extractPlainText(props?.children);
  }
  return '';
}

function CodeBlock({
  locale,
  className,
  children,
  onRunInTerminal,
}: {
  locale: Locale;
  className?: string;
  children: ReactNode;
  onRunInTerminal?: (command: string) => void;
}) {
  const t = MESSAGES[locale];
  const [copied, setCopied] = useState(false);
  const langMatch = /language-([\w-]+)/.exec(className || '');
  const lang = (langMatch?.[1] || '').toLowerCase();
  const rawCode = extractPlainText(children).replace(/\n$/, '');
  const isRunnable = Boolean(onRunInTerminal) && RUNNABLE_LANGS.has(lang);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(rawCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be unavailable in insecure context
    }
  }

  return (
    <div className="my-2.5 overflow-hidden rounded-xl border border-zinc-800 bg-[#111114]">
      <div className="flex items-center justify-between border-b border-zinc-800/80 bg-zinc-900/80 px-3 py-1.5 text-[11px] text-zinc-400">
        <span className="font-mono uppercase tracking-wider text-zinc-500">
          {lang || 'text'}
        </span>
        <div className="flex items-center gap-1.5">
          {isRunnable && onRunInTerminal && (
            <button
              type="button"
              onClick={() => onRunInTerminal(rawCode)}
              className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-500/20"
              title={t.runInLab}
            >
              <Play className="h-3 w-3" />
              {t.runInLab}
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-md border border-zinc-700/70 bg-zinc-800/70 px-2 py-0.5 text-[11px] text-zinc-300 transition hover:bg-zinc-700"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
            {copied ? t.copied : t.copy}
          </button>
        </div>
      </div>
      <pre>
        <code className={className}>{children}</code>
      </pre>
    </div>
  );
}

export function MarkdownMessage({ locale, content, onRunInTerminal }: MarkdownMessageProps) {
  return (
    <div className="socratic-md break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        components={{
          pre({ children }) {
            return <>{children}</>;
          },
          code({ className, children, ...props }) {
            const isBlock = Boolean(className) || String(children).includes('\n');
            if (!isBlock) {
              return (
                <code className={className} {...props}>
                  {children}
                </code>
              );
            }
            return (
              <CodeBlock
                locale={locale}
                className={className}
                onRunInTerminal={onRunInTerminal}
              >
                {children}
              </CodeBlock>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
