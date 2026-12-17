import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';

export type ToastTone = 'success' | 'info' | 'error';

interface ToastPayload {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastItem extends ToastPayload {
  leaving: boolean;
}

type ToastListener = (payload: ToastPayload) => void;

const listeners = new Set<ToastListener>();
let nextToastId = 1;

/**
 * Emits a lightweight, non-blocking feedback toast stating the concrete result
 * of a user action (copy, export, share to tutor, rename, etc.).
 */
export function showToast(message: string, tone: ToastTone = 'success'): void {
  const trimmed = message.trim();
  if (!trimmed) return;
  const payload: ToastPayload = { id: nextToastId++, message: trimmed, tone };
  for (const listener of listeners) {
    listener(payload);
  }
}

export function ToastHost() {
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => {
    const timers = new Map<number, ReturnType<typeof setTimeout>[]>();

    const clearItemTimers = (id: number) => {
      const list = timers.get(id);
      if (list) {
        for (const t of list) clearTimeout(t);
        timers.delete(id);
      }
    };

    const handleToast: ToastListener = (payload) => {
      setItems((prev) => {
        // Keep stack compact (max 2 visible) so rapid clicks never pile up
        const kept = prev.slice(-1);
        return [...kept, { ...payload, leaving: false }];
      });

      const leaveTimer = setTimeout(() => {
        setItems((prev) =>
          prev.map((it) => (it.id === payload.id ? { ...it, leaving: true } : it)),
        );
      }, 2200);

      const removeTimer = setTimeout(() => {
        setItems((prev) => prev.filter((it) => it.id !== payload.id));
        clearItemTimers(payload.id);
      }, 2350);

      timers.set(payload.id, [leaveTimer, removeTimer]);
    };

    listeners.add(handleToast);
    return () => {
      listeners.delete(handleToast);
      for (const id of Array.from(timers.keys())) {
        clearItemTimers(id);
      }
    };
  }, []);

  if (items.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="pointer-events-none fixed top-14 left-1/2 z-50 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col items-center gap-1.5"
    >
      {items.map((item) => {
        const Icon =
          item.tone === 'error'
            ? AlertCircle
            : item.tone === 'info'
              ? Info
              : CheckCircle2;
        const iconColor =
          item.tone === 'error'
            ? 'text-[var(--status-err-ink)]'
            : item.tone === 'info'
              ? 'text-[var(--accent-ink)]'
              : 'text-[var(--status-ok-ink)]';

        return (
          <div
            key={item.id}
            className={`inline-flex max-w-full items-center gap-2 rounded-full bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] shadow-xl ring-1 ring-[var(--hairline-strong)] ${
              item.leaving ? 'ui-toast-leave' : 'ui-toast-enter'
            }`}
          >
            <Icon className={`h-3.5 w-3.5 shrink-0 ${iconColor}`} />
            <span className="truncate">{item.message}</span>
          </div>
        );
      })}
    </div>
  );
}
