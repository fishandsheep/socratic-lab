// Adapted from Knowns UI Dialog. Mounted only while open.
import { useLayoutEffect, useRef, type PropsWithChildren } from 'react';

export function Dialog({ titleId, onDismiss, children }: PropsWithChildren<{
  titleId: string;
  onDismiss?: () => void;
}>) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={event => {
        event.preventDefault();
        onDismiss?.();
      }}
      onClick={event => {
        if (event.target === event.currentTarget) onDismiss?.();
      }}
      className="m-auto max-h-[92dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl bg-[var(--bg-elevated)] p-0 text-[var(--ink-primary)] shadow-2xl ring-1 ring-[var(--hairline-strong)] backdrop:bg-black/50 backdrop:backdrop-blur-xs"
    >
      {children}
    </dialog>
  );
}
