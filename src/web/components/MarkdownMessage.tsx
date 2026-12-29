import {
  Children,
  Suspense,
  cloneElement,
  createContext,
  isValidElement,
  lazy,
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
import { Check, Compass, Copy, Gauge, GitBranch, Loader2, Play } from 'lucide-react';
import type { LearningDepth, Locale, NextConceptItem } from '../../shared/types.js';
import { MESSAGES } from '../i18n.js';
import { parseSkillMapCodeBlock } from '../../shared/socratic.js';
import { showToast } from './ToastHost.js';
import { DepthPickerCard } from './DepthPickerCard.js';
import { NextConceptsCard } from './NextConceptsCard.js';
import { SkillProgressCard } from './SkillProgressCard.js';

const LazyVisualDiagramCard = lazy(() => import('./visual/VisualDiagramCard.js'));
import { BLUR_IN_CONFIG, SURFACE_UNITS } from '../streaming/config.js';
import {
  normalizeMarkdownFences,
  stabilizeStreamingMarkdown,
} from '../streaming/markdownStabilizer.js';
import {
  prefersReducedMotion,
  subscribeFrame,
  usePrefersReducedMotion,
} from '../streaming/rafHub.js';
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
  onAskTutorFromVisual?: (prompt: string) => void;
  onSelectDepth?: (depth: LearningDepth) => void;
  onStartConceptSession?: (concept: NextConceptItem) => void;
  defaultDepth?: LearningDepth;
  activeDepth?: LearningDepth;
  depthInteractive?: boolean;
  cardsDisabled?: boolean;
  streaming?: boolean;
  isDone?: boolean;
  replayKey?: number | string;
  onSettled?: () => void;
}

