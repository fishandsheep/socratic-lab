import { useEffect, useRef, useState, type TouchEvent as ReactTouchEvent } from 'react';

type Pane = 'tutor' | 'terminal';

export function useMobilePanes(drawerOpen: boolean) {
  const [mobileTab, setMobileTab] = useState<Pane>('tutor');
  const [mobile, setMobile] = useState(() => window.matchMedia('(width < 64rem)').matches);
  const cleanup = useRef<(() => void) | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  function reset() {
    cleanup.current?.();
    cleanup.current = null;
    ref.current?.removeAttribute('data-dragging');
    ref.current?.style.removeProperty('--drag-x');
  }

  useEffect(() => {
    const query = window.matchMedia('(width < 64rem)');
    const update = () => setMobile(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  useEffect(() => reset, [mobile, mobileTab, drawerOpen]);

  function start(event: ReactTouchEvent<HTMLDivElement>) {
    reset();
    if (!mobile || drawerOpen || event.touches.length !== 1) return;
    const target = event.target;
    if (!(target instanceof Element) || !event.currentTarget.contains(target)) return;
    if (target.closest('[role="separator"], [role="dialog"]')) return;

    // xterm uses its own scrolling surface and a hidden text input.
    if (!target.closest('.xterm')) {
      if (target.closest('input, textarea, [contenteditable], canvas, [draggable="true"]')) return;
      for (let el: Element | null = target; el && el !== event.currentTarget; el = el.parentElement) {
        if (el.scrollWidth > el.clientWidth && /^(auto|scroll)$/.test(getComputedStyle(el).overflowX)) return;
      }
    }
    const container = event.currentTarget;
    const { identifier, clientX, clientY } = event.touches[0];
    let dragging = false;

    function move(e: TouchEvent) {
      const touch = e.touches[0];
      if (e.touches.length !== 1 || touch.identifier !== identifier) return reset();
      const dx = touch.clientX - clientX;
      const dy = touch.clientY - clientY;
      if (!dragging) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
        if (Math.abs(dx) < Math.abs(dy) * 1.35) return reset();
        dragging = true;
        container.dataset.dragging = '';
      }
      const distance = mobileTab === 'tutor' ? Math.min(0, dx) : Math.max(0, dx);
      container.style.setProperty('--drag-x', distance + 'px');
    }

    function end(e: TouchEvent) {
      reset();
      const touch = e.changedTouches[0];
      if (!dragging || !touch || touch.identifier !== identifier || e.touches.length) return;
      const dx = touch.clientX - clientX;
      const threshold = Math.min(72, container.clientWidth * 0.14);
      if (mobileTab === 'tutor' && dx <= -threshold) setMobileTab('terminal');
      if (mobileTab === 'terminal' && dx >= threshold) setMobileTab('tutor');
    }

    // Touch events keep targeting the original node even after xterm replaces its row.
    const origin = event.touches[0].target;
    origin.addEventListener('touchmove', move as EventListener, { passive: true });
    origin.addEventListener('touchend', end as EventListener);
    origin.addEventListener('touchcancel', reset);
    cleanup.current = () => {
      origin.removeEventListener('touchmove', move as EventListener);
      origin.removeEventListener('touchend', end as EventListener);
      origin.removeEventListener('touchcancel', reset);
    };
  }

  return { mobile, mobileTab, setMobileTab, paneEvents: { ref, onTouchStartCapture: start } };
}
