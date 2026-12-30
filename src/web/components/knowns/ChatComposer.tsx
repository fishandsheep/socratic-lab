// Adapted from Knowns UI Chat Composer. The lab supplies its own voice view and toolbar.
import { type ComponentProps, type RefObject } from 'react';
import { useAutosize } from './ui/use-autosize.js';

export function ChatComposer({ busy, compact, children, ...props }: ComponentProps<'div'> & {
  busy: boolean;
  compact: boolean;
}) {
  return (
    <div {...props} className={`kn-composer relative flex flex-col ${compact ? 'rounded-xl' : 'rounded-2xl'}`}>
      <span aria-hidden className="kncc-glow" data-on={busy || undefined}>
        <span className="kncc-ring"><span className="kncc-band" /></span>
      </span>
      {children}
    </div>
  );
}

export function ComposerInput({ compact, value, ref, ...props }: Omit<ComponentProps<'textarea'>, 'ref'> & {
  compact: boolean;
  value: string;
  ref: RefObject<HTMLTextAreaElement | null>;
}) {
  useAutosize(ref, value, compact ? 4 : 6);
  return (
    <textarea
      {...props}
      ref={ref}
      rows={1}
      value={value}
      className={`block w-full resize-none [overflow-wrap:anywhere] bg-transparent caret-[var(--accent)] text-base leading-relaxed text-[var(--ink-primary)] outline-none lg:text-[14.5px] ${
        compact ? 'px-3 pt-2 pb-1' : 'px-4 pt-3.5 pb-3'
      }`}
    />
  );
}
