import {
  Children,
  cloneElement,
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import go from 'highlight.js/lib/languages/go';
import ini from 'highlight.js/lib/languages/ini';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdown from 'highlight.js/lib/languages/markdown';
import python from 'highlight.js/lib/languages/python';
import rust from 'highlight.js/lib/languages/rust';
import shell from 'highlight.js/lib/languages/shell';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import { Check, Copy, Play } from 'lucide-react';
import type { Locale } from '../../shared/types.js';
import { MESSAGES } from '../i18n.js';
import { BLUR_IN_CONFIG, SURFACE_UNITS } from '../streaming/config.js';
import { stabilizeStreamingMarkdown } from '../streaming/markdownStabilizer.js';
import { prefersReducedMotion, subscribeFrame } from '../streaming/rafHub.js';
import { StreamText } from '../streaming/StreamText.js';
import { PacedBuffer } from '../streaming/units.js';

const HIGHLIGHT_LANGUAGES = {
  bash,
  sh: bash,
  zsh: bash,
  shell,
  c,
  cpp,
  css,
  diff,
  dockerfile,
  go,
  ini,
  toml: ini,
  javascript,
  js: javascript,
  json,
  markdown,
  md: markdown,
  python,
  py: python,
  rust,
  rs: rust,
  sql,
  typescript,
  ts: typescript,
  xml,
  html: xml,
  yaml,
  yml: yaml,
};

const REMARK_PLUGINS = [remarkGfm];
const REHYPE_PLUGINS = [
  [rehypeHighlight, { languages: HIGHLIGHT_LANGUAGES, ignoreMissing: true }] as [
    typeof rehypeHighlight,
    { languages: typeof HIGHLIGHT_LANGUAGES; ignoreMissing: boolean },
  ],
];

interface MarkdownMessageProps {
  locale: Locale;
  content: string;
  onRunInTerminal?: (command: string) => void;
  streaming?: boolean;
  isDone?: boolean;
  replayKey?: number | string;
  onSettled?: () => void;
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
  streamingCode,
  codeDone,
  codeBaseOffset,
  codeBirthMap,
  replayKey,
}: {
  locale: Locale;
  className?: string;
  children: ReactNode;
  onRunInTerminal?: (command: string) => void;
  streamingCode?: boolean;
  codeDone?: boolean;
  codeBaseOffset?: number;
  codeBirthMap?: Map<number, number>;
  replayKey?: number | string;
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
    <div className="my-2.5 overflow-hidden rounded-xl border border-zinc-800/80 bg-[#0d0d11]">
      <div className="flex items-center justify-between border-b border-zinc-800/70 bg-zinc-900/50 px-3 py-1.5 text-[11px] text-zinc-400">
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
            className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-200"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
            {copied ? t.copied : t.copy}
          </button>
        </div>
      </div>
      <pre>
        {streamingCode ? (
          <code className={`${className ?? ''} text-zinc-200`}>
            <StreamText
              text={rawCode}
              isDone={Boolean(codeDone)}
              unit={SURFACE_UNITS.codeBlock}
              externallyPaced
              baseOffset={codeBaseOffset ?? 0}
              birthMap={codeBirthMap}
              replayKey={replayKey}
            />
          </code>
        ) : (
          <code className={className}>{children}</code>
        )}
      </pre>
    </div>
  );
}

interface MarkdownRenderContextValue {
  locale: Locale;
  onRunInTerminal?: (command: string) => void;
  streaming: boolean;
  isDone: boolean;
  birthMap: Map<number, number>;
  codeBirthMap: Map<number, number>;
  replayKey: number | string;
  cursor: { offset: number; codeBlocks: number };
}

const MarkdownRenderContext = createContext<MarkdownRenderContextValue | null>(null);

function wrapTextNodes(children: ReactNode, ctx: MarkdownRenderContextValue): ReactNode {
  return Children.map(children, (child) => {
    if (typeof child === 'string') {
      const startOffset = ctx.cursor.offset;
      const len = Array.from(child).length;
      ctx.cursor.offset += len;
      if (!child) return child;
      return (
        <StreamText
          key={`st-${startOffset}`}
          text={child}
          isDone={ctx.isDone}
          unit={SURFACE_UNITS.tutorProse}
          externallyPaced
          baseOffset={startOffset}
          birthMap={ctx.birthMap}
          replayKey={ctx.replayKey}
        />
      );
    }
    if (isValidElement<{ children?: ReactNode }>(child) && child.props?.children !== undefined) {
      if (child.type === 'pre' || child.type === CodeBlock || child.type === 'code') {
        return child;
      }
      return cloneElement(child, undefined, wrapTextNodes(child.props.children, ctx));
    }
    return child;
  });
}

