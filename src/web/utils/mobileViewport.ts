import { useEffect, useState } from 'react';

const TOUCH_MOBILE_QUERY = '(pointer: coarse)';
const MOBILE_UA_REGEX = /Android|iPhone|iPod|Mobile|HarmonyOS|OpenHarmony/i;
const KEYBOARD_HEIGHT_DROP_PX = 120;
const FOCUSED_KEYBOARD_HEIGHT_DROP_PX = 60;

function isEditableElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'INPUT') return true;
  return (el as HTMLElement).isContentEditable === true;
}

export function isTouchMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarsePointer = window.matchMedia?.(TOUCH_MOBILE_QUERY).matches ?? false;
  const mobileUa = MOBILE_UA_REGEX.test(navigator.userAgent);
  return coarsePointer || mobileUa;
}

export function useIsTouchMobile(): boolean {
  const [isTouchMobile, setIsTouchMobile] = useState<boolean>(isTouchMobileDevice);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(TOUCH_MOBILE_QUERY);
    const update = () => setIsTouchMobile(isTouchMobileDevice());
    update();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', update);
      return () => mq.removeEventListener('change', update);
    }
    mq.addListener(update);
    return () => mq.removeListener(update);
  }, []);

  return isTouchMobile;
}

export interface MobileVisualViewportState {
  isTouchMobile: boolean;
  isKeyboardOpen: boolean;
  viewportHeight: number | null;
}

/**
 * Synchronizes `#root` height & top offset with `window.visualViewport` on touch mobile
 * devices so the composer stays docked cleanly above the virtual keyboard with a minimal 2px gap.
 */
export function useMobileVisualViewport(): MobileVisualViewportState {
  const isTouchMobile = useIsTouchMobile();
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const rootEl = document.documentElement;

    if (!isTouchMobile) {
      delete rootEl.dataset.touchMobile;
      delete rootEl.dataset.keyboardOpen;
      rootEl.style.removeProperty('--vvh');
      rootEl.style.removeProperty('--vvh-offset-top');
      setIsKeyboardOpen(false);
      setViewportHeight(null);
      return;
    }

    rootEl.dataset.touchMobile = 'true';

    let baselineWidth = window.visualViewport?.width ?? window.innerWidth;
    let baselineHeight = Math.max(
      window.innerHeight,
      window.visualViewport?.height ?? window.innerHeight,
    );
    let rafId: number | null = null;
    const timers = new Set<ReturnType<typeof setTimeout>>();

    const sync = () => {
      const vv = window.visualViewport;
      const scale = vv?.scale ?? 1;
      // Avoid resizing the app shell while the user is pinch-zooming
      if (scale > 1.05) {
        return;
      }

      const rawHeight = vv ? vv.height : window.innerHeight;
      const rawWidth = vv ? vv.width : window.innerWidth;

      const widthChanged = Math.abs(rawWidth - baselineWidth) > 50;
      if (widthChanged) {
        baselineWidth = rawWidth;
        baselineHeight = Math.max(window.innerHeight, rawHeight);
      } else {
        baselineHeight = Math.max(baselineHeight, window.innerHeight, rawHeight);
      }

      const height = Math.max(120, Math.round(rawHeight));
      const heightDrop = Math.max(
        baselineHeight - rawHeight,
        window.innerHeight - rawHeight,
      );
      const editableFocused = isEditableElement(document.activeElement);
      const keyboardOpen =
        heightDrop > KEYBOARD_HEIGHT_DROP_PX ||
        (editableFocused && heightDrop > FOCUSED_KEYBOARD_HEIGHT_DROP_PX);

      rootEl.style.setProperty('--vvh', `${height}px`);

      // When keyboard is closed, clear any residual window scroll left by mobile browsers
      if (!keyboardOpen && window.scrollY !== 0) {
        window.scrollTo(0, 0);
      }

      const offsetTop = Math.max(
        0,
        Math.round(window.visualViewport ? window.visualViewport.offsetTop : 0),
      );
      rootEl.style.setProperty('--vvh-offset-top', `${offsetTop}px`);

      if (keyboardOpen) {
        rootEl.dataset.keyboardOpen = 'true';
      } else {
        delete rootEl.dataset.keyboardOpen;
      }

      setIsKeyboardOpen((prev) => (prev === keyboardOpen ? prev : keyboardOpen));
      setViewportHeight((prev) => (prev === height ? prev : height));
    };

    const scheduleSync = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        sync();
      });
    };

    const scheduleDelayedSync = () => {
      scheduleSync();
      // Cover slower iOS / Android IME + Chinese candidate bar animations
      for (const delay of [60, 180, 350, 550]) {
        const id = setTimeout(() => {
          timers.delete(id);
          sync();
        }, delay);
        timers.add(id);
      }
    };

    sync();

    const vv = window.visualViewport;
    vv?.addEventListener('resize', scheduleSync);
    vv?.addEventListener('scroll', scheduleSync);
    window.addEventListener('resize', scheduleSync);
    window.addEventListener('scroll', scheduleSync, { passive: true });
    window.addEventListener('orientationchange', scheduleDelayedSync);
    document.addEventListener('focusin', scheduleDelayedSync);
    document.addEventListener('focusout', scheduleDelayedSync);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      for (const id of timers) clearTimeout(id);
      timers.clear();
      vv?.removeEventListener('resize', scheduleSync);
      vv?.removeEventListener('scroll', scheduleSync);
      window.removeEventListener('resize', scheduleSync);
      window.removeEventListener('scroll', scheduleSync);
      window.removeEventListener('orientationchange', scheduleDelayedSync);
      document.removeEventListener('focusin', scheduleDelayedSync);
      document.removeEventListener('focusout', scheduleDelayedSync);
      delete rootEl.dataset.touchMobile;
      delete rootEl.dataset.keyboardOpen;
      rootEl.style.removeProperty('--vvh');
      rootEl.style.removeProperty('--vvh-offset-top');
    };
  }, [isTouchMobile]);

  return { isTouchMobile, isKeyboardOpen, viewportHeight };
}