const SKILL_MAP_CODE_LANGS = new Set([
  '',
  'text',
  'txt',
  'plaintext',
  'progress',
  'skill-map',
]);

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
      showToast(
        locale === 'zh'
          ? `已复制 ${lang ? lang.toUpperCase() + ' ' : ''}代码块`
          : `Copied ${lang ? lang.toUpperCase() + ' ' : ''}code block`,
        'success',
      );
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be unavailable in insecure context
    }
  }

  return (
    <div className="my-3 w-full max-w-full overflow-hidden rounded-xl bg-[var(--bg-code)]">
      <div className="flex items-center justify-between border-b border-[var(--hairline)] bg-[var(--bg-surface)]/80 px-3.5 py-1.5 text-xs text-[var(--ink-muted)]">
        <span className="tabular-nums-mono uppercase tracking-wider text-[var(--ink-secondary)]">
          {lang || 'text'}
        </span>
        <div className="flex items-center gap-1.5">
          {isRunnable && onRunInTerminal && (
            <button
              type="button"
              onClick={() => onRunInTerminal(rawCode)}
              className="ui-press inline-flex items-center gap-1 rounded-md bg-[var(--accent-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-soft-hover)]"
              title={t.runInLab}
            >
              <Play className="h-3 w-3" />
              {t.runInLab}
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className={`ui-press inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium ${
              copied
                ? 'bg-[var(--status-ok-bg)] text-[var(--status-ok-ink)]'
                : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)]'
            }`}
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? t.copied : t.copy}
          </button>
        </div>
      </div>
      <pre>
        {streamingCode ? (
          <code className={`${className ?? ''} text-[var(--ink-primary)]`}>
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
  onAskTutorFromVisual?: (prompt: string) => void;
  onSelectDepth?: (depth: LearningDepth) => void;
  onStartConceptSession?: (concept: NextConceptItem) => void;
  defaultDepth: LearningDepth;
  activeDepth?: LearningDepth;
  depthInteractive: boolean;
  cardsDisabled: boolean;
  streaming: boolean;
  isDone: boolean;
  birthMap: Map<number, number>;
  codeBirthMap: Map<number, number>;
  replayKey: number | string;
  cursor: { offset: number; codeBlocks: number };
}

function CardLoadingSkeleton({
  kind,
  locale,
}: {
  kind: 'depth-picker' | 'next-concepts';
  locale: Locale;
}) {
  const t = MESSAGES[locale];
  const reducedMotion = usePrefersReducedMotion();
  const isDepth = kind === 'depth-picker';
  return (
    <div className="my-3 overflow-hidden rounded-xl bg-[var(--bg-surface)] px-4 py-3">
      <div className="flex items-center gap-2 text-xs text-[var(--ink-primary)]">
        <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent-ink)]">
          {isDepth ? <Gauge className="h-3.5 w-3.5" /> : <Compass className="h-3.5 w-3.5" />}
        </span>
        <span className="font-medium">
          {isDepth ? t.depthPickerLoading : t.nextConceptsLoading}
        </span>
        <Loader2
          className={`ml-auto h-3.5 w-3.5 text-[var(--accent-ink)] ${
            reducedMotion ? '' : 'animate-spin'
          }`}
        />
      </div>
      <div className={`mt-2.5 grid gap-2 opacity-55 ${isDepth ? 'grid-cols-3' : 'grid-cols-2'}`}>
        <div className="h-12 rounded-lg bg-[var(--bg-surface-hover)]" />
        <div className="h-12 rounded-lg bg-[var(--bg-surface-hover)]/80" />
        {isDepth && <div className="h-12 rounded-lg bg-[var(--bg-surface-hover)]" />}
      </div>
    </div>
  );
}

function VisualLoadingSkeleton({
  locale,
  rawMeta,
}: {
  locale: Locale;
  rawMeta?: string;
}) {
  const t = MESSAGES[locale];
  let title: string | null = null;
  if (rawMeta) {
    try {
      const parsed = JSON.parse(rawMeta) as { title?: string | null };
      if (parsed.title) title = parsed.title;
    } catch {
      // ignore
    }
  }
  return (
    <div className="my-3 overflow-hidden rounded-xl bg-[var(--bg-surface)] px-4 py-3.5">
      <div className="flex items-center gap-2 text-xs text-[var(--ink-primary)]">
        <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent-ink)]">
          <GitBranch className="h-3.5 w-3.5" />
        </span>
        <span className="font-medium">
          {title ? `${t.visualBuildingTitle} ${title}` : t.visualBuildingTitle}
        </span>
        <Loader2 className="ml-auto h-3.5 w-3.5 animate-spin text-[var(--accent-ink)]" />
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 opacity-60">
        <div className="h-10 rounded-lg bg-[var(--bg-surface-hover)]" />
        <div className="h-10 rounded-lg bg-[var(--bg-surface-hover)]/70" />
        <div className="h-10 rounded-lg bg-[var(--bg-surface-hover)]" />
      </div>
    </div>
  );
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
function MdTable({ children, ...props }: ComponentPropsWithoutRef<'table'>) {
  return (
    <div className="my-3 w-full max-w-full overflow-x-auto rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)]/35">
      <table {...props}>{children}</table>
    </div>
  );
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
    const inlineText = extractPlainText(children);
    const keepTogether = inlineText.length > 0 && inlineText.length <= 24;
    return (
      <code
        className={`${className ?? ''} ${keepTogether ? 'whitespace-nowrap' : ''}`.trim() || undefined}
        {...props}
      >
        {children}
      </code>
    );
  }
  const locale = ctx?.locale ?? 'zh';
  const langMatch = /language-([\w-]+)/.exec(className || '');
  const lang = (langMatch?.[1] || '').toLowerCase();
  const rawCode = extractPlainText(children).replace(/\n$/, '');

  if (lang === 'visual-loading') {
    return <VisualLoadingSkeleton locale={locale} rawMeta={rawCode} />;
  }
  if (lang === 'visual' || lang === 'visual-diagram') {
    return (
      <Suspense fallback={<VisualLoadingSkeleton locale={locale} />}>
        <LazyVisualDiagramCard
          raw={rawCode}
          locale={locale}
          onAskTutor={ctx?.onAskTutorFromVisual}
        />
      </Suspense>
    );
  }
  if (lang === 'depth-picker-loading') {
    return <CardLoadingSkeleton kind="depth-picker" locale={locale} />;
  }
  if (lang === 'depth-picker') {
    return (
      <DepthPickerCard
        raw={rawCode}
        locale={locale}
        defaultDepth={ctx?.defaultDepth ?? 'medium'}
        activeDepth={ctx?.activeDepth}
        interactive={Boolean(ctx?.depthInteractive && !ctx?.streaming)}
        disabled={Boolean(ctx?.cardsDisabled)}
        onSelectDepth={ctx?.onSelectDepth}
      />
    );
  }
  if (lang === 'next-concepts-loading') {
    return <CardLoadingSkeleton kind="next-concepts" locale={locale} />;
  }
  if (lang === 'next-concepts') {
    return (
      <NextConceptsCard
        raw={rawCode}
        locale={locale}
        disabled={Boolean(ctx?.cardsDisabled || ctx?.streaming)}
        onStartConcept={ctx?.onStartConceptSession}
      />
    );
  }
  if (SKILL_MAP_CODE_LANGS.has(lang)) {
    const skillSnapshot = parseSkillMapCodeBlock(rawCode, locale);
    if (skillSnapshot) {
      return <SkillProgressCard snapshot={skillSnapshot} locale={locale} />;
    }
  }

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
  table: MdTable,
  td: MdTd,
  th: MdTh,
  pre: MdPre,
  code: MdCode,
};