// Stable module-level components prevent React from unmounting/remounting DOM on streaming renders
function MdParagraph({ children }: ComponentPropsWithoutRef<'p'>) {
  const ctx = useContext(MarkdownRenderContext);
  return <p>{ctx?.streaming ? wrapTextNodes(children, ctx) : children}</p>;
}
function MdListItem({ children }: ComponentPropsWithoutRef<'li'>) {
  const ctx = useContext(MarkdownRenderContext);
  return <li>{ctx?.streaming ? wrapTextNodes(children, ctx) : children}</li>;
}
function MdH1({ children }: ComponentPropsWithoutRef<'h1'>) {
  const ctx = useContext(MarkdownRenderContext);
  return <h1>{ctx?.streaming ? wrapTextNodes(children, ctx) : children}</h1>;
}
function MdH2({ children }: ComponentPropsWithoutRef<'h2'>) {
  const ctx = useContext(MarkdownRenderContext);
  return <h2>{ctx?.streaming ? wrapTextNodes(children, ctx) : children}</h2>;
}
function MdH3({ children }: ComponentPropsWithoutRef<'h3'>) {
  const ctx = useContext(MarkdownRenderContext);
  return <h3>{ctx?.streaming ? wrapTextNodes(children, ctx) : children}</h3>;
}
function MdBlockquote({ children }: ComponentPropsWithoutRef<'blockquote'>) {
  const ctx = useContext(MarkdownRenderContext);
  return <blockquote>{ctx?.streaming ? wrapTextNodes(children, ctx) : children}</blockquote>;
}
function MdTd({ children }: ComponentPropsWithoutRef<'td'>) {
  const ctx = useContext(MarkdownRenderContext);
  return <td>{ctx?.streaming ? wrapTextNodes(children, ctx) : children}</td>;
}
function MdTh({ children }: ComponentPropsWithoutRef<'th'>) {
  const ctx = useContext(MarkdownRenderContext);
  return <th>{ctx?.streaming ? wrapTextNodes(children, ctx) : children}</th>;
}
function MdPre({ children }: ComponentPropsWithoutRef<'pre'>) {
  return <>{children}</>;
}
function MdCode({ className, children, ...props }: ComponentPropsWithoutRef<'code'>) {
  const ctx = useContext(MarkdownRenderContext);
  const isBlock = Boolean(className) || String(children).includes('\n');
  if (!isBlock) {
    return (
      <code className={className} {...props}>
        {children}
      </code>
    );
  }
  const locale = ctx?.locale ?? 'zh';
  const codeIdx = ctx ? ctx.cursor.codeBlocks++ : 0;
  return (
    <CodeBlock
      className={className}
      locale={locale}
      onRunInTerminal={ctx?.onRunInTerminal}
      streamingCode={Boolean(ctx?.streaming && !ctx.isDone)}
      codeDone={Boolean(ctx?.isDone)}
      codeBaseOffset={100_000 + codeIdx * 50_000}
      codeBirthMap={ctx?.codeBirthMap}
      replayKey={ctx?.replayKey}
    >
      {children}
    </CodeBlock>
  );
}

const STABLE_MD_COMPONENTS: Components = {
  p: MdParagraph,
  li: MdListItem,
  h1: MdH1,
  h2: MdH2,
  h3: MdH3,
  blockquote: MdBlockquote,
  td: MdTd,
  th: MdTh,
  pre: MdPre,
  code: MdCode,
};

function SettledMarkdown({
  locale,
  content,
  onRunInTerminal,
}: {
  locale: Locale;
  content: string;
  onRunInTerminal?: (command: string) => void;
}) {
  const birthMapRef = useRef<Map<number, number>>(new Map());
  const codeBirthMapRef = useRef<Map<number, number>>(new Map());
  const ctx: MarkdownRenderContextValue = {
    locale,
    onRunInTerminal,
    streaming: false,
    isDone: true,
    birthMap: birthMapRef.current,
    codeBirthMap: codeBirthMapRef.current,
    replayKey: 0,
    cursor: { offset: 0, codeBlocks: 0 },
  };

  return (
    <MarkdownRenderContext.Provider value={ctx}>
      <div className="socratic-md break-words">
        <ReactMarkdown
          remarkPlugins={REMARK_PLUGINS}
          rehypePlugins={REHYPE_PLUGINS}
          components={STABLE_MD_COMPONENTS}
        >
          {content}
        </ReactMarkdown>
      </div>
    </MarkdownRenderContext.Provider>
  );
}

