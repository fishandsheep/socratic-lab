// Knowns UI Sidebar sections. App owns the mobile sheet and desktop collapse state.
import type { PropsWithChildren } from 'react';

export function SidebarHeader({ children }: PropsWithChildren) {
  return <header className="flex shrink-0 flex-col gap-2 px-3 pb-3">{children}</header>;
}

export function SidebarContent({ children }: PropsWithChildren) {
  return (
    <nav className="flex min-h-0 flex-1 flex-col gap-3 overflow-x-hidden overflow-y-auto overscroll-contain p-2">
      {children}
    </nav>
  );
}

export function SidebarFooter({ children }: PropsWithChildren) {
  return (
    <footer className="flex min-h-12 shrink-0 items-center justify-between gap-2 border-t border-[var(--hairline)] px-4 text-xs text-[var(--ink-muted)]">
      {children}
    </footer>
  );
}