function SettledMarkdown({
  locale,
  content,
  onRunInTerminal,
  onAskTutorFromVisual,
  onSelectDepth,
  onStartConceptSession,
  defaultDepth = 'medium',
  activeDepth,
  depthInteractive = false,
  cardsDisabled = false,
}: {
  locale: Locale;
  content: string;
  onRunInTerminal?: (command: string) => void;
  onAskTutorFromVisual?: (prompt: string) => void;
  onSelectDepth?: (depth: LearningDepth) => void;
  onStartConceptSession?: (concept: NextConceptItem) => void;
  defaultDepth?: LearningDepth;
  activeDepth?: LearningDepth;
  depthInteractive?: boolean;
  cardsDisabled?: boolean;
}) {
  const birthMapRef = useRef<Map<number, number>>(new Map());
  const codeBirthMapRef = useRef<Map<number, number>>(new Map());
  const ctx: MarkdownRenderContextValue = {
    locale,
    onRunInTerminal,
    onAskTutorFromVisual,
    onSelectDepth,
    onStartConceptSession,
    defaultDepth,
    activeDepth,
    depthInteractive,
    cardsDisabled,
    streaming: false,
    isDone: true,
    birthMap: birthMapRef.current,
    codeBirthMap: codeBirthMapRef.current,
    replayKey: 0,
    cursor: { offset: 0, codeBlocks: 0 },
  };

  const normalizedContent = useMemo(() => normalizeMarkdownFences(content), [content]);

  return (
    <MarkdownRenderContext.Provider value={ctx}>
      <div className="socratic-md min-w-0 max-w-full break-words">
        <ReactMarkdown
          remarkPlugins={REMARK_PLUGINS}
          rehypePlugins={REHYPE_PLUGINS}
          components={STABLE_MD_COMPONENTS}
        >
          {normalizedContent}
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
  onAskTutorFromVisual,
  onSelectDepth,
  onStartConceptSession,
  defaultDepth = 'medium',
  activeDepth,
  depthInteractive = false,
  cardsDisabled = false,
  replayKey = 0,
  onSettled,
}: {
  locale: Locale;
  content: string;
  isDone: boolean;
  onRunInTerminal?: (command: string) => void;
  onAskTutorFromVisual?: (prompt: string) => void;
  onSelectDepth?: (depth: LearningDepth) => void;
  onStartConceptSession?: (concept: NextConceptItem) => void;
  defaultDepth?: LearningDepth;
  activeDepth?: LearningDepth;
  depthInteractive?: boolean;
  cardsDisabled?: boolean;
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
    onAskTutorFromVisual,
    onSelectDepth,
    onStartConceptSession,
    defaultDepth,
    activeDepth,
    depthInteractive,
    cardsDisabled,
    streaming: true,
    isDone: visibleState.bufferDone,
    birthMap: birthMapRef.current,
    codeBirthMap: codeBirthMapRef.current,
    replayKey,
    cursor: { offset: 0, codeBlocks: 0 },
  };

  return (
    <MarkdownRenderContext.Provider value={ctx}>
      <div className="socratic-md min-w-0 max-w-full break-words">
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
  onAskTutorFromVisual,
  onSelectDepth,
  onStartConceptSession,
  defaultDepth = 'medium',
  activeDepth,
  depthInteractive = false,
  cardsDisabled = false,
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
        onAskTutorFromVisual={onAskTutorFromVisual}
        onSelectDepth={onSelectDepth}
        onStartConceptSession={onStartConceptSession}
        defaultDepth={defaultDepth}
        activeDepth={activeDepth}
        depthInteractive={depthInteractive}
        cardsDisabled={cardsDisabled}
      />
    );
  }

  return (
    <StreamingMarkdown
      locale={locale}
      content={content}
      isDone={isDone}
      onRunInTerminal={onRunInTerminal}
      onAskTutorFromVisual={onAskTutorFromVisual}
      onSelectDepth={onSelectDepth}
      onStartConceptSession={onStartConceptSession}
      defaultDepth={defaultDepth}
      activeDepth={activeDepth}
      depthInteractive={depthInteractive}
      cardsDisabled={cardsDisabled}
      replayKey={replayKey}
      onSettled={onSettled}
    />
  );
}
