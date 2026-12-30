// Knowns UI Button adapted to the lab palette and Lucide icons.
import { Loader2 } from 'lucide-react';
import type { ComponentProps } from 'react';

const variants = {
  primary: 'bg-[var(--accent)] text-[var(--accent-on-solid)] shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_1px_2px_rgb(0_0_0/0.14),0_2px_6px_-2px_rgb(0_0_0/0.18)] enabled:hover:bg-[var(--accent-hover)]',
  secondary: 'bg-[var(--bg-elevated)] text-[var(--ink-primary)] shadow-[0_0_0_1px_var(--hairline-strong),0_1px_2px_rgb(0_0_0/0.05)] enabled:hover:bg-[var(--bg-surface-hover)]',
  destructive: 'bg-[var(--status-err-bg)] text-[var(--status-err-ink)] ring-1 ring-red-500/20 enabled:hover:bg-red-500/15',
};

const sizes = {
  sm: 'h-7 gap-1.5 rounded-lg px-3 text-[12.5px] pointer-coarse:h-9',
  md: 'h-8 gap-2 rounded-[9px] px-3.5 text-[13.5px] pointer-coarse:h-10',
  lg: 'h-9 gap-2 rounded-[10px] px-4 text-sm pointer-coarse:h-11',
};

export function Button({ variant = 'primary', size = 'md', loading, children, className = '', type = 'button', onClick, ...props }: ComponentProps<'button'> & {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
  loading?: boolean;
}) {
  return (
    <button
      {...props}
      type={type}
      aria-busy={loading || undefined}
      aria-disabled={loading || undefined}
      onClick={loading ? event => event.preventDefault() : onClick}
      className={`inline-flex items-center justify-center font-medium transition-[background-color,color,box-shadow,scale] duration-150 enabled:active:scale-[.97] motion-reduce:transition-none motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${sizes[size]} ${className}`}
    >
      {loading && <Loader2 aria-hidden className="size-4 motion-safe:animate-spin" />}
      {children}
    </button>
  );
}