function StreamingMarkdown({
  locale,
  content,
  isDone,
  onRunInTerminal,
  replayKey = 0,
  onSettled,
}: {
  locale: Locale;
  content: string;
  isDone: boolean;
  onRunInTerminal?: (command: string) => void;
  replayKey?: number | string;
  onSettled?: () => void;
}) {
  const [visibleState, setVisibleState] = useState<{
    text: string;
    bufferDone: boolean;
  }>({ text: '', bufferDone: false });

  const birthMapRef = useRef<Map<number, number>>(new Map());
  const codeBirthMapRef = useRef<Map<number, number>>(new Map());
  const latestRef = useRef({ content, isDone, onSettled });
  latestRef.current = { content, isDone, onSettled };

  const settledTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    birthMapRef.current.clear();
    codeBirthMapRef.current.clear();
    if (settledTimerRef.current) {
      clearTimeout(settledTimerRef.current);
      settledTimerRef.current = null;
    }

    const buf = new PacedBuffer(
      SURFACE_UNITS.tutorProse,
      BLUR_IN_CONFIG.speedCharsPerSec,
    );
    setVisibleState({ text: '', bufferDone: false });

    let lastCommittedText = '';
    let notifiedDone = false;

    const unsub = subscribeFrame((_now, dtSec) => {
      const p = latestRef.current;
      const reduced = prefersReducedMotion();
      buf.update(p.content, p.isDone);

      const stepped = buf.step(dtSec, 0);
      if (stepped.revealedText !== lastCommittedText || stepped.settled) {
        lastCommittedText = stepped.revealedText;
        setVisibleState({
          text: stepped.revealedText,
          bufferDone: stepped.settled,
        });
      }

      if (stepped.settled && !notifiedDone) {
        notifiedDone = true;
        unsub();
        const tailMs = reduced ? 160 : BLUR_IN_CONFIG.durationMs;
        settledTimerRef.current = setTimeout(() => {
          latestRef.current.onSettled?.();
        }, tailMs);
      }
    });

    return () => {
      unsub();
      if (settledTimerRef.current) {
        clearTimeout(settledTimerRef.current);
        settledTimerRef.current = null;
      }
    };
  }, [replayKey]);

  const stabilized = useMemo(() => {
    if (visibleState.bufferDone) return stabilizeStreamingMarkdown(visibleState.text);
    return stabilizeStreamingMarkdown(visibleState.text);
  }, [visibleState.text, visibleState.bufferDone]);

  const ctx: MarkdownRenderContextValue = {
    locale,
    onRunInTerminal,
    streaming: true,
    isDone: visibleState.bufferDone,
    birthMap: birthMapRef.current,
    codeBirthMap: codeBirthMapRef.current,
    replayKey,
    cursor: { offset: 0, codeBlocks: 0 },
  };

  return (
    <MarkdownRenderContext.Provider value={ctx}>
      <div className="socratic-md break-words">
        <ReactMarkdown
          remarkPlugins={REMARK_PLUGINS}
          rehypePlugins={REHYPE_PLUGINS}
          components={STABLE_MD_COMPONENTS}
        >
          {stabilized}
        </ReactMarkdown>
      </div>
    </MarkdownRenderContext.Provider>
  );
}

export function MarkdownMessage({
  locale,
  content,
  onRunInTerminal,
  streaming = false,
  isDone = true,
  replayKey = 0,
  onSettled,
}: MarkdownMessageProps) {
  if (!streaming) {
    return (
      <SettledMarkdown
        locale={locale}
        content={content}
        onRunInTerminal={onRunInTerminal}
      />
    );
  }

  return (
    <StreamingMarkdown
      locale={locale}
      content={content}
      isDone={isDone}
      onRunInTerminal={onRunInTerminal}
      replayKey={replayKey}
      onSettled={onSettled}
    />
  );
}
