import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Cpu,
  Ellipsis,
  Eraser,
  FolderX,
  HardDrive,
  Loader2,
  Play,
  RotateCcw,
  SendToBack,
  SquareSplitHorizontal,
  SquareSplitVertical,
  TerminalSquare,
  X,
} from 'lucide-react';
import {
  checkSupport,
  createKernel,
  fetchRoutes,
  resetDataDisk,
  type KernelHandle,
  type Pty,
  type SupportReport,
} from 'unkernel/web';
import type {
  LabEnvironmentState,
  LabSetupPlan,
  LabSetupResult,
  Locale,
} from '../../shared/types.js';
import {
  getSessionWorkspaceDir,
  getSessionWorkspaceSlug,
} from '../../shared/socratic.js';
import { api } from '../api.js';
import { MESSAGES } from '../i18n.js';
import { XTERM_THEMES } from '../theme.js';
import {
  getNextActivePaneId,
  listPaneIds,
  MAX_TERMINAL_PANES,
  removePaneNode,
  splitPaneNode,
  updateSplitRatio,
  type SplitDirection,
  type TerminalLayoutNode,
} from '../utils/terminalLayout.js';

export type LabDistroChoice = 'alpine' | 'base';

export interface TerminalLabHandle {
  runCommand: (command: string) => Promise<void>;
  provisionPlan: (plan: LabSetupPlan) => Promise<LabSetupResult>;
  removeSessionWorkspace: (sessionId: string) => Promise<void>;
  resetDisk: () => Promise<void>;
  getRecentOutput: () => string;
  getEnvironment: () => LabEnvironmentState;
  focus: () => void;
}

interface TerminalLabProps {
  locale: Locale;
  sessionId: string | null;
  visible: boolean;
  onShareOutput: (output: string) => void;
  onGuestAskTutor: (question: string, terminalOutput: string) => void;
  onEnvironmentChange?: (env: LabEnvironmentState) => void;
  onOutputLineCountChange?: (lines: number) => void;
}

type BootState =
  | 'idle'
  | 'checking'
  | 'downloading'
  | 'booting'
  | 'provisioning'
  | 'ready'
  | 'unsupported'
  | 'error';

interface PaneRuntime {
  id: string;
  index: number;
  isPrimary: boolean;
  label: string;
  hostEl: HTMLDivElement;
  term: XTerm;
  fit: FitAddon;
  observer: ResizeObserver;
  opened: boolean;
  pendingOutput: Array<string | Uint8Array>;
  pendingInput: string[];
  dataDisp: { dispose(): void };
  resizeDisp: { dispose(): void };
  focusCleanup: () => void;
  pty: Pty | null;
  outputUnsub: (() => void) | null;
  decoder: TextDecoder;
  outputLines: string[];
  partialLine: string;
}

// On phones only a deliberate tap should open the software keyboard.
function focusOnDesktop(runtime: PaneRuntime) {
  if (window.matchMedia('(min-width: 64rem)').matches) runtime.term.focus();
}

const PRIMARY_PANE_ID = 'pane-1';
const DATA_DISK_NAME = 'socratic-lab-data';
const PROBE_TOOLS = [
  'git',
  'python3',
  'gcc',
  'make',
  'sqlite3',
  'jq',
  'curl',
  'dig',
  'nc',
  'ss',
  'openssl',
  'gawk',
  'bash',
  'tree',
];
const SAFE_PKG_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,48}$/;

const ANSI_REGEX =
  // eslint-disable-next-line no-control-regex
  /[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><~]/g;
const OSC_REGEX =
  // eslint-disable-next-line no-control-regex
  /\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g;

function stripAnsi(input: string): string {
  return input
    .replace(OSC_REGEX, '')
    .replace(ANSI_REGEX, '')
    .replace(/\r/g, '');
}

function getCurrentXtermTheme() {
  const mode =
    typeof document !== 'undefined' &&
    document.documentElement.getAttribute('data-theme') === 'light'
      ? 'light'
      : 'dark';
  return { ...XTERM_THEMES[mode] };
}

export const TerminalLab = forwardRef<TerminalLabHandle, TerminalLabProps>(
  function TerminalLab(
    {
      locale,
      sessionId,
      visible,
      onShareOutput,
      onGuestAskTutor,
      onEnvironmentChange,
      onOutputLineCountChange,
    },
    ref,
  ) {
    const t = MESSAGES[locale];

    const panesRef = useRef<Map<string, PaneRuntime>>(new Map());
    const layoutRef = useRef<TerminalLayoutNode>({ type: 'pane', id: PRIMARY_PANE_ID });
    const activePaneIdRef = useRef<string>(PRIMARY_PANE_ID);
    const nextPaneSeqRef = useRef<number>(2);
    const nextSplitSeqRef = useRef<number>(1);
    const kernelRef = useRef<KernelHandle | null>(null);
    const homeDirRef = useRef<string | null>(null);
    const bootingPromiseRef = useRef<Promise<KernelHandle | null> | null>(null);
    const provisioningQueueRef = useRef<Promise<LabSetupResult>>(
      Promise.resolve({ ok: true, plan: { packages: [] } }),
    );
    const localeRef = useRef(locale);
    const sessionIdRef = useRef<string | null>(sessionId);
    const lastWorkspaceSlugRef = useRef<string | null>(null);
    const onGuestAskTutorRef = useRef(onGuestAskTutor);
    const onOutputLineCountChangeRef = useRef(onOutputLineCountChange);
    const closePaneRef = useRef<(paneId: string) => void>(() => {});
    const envRef = useRef<LabEnvironmentState>({
      distro: 'alpine',
      ready: false,
      installedTools: [],
      apkMirrorReady: false,
      workspaceDir: getSessionWorkspaceDir(sessionId),
    });

    localeRef.current = locale;
    sessionIdRef.current = sessionId;
    onGuestAskTutorRef.current = onGuestAskTutor;
    onOutputLineCountChangeRef.current = onOutputLineCountChange;

    const [layout, setLayout] = useState<TerminalLayoutNode>({
      type: 'pane',
      id: PRIMARY_PANE_ID,
    });
    const [activePaneId, setActivePaneId] = useState<string>(PRIMARY_PANE_ID);
    const [paneMeta, setPaneMeta] = useState<Record<string, { index: number; label: string }>>({
      [PRIMARY_PANE_ID]: { index: 1, label: 'console' },
    });
    const [draggingSplitId, setDraggingSplitId] = useState<string | null>(null);
    const [spawningPane, setSpawningPane] = useState(false);

    const [distro, setDistro] = useState<LabDistroChoice>('alpine');
    const [bootState, setBootState] = useState<BootState>('idle');
    const [statusNote, setStatusNote] = useState<string>(t.labBooting);
    const [supportReport, setSupportReport] = useState<SupportReport | null>(null);
    const [errorDetail, setErrorDetail] = useState<string | null>(null);
    const [installedTools, setInstalledTools] = useState<string[]>([]);
    const [diskFree, setDiskFree] = useState<{ avail: string; usedPct: number } | null>(null);
    const [isProvisioning, setIsProvisioning] = useState(false);
    const [distroMenuOpen, setDistroMenuOpen] = useState(false);
    const distroMenuRef = useRef<HTMLDivElement | null>(null);

    layoutRef.current = layout;
    activePaneIdRef.current = activePaneId;

    const paneIds = listPaneIds(layout);
    const paneCount = paneIds.length;

    useEffect(() => {
      if (!distroMenuOpen) return;
      const onDown = (e: MouseEvent) => {
        if (distroMenuRef.current && !distroMenuRef.current.contains(e.target as Node)) {
          setDistroMenuOpen(false);
        }
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setDistroMenuOpen(false);
      };
      document.addEventListener('mousedown', onDown);
      window.addEventListener('keydown', onKey);
      return () => {
        document.removeEventListener('mousedown', onDown);
        window.removeEventListener('keydown', onKey);
      };
    }, [distroMenuOpen]);

    const publishEnv = useCallback(
      (patch: Partial<LabEnvironmentState>) => {
        const next: LabEnvironmentState = {
          ...envRef.current,
          ...patch,
        };
        envRef.current = next;
        onEnvironmentChange?.(next);
      },
      [onEnvironmentChange],
    );

    const writeToPaneTerm = useCallback(
      (runtime: PaneRuntime | undefined, data: string | Uint8Array) => {
        if (!runtime) return;
        if (runtime.opened) {
          runtime.term.write(data);
        } else {
          runtime.pendingOutput.push(data);
        }
      },
      [],
    );

    const writeLineToPrimary = useCallback(
      (line: string) => {
        const primary = panesRef.current.get(PRIMARY_PANE_ID);
        writeToPaneTerm(primary, `${line}\r\n`);
      },
      [writeToPaneTerm],
    );

    const appendPaneBytes = useCallback((runtime: PaneRuntime, bytes: Uint8Array) => {
      const text = stripAnsi(runtime.decoder.decode(bytes, { stream: true }));
      if (!text) return;
      const combined = runtime.partialLine + text;
      const parts = combined.split('\n');
      runtime.partialLine = parts.pop() ?? '';
      if (parts.length > 0) {
        runtime.outputLines.push(...parts);
        if (runtime.outputLines.length > 180) {
          runtime.outputLines = runtime.outputLines.slice(-180);
        }
        if (activePaneIdRef.current === runtime.id) {
          onOutputLineCountChangeRef.current?.(runtime.outputLines.length);
        }
      }
    }, []);

    const getPaneOutput = useCallback((paneId: string): string => {
      const runtime = panesRef.current.get(paneId);
      if (!runtime) return '';
      const lines = [...runtime.outputLines];
      if (runtime.partialLine.trim()) {
        lines.push(runtime.partialLine);
      }
      return lines.slice(-90).join('\n').trim();
    }, []);

    const getRecentOutput = useCallback(() => {
      const activeOut = getPaneOutput(activePaneIdRef.current);
      if (activeOut) return activeOut;
      if (activePaneIdRef.current !== PRIMARY_PANE_ID) {
        return getPaneOutput(PRIMARY_PANE_ID);
      }
      return '';
    }, [getPaneOutput]);

    const fitPane = useCallback((runtime: PaneRuntime | undefined) => {
      if (!runtime || !runtime.opened) return;
      const el = runtime.hostEl;
      if (!el.isConnected || el.clientWidth === 0 || el.clientHeight === 0) return;
      try {
        runtime.fit.fit();
        if (runtime.isPrimary) {
          kernelRef.current?.resize(runtime.term.cols, runtime.term.rows);
        } else {
          runtime.pty?.resize(runtime.term.cols, runtime.term.rows);
        }
      } catch {
        // Ignore fit errors when hidden or disposed
      }
    }, []);

    const fitAllPanes = useCallback(() => {
      requestAnimationFrame(() => {
        for (const runtime of panesRef.current.values()) {
          fitPane(runtime);
        }
      });
    }, [fitPane]);

    const focusPane = useCallback((paneId: string) => {
      const runtime = panesRef.current.get(paneId);
      if (!runtime) return;
      activePaneIdRef.current = paneId;
      setActivePaneId(paneId);
      onOutputLineCountChangeRef.current?.(runtime.outputLines.length);
      if (runtime.opened) {
        runtime.term.focus();
      }
    }, []);

    const createPaneRuntime = useCallback(
      (id: string, index: number, isPrimary: boolean, label: string): PaneRuntime => {
        const hostEl = document.createElement('div');
        hostEl.className = 'h-full w-full overflow-hidden';

        const term = new XTerm({
          cursorBlink: true,
          fontSize: 13,
          lineHeight: 1.35,
          fontFamily:
            'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
          theme: getCurrentXtermTheme(),
          scrollback: 2500,
        });

        const fit = new FitAddon();
        term.loadAddon(fit);

        const runtime: PaneRuntime = {
          id,
          index,
          isPrimary,
          label,
          hostEl,
          term,
          fit,
          observer: new ResizeObserver(() => {
            fitPane(runtime);
          }),
          opened: false,
          pendingOutput: [],
          pendingInput: [],
          dataDisp: { dispose: () => {} },
          resizeDisp: { dispose: () => {} },
          focusCleanup: () => {},
          pty: null,
          outputUnsub: null,
          decoder: new TextDecoder(),
          outputLines: [],
          partialLine: '',
        };

        runtime.dataDisp = term.onData((data) => {
          if (runtime.isPrimary) {
            kernelRef.current?.write(data);
          } else if (runtime.pty) {
            void runtime.pty.write(data).catch(() => {});
          } else {
            runtime.pendingInput.push(data);
          }
        });

        runtime.resizeDisp = term.onResize(({ cols, rows }) => {
          if (runtime.isPrimary) {
            kernelRef.current?.resize(cols, rows);
          } else {
            runtime.pty?.resize(cols, rows);
          }
        });

        const handleInteract = () => {
          if (activePaneIdRef.current !== id) {
            activePaneIdRef.current = id;
            setActivePaneId(id);
            onOutputLineCountChangeRef.current?.(runtime.outputLines.length);
          }
        };
        hostEl.addEventListener('mousedown', handleInteract, true);
        hostEl.addEventListener('touchstart', handleInteract, { capture: true, passive: true });
        hostEl.addEventListener('focusin', handleInteract, true);
        runtime.focusCleanup = () => {
          hostEl.removeEventListener('mousedown', handleInteract, true);
          hostEl.removeEventListener('touchstart', handleInteract, true);
          hostEl.removeEventListener('focusin', handleInteract, true);
        };

        panesRef.current.set(id, runtime);
        return runtime;
      },
      [fitPane],
    );

    const disposePaneRuntime = useCallback((runtime: PaneRuntime) => {
      runtime.outputUnsub?.();
      runtime.outputUnsub = null;
      const pty = runtime.pty;
      runtime.pty = null;
      if (pty) {
        void pty.close().catch(() => {});
      }
      runtime.observer.disconnect();
      runtime.focusCleanup();
      runtime.dataDisp.dispose();
      runtime.resizeDisp.dispose();
      runtime.term.dispose();
      runtime.hostEl.remove();
    }, []);

    const closeAllSecondaryPanes = useCallback(() => {
      for (const [id, runtime] of Array.from(panesRef.current.entries())) {
        if (!runtime.isPrimary) {
          disposePaneRuntime(runtime);
          panesRef.current.delete(id);
        }
      }
      layoutRef.current = { type: 'pane', id: PRIMARY_PANE_ID };
      setLayout({ type: 'pane', id: PRIMARY_PANE_ID });
      activePaneIdRef.current = PRIMARY_PANE_ID;
      setActivePaneId(PRIMARY_PANE_ID);
      setPaneMeta({ [PRIMARY_PANE_ID]: { index: 1, label: 'console' } });
      fitAllPanes();
    }, [disposePaneRuntime, fitAllPanes]);

    const closePane = useCallback(
      (paneId: string) => {
        if (paneId === PRIMARY_PANE_ID) return;
        const runtime = panesRef.current.get(paneId);
        if (runtime) {
          disposePaneRuntime(runtime);
          panesRef.current.delete(paneId);
        }

        const prevLayout = layoutRef.current;
        const nextActive =
          activePaneIdRef.current === paneId
            ? getNextActivePaneId(prevLayout, paneId) ?? PRIMARY_PANE_ID
            : activePaneIdRef.current;
        const nextLayout = removePaneNode(prevLayout, paneId) ?? {
          type: 'pane',
          id: PRIMARY_PANE_ID,
        };

        layoutRef.current = nextLayout;
        setLayout(nextLayout);
        setPaneMeta((prev) => {
          if (!(paneId in prev)) return prev;
          const copy = { ...prev };
          delete copy[paneId];
          return copy;
        });

        activePaneIdRef.current = nextActive;
        setActivePaneId(nextActive);
        const nextRuntime = panesRef.current.get(nextActive);
        onOutputLineCountChangeRef.current?.(nextRuntime?.outputLines.length ?? 0);

        requestAnimationFrame(() => {
          for (const rt of panesRef.current.values()) {
            fitPane(rt);
          }
          if (nextRuntime?.opened) {
            focusOnDesktop(nextRuntime);
          }
        });
      },
      [disposePaneRuntime, fitPane],
    );

    closePaneRef.current = closePane;

    const attachPaneHost = useCallback(
      (paneId: string, slot: HTMLDivElement | null) => {
        if (!slot) return;
        const runtime = panesRef.current.get(paneId);
        if (!runtime) return;

        // React re-runs the inline ref on each render, including tutor keystrokes.
        if (runtime.hostEl.parentElement === slot && runtime.opened) return;
        slot.appendChild(runtime.hostEl);

        if (!runtime.opened) {
          runtime.opened = true;
          runtime.term.open(runtime.hostEl);
          runtime.observer.observe(runtime.hostEl);

          if (runtime.isPrimary) {
            runtime.term.writeln('\x1b[33mSocratic Lab · Unkernel Practice Lab\x1b[0m');
            runtime.term.writeln(
              '\x1b[90mLinux 7.x WebAssembly Kernel · AI Auto-Provisioned Alpine + `tutor` command\x1b[0m',
            );
            runtime.term.writeln('');
          }

          if (runtime.pendingOutput.length > 0) {
            for (const chunk of runtime.pendingOutput) {
              runtime.term.write(chunk);
            }
            runtime.pendingOutput = [];
          }
        }

        requestAnimationFrame(() => fitPane(runtime));
      },
      [fitPane],
    );

    // Initialize primary pane runtime + global theme observer once on mount
    if (!panesRef.current.has(PRIMARY_PANE_ID) && typeof document !== 'undefined') {
      createPaneRuntime(PRIMARY_PANE_ID, 1, true, 'console');
    }

    useEffect(() => {
      if (!panesRef.current.has(PRIMARY_PANE_ID)) {
        createPaneRuntime(PRIMARY_PANE_ID, 1, true, 'console');
      }

      const themeObserver = new MutationObserver(() => {
        const nextTheme = getCurrentXtermTheme();
        for (const runtime of panesRef.current.values()) {
          runtime.term.options.theme = nextTheme;
        }
      });
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme'],
      });

      const currentPanes = panesRef.current;

      return () => {
        themeObserver.disconnect();
        for (const runtime of currentPanes.values()) {
          disposePaneRuntime(runtime);
        }
        currentPanes.clear();
        void kernelRef.current?.stop();
        kernelRef.current = null;
      };
    }, [createPaneRuntime, disposePaneRuntime]);

    // Re-fit all panes when panel becomes visible
    useEffect(() => {
      if (visible) {
        fitAllPanes();
      }
    }, [visible, fitAllPanes]);

    const handleSplitPane = useCallback(
      async (targetPaneId: string, direction: SplitDirection) => {
        const vm = kernelRef.current;
        if (!vm || bootState !== 'ready' || spawningPane) return;
        const currentIds = listPaneIds(layoutRef.current);
        if (currentIds.length >= MAX_TERMINAL_PANES) return;

        const usedIndices = new Set(
          Array.from(panesRef.current.values()).map((r) => r.index),
        );
        let paneIndex = 2;
        while (usedIndices.has(paneIndex)) paneIndex += 1;

        const newPaneId = `pane-${nextPaneSeqRef.current++}`;
        const splitId = `split-${nextSplitSeqRef.current++}`;

        const runtime = createPaneRuntime(newPaneId, paneIndex, false, 'shell');
        const nextLayout = splitPaneNode(
          layoutRef.current,
          targetPaneId,
          newPaneId,
          direction,
          splitId,
          0.5,
        );
        layoutRef.current = nextLayout;
        setLayout(nextLayout);
        setPaneMeta((prev) => ({
          ...prev,
          [newPaneId]: { index: paneIndex, label: 'shell' },
        }));
        activePaneIdRef.current = newPaneId;
        setActivePaneId(newPaneId);
        onOutputLineCountChangeRef.current?.(0);
        setSpawningPane(true);

        const slug = getSessionWorkspaceSlug(sessionIdRef.current);
        const desiredCwd = homeDirRef.current
          ? `${homeDirRef.current}/labs/${slug}`
          : undefined;

        try {
          if (desiredCwd) {
            await vm.exec('sh', ['-c', `mkdir -p "$HOME/labs/${slug}"`], { timeout: 5000 }).catch(() => {});
          }

          let pty: Pty;
          try {
            pty = await vm.spawn(undefined, undefined, {
              cols: Math.max(20, runtime.term.cols || 80),
              rows: Math.max(6, runtime.term.rows || 24),
              ...(desiredCwd ? { cwd: desiredCwd } : {}),
            });
          } catch {
            pty = await vm.spawn(undefined, undefined, {
              cols: Math.max(20, runtime.term.cols || 80),
              rows: Math.max(6, runtime.term.rows || 24),
            });
            void pty.write(`cd "$HOME/labs/${slug}" 2>/dev/null; clear\n`).catch(() => {});
          }

          // Pane might have been closed before spawn resolved
          if (!panesRef.current.has(newPaneId) || kernelRef.current !== vm) {
            void pty.close().catch(() => {});
            return;
          }

          runtime.pty = pty;
          const ptsLabel = `pts/${pty.pts}`;
          runtime.label = ptsLabel;
          setPaneMeta((prev) =>
            prev[newPaneId]
              ? { ...prev, [newPaneId]: { index: paneIndex, label: ptsLabel } }
              : prev,
          );

          if (runtime.pendingInput.length > 0) {
            const queued = runtime.pendingInput.join('');
            runtime.pendingInput = [];
            void pty.write(queued).catch(() => {});
          }

          const reader = pty.output.getReader();
          let active = true;
          runtime.outputUnsub = () => {
            active = false;
            void reader.cancel().catch(() => {});
          };

          void (async () => {
            try {
              while (active) {
                const { value, done } = await reader.read();
                if (done || !active) break;
                if (value) {
                  writeToPaneTerm(runtime, value);
                  appendPaneBytes(runtime, value);
                }
              }
            } catch {
              // Stream closed on pty exit/close
            }
          })();

          void pty.ended
            .then((end) => {
              if (end.type !== 'closed' && panesRef.current.has(newPaneId)) {
                closePaneRef.current(newPaneId);
              }
            })
            .catch(() => {
              if (panesRef.current.has(newPaneId)) {
                closePaneRef.current(newPaneId);
              }
            });

          fitAllPanes();
          if (runtime.opened && activePaneIdRef.current === newPaneId) {
            focusOnDesktop(runtime);
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          writeLineToPrimary(`\r\n\x1b[31m[Split Pane] Failed to spawn shell: ${msg}\x1b[0m`);
          closePaneRef.current(newPaneId);
        } finally {
          setSpawningPane(false);
        }
      },
      [
        appendPaneBytes,
        bootState,
        createPaneRuntime,
        fitAllPanes,
        spawningPane,
        writeLineToPrimary,
        writeToPaneTerm,
      ],
    );

    const startSplitDrag = useCallback(
      (
        splitId: string,
        direction: SplitDirection,
        containerEl: HTMLDivElement | null,
      ) => {
        if (!containerEl) return;
        setDraggingSplitId(splitId);

        const updateFromPoint = (clientX: number, clientY: number) => {
          const rect = containerEl.getBoundingClientRect();
          const rawRatio =
            direction === 'vertical'
              ? rect.height > 0
                ? (clientY - rect.top) / rect.height
                : 0.5
              : rect.width > 0
                ? (clientX - rect.left) / rect.width
                : 0.5;
          setLayout((prev) => updateSplitRatio(prev, splitId, rawRatio));
        };

        const handleMouseMove = (ev: MouseEvent) => {
          updateFromPoint(ev.clientX, ev.clientY);
        };
        const handleTouchMove = (ev: TouchEvent) => {
          const touch = ev.touches[0];
          if (touch) updateFromPoint(touch.clientX, touch.clientY);
        };
        const stopDrag = () => {
          setDraggingSplitId(null);
          document.body.style.cursor = '';
          document.body.style.userSelect = '';
          window.removeEventListener('mousemove', handleMouseMove);
          window.removeEventListener('mouseup', stopDrag);
          window.removeEventListener('touchmove', handleTouchMove);
          window.removeEventListener('touchend', stopDrag);
          window.removeEventListener('touchcancel', stopDrag);
          fitAllPanes();
        };

        document.body.style.cursor = direction === 'vertical' ? 'row-resize' : 'col-resize';
        document.body.style.userSelect = 'none';
        window.addEventListener('mousemove', handleMouseMove);
        window.addEventListener('mouseup', stopDrag);
        window.addEventListener('touchmove', handleTouchMove, { passive: true });
        window.addEventListener('touchend', stopDrag);
        window.addEventListener('touchcancel', stopDrag);
      },
      [fitAllPanes],
    );

    const probeDiskFree = useCallback(
      async (vm: KernelHandle): Promise<void> => {
        try {
          const res = await vm.exec('sh', ['-c', 'df -h /home 2>/dev/null || df -h /'], {
            timeout: 5000,
          });
          const lines = res.stdout
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean);
          const dataLine = lines[lines.length - 1] || '';
          const parts = dataLine.split(/\s+/);
          if (parts.length >= 5) {
            const avail = parts[3];
            const pctMatch = /(\d+)%/.exec(parts[4]);
            const usedPct = pctMatch ? Number(pctMatch[1]) : 0;
            setDiskFree({ avail, usedPct });
            publishEnv({ diskFreeText: `${avail} free (${usedPct}% used)` });
          }
        } catch {
          // ignore
        }
      },
      [publishEnv],
    );

    const probeHomeDir = useCallback(async (vm: KernelHandle): Promise<void> => {
      try {
        const res = await vm.exec('sh', ['-c', 'printf %s "$HOME"'], { timeout: 4000 });
        const home = res.stdout.trim();
        homeDirRef.current = home.startsWith('/') ? home : null;
      } catch {
        homeDirRef.current = null;
      }
    }, []);

    const syncSessionWorkspace = useCallback(
      async (vm: KernelHandle, targetSessionId: string | null, announce = true) => {
        const slug = getSessionWorkspaceSlug(targetSessionId);
        const dir = getSessionWorkspaceDir(targetSessionId);
        try {
          await vm.exec('sh', ['-c', `mkdir -p "$HOME/labs/${slug}"`], { timeout: 5000 });
        } catch {
          // ignore
        }
        publishEnv({ workspaceDir: dir });
        if (lastWorkspaceSlugRef.current !== slug) {
          const hadPrev = lastWorkspaceSlugRef.current !== null;
          lastWorkspaceSlugRef.current = slug;
          if (announce && hadPrev) {
            writeLineToPrimary(
              `\r\n\x1b[90m─── ${
                localeRef.current === 'zh' ? '已切换会话工作区' : 'Workspace'
              }: ${dir} ───\x1b[0m`,
            );
          }
          // Move boot diagnostics into scrollback without clearing the reader's history.
          if (!hadPrev && !announce) {
            const primary = panesRef.current.get(PRIMARY_PANE_ID);
            if (primary) {
              writeToPaneTerm(primary, '\r\n'.repeat(primary.term.rows) + '\x1b[H');
              writeLineToPrimary(localeRef.current === 'zh'
                ? '\x1b[90mLinux 就绪 · 向上滚动查看启动日志\x1b[0m'
                : '\x1b[90mLinux ready · Scroll up for boot logs\x1b[0m');
            }
          }
          vm.write(`cd "$HOME/labs/${slug}"\n`);
        }
      },
      [publishEnv, writeLineToPrimary, writeToPaneTerm],
    );

    const probeInstalledTools = useCallback(
      async (vm: KernelHandle): Promise<string[]> => {
        try {
          const probeCmd = `for c in ${PROBE_TOOLS.join(' ')}; do command -v "$c" >/dev/null 2>&1 && echo "$c"; done`;
          const res = await vm.exec('sh', ['-c', probeCmd]);
          const found = res.stdout
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean);
          setInstalledTools(found);
          publishEnv({ installedTools: found });
          return found;
        } catch {
          return [];
        }
      },
      [publishEnv],
    );

    const stopKernel = useCallback(async () => {
      closeAllSecondaryPanes();
      const primary = panesRef.current.get(PRIMARY_PANE_ID);
      if (primary) {
        primary.outputUnsub?.();
        primary.outputUnsub = null;
      }
      homeDirRef.current = null;
      const existing = kernelRef.current;
      kernelRef.current = null;
      if (existing) {
        try {
          await existing.sync({ timeout: 2000 }).catch(() => {});
          await existing.stop();
        } catch {
          // ignore
        }
      }
    }, [closeAllSecondaryPanes]);

    const bootKernel = useCallback(
      async (chosenDistro: LabDistroChoice): Promise<KernelHandle | null> => {
        if (bootingPromiseRef.current) {
          return bootingPromiseRef.current;
        }

        const promise = (async (): Promise<KernelHandle | null> => {
          setErrorDetail(null);
          setInstalledTools([]);
          publishEnv({
            distro: chosenDistro,
            ready: false,
            installedTools: [],
            apkMirrorReady: false,
          });
          await stopKernel();

          setBootState('checking');
          setStatusNote(
            localeRef.current === 'zh'
              ? '正在检测浏览器 WebAssembly JSPI 支持...'
              : 'Checking browser WebAssembly JSPI support...',
          );

          const report = await checkSupport();
          setSupportReport(report);
          if (!report.ok) {
            setBootState('unsupported');
            setStatusNote(MESSAGES[localeRef.current].labUnsupported);
            writeLineToPrimary('\x1b[31mUnkernel cannot boot in this browser:\x1b[0m');
            for (const p of report.problems) {
              writeLineToPrimary(`  - ${p}`);
            }
            return null;
          }

          let activeDistro: LabDistroChoice = chosenDistro;
          let distroUrl: string | undefined;

          if (chosenDistro === 'alpine') {
            setBootState('downloading');
            setStatusNote(
              localeRef.current === 'zh'
                ? '正在本地准备 Alpine Linux 镜像 (~4 MB，仅首次下载)...'
                : 'Preparing Alpine Linux image on local host (~4 MB, cached once)...',
            );
            try {
              const prep = await api.prepareLabDistro('alpine');
              distroUrl = prep.url;
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              writeLineToPrimary(
                `\x1b[33m[Fallback] Alpine image unavailable (${msg}); booting offline Base Linux...\x1b[0m`,
              );
              activeDistro = 'base';
              setDistro('base');
            }
          }

          setBootState('booting');
          setStatusNote(
            activeDistro === 'alpine'
              ? localeRef.current === 'zh'
                ? '正在启动 Alpine Linux 内核...'
                : 'Booting Alpine Linux kernel...'
              : localeRef.current === 'zh'
                ? '正在启动基础 Linux 内核...'
                : 'Booting Base Linux kernel...',
          );

          const net =
            activeDistro === 'alpine'
              ? fetchRoutes(undefined, {
                  'dl-cdn.alpinelinux.org': (req) => {
                    const u = new URL(req.url);
                    return fetch(`/api/lab/apk${u.pathname}`, {
                      method: req.method,
                      credentials: 'same-origin',
                    });
                  },
                })
              : undefined;

          const guestCommands = {
            tutor: async (ctx: {
              args: readonly string[];
              stdin: ReadableStream<Uint8Array>;
              isTTY: { stdin: boolean };
            }) => {
              let piped = '';
              if (!ctx.isTTY.stdin) {
                try {
                  piped = (await new Response(ctx.stdin).text()).trim();
                } catch {
                  // ignore
                }
              }
              const question = ctx.args.join(' ').trim();
              const contextOutput = piped || getRecentOutput();
              onGuestAskTutorRef.current(question, contextOutput);
              return localeRef.current === 'zh'
                ? '[Socratic Lab] 已发送给左侧导师。\n'
                : '[Socratic Lab] Sent to tutor.\n';
            },
          };

          const baseOpts = {
            distro: distroUrl,
            net,
            commands: guestCommands,
            memoryMiB: 512,
            onProgress: (p: { stage: string }) => {
              if (p.stage === 'download') {
                setStatusNote(
                  localeRef.current === 'zh'
                    ? '正在加载 unkernel.wasm...'
                    : 'Downloading unkernel.wasm...',
                );
              } else if (p.stage === 'compile') {
                setStatusNote(
                  localeRef.current === 'zh'
                    ? '正在编译 Linux 内核 Wasm...'
                    : 'Compiling Linux kernel Wasm...',
                );
              } else if (p.stage === 'instantiate' || p.stage === 'start') {
                setStatusNote(
                  localeRef.current === 'zh'
                    ? '正在启动 Linux /init...'
                    : 'Starting Linux /init...',
                );
              }
            },
          };

          let vm: KernelHandle;
          try {
            if (activeDistro === 'alpine') {
              try {
                vm = await createKernel({
                  ...baseOpts,
                  disks: [
                    {
                      kind: 'data',
                      template: 'bundled',
                      backend: 'idb',
                      name: DATA_DISK_NAME,
                    },
                  ],
                });
              } catch {
                vm = await createKernel(baseOpts);
              }
            } else {
              vm = await createKernel(baseOpts);
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            setBootState('error');
            setErrorDetail(msg);
            setStatusNote(MESSAGES[localeRef.current].labError);
            writeLineToPrimary(`\r\n\x1b[31mUnkernel boot error: ${msg}\x1b[0m`);
            return null;
          }

          kernelRef.current = vm;
          const primary = panesRef.current.get(PRIMARY_PANE_ID);
          if (primary) {
            primary.outputLines = [];
            primary.partialLine = '';
          }
          onOutputLineCountChangeRef.current?.(0);

          const reader = vm.output.getReader();
          let active = true;
          if (primary) {
            primary.outputUnsub = () => {
              active = false;
              void reader.cancel().catch(() => {});
            };
          }

          void (async () => {
            try {
              while (active) {
                const { value, done } = await reader.read();
                if (done || !active) break;
                if (value && primary) {
                  writeToPaneTerm(primary, value);
                  appendPaneBytes(primary, value);
                }
              }
            } catch {
              // Stream closed on kernel stop
            }
          })();

          if (primary?.opened) {
            vm.resize(primary.term.cols, primary.term.rows);
          }

          void vm.exited.then((res) => {
            if (kernelRef.current === vm) {
              kernelRef.current = null;
              closeAllSecondaryPanes();
              setBootState('idle');
              setStatusNote(`Kernel exited (${res.kind}, code ${res.code})`);
              publishEnv({ ready: false });
              writeLineToPrimary(
                `\r\n\x1b[33m[Linux kernel exited: ${res.kind}, code ${res.code}]\x1b[0m`,
              );
            }
          });

          if (activeDistro === 'alpine') {
            let mirrorOk = false;
            try {
              await vm.exec('sh', [
                '-c',
                'printf "http://dl-cdn.alpinelinux.org/alpine/v3.24/main\\nhttp://dl-cdn.alpinelinux.org/alpine/v3.24/community\\n" | sudo tee /etc/apk/repositories >/dev/null',
              ]);
              mirrorOk = true;
            } catch {
              mirrorOk = false;
            }

            const existingTools = await probeInstalledTools(vm);
            await Promise.all([probeDiskFree(vm), probeHomeDir(vm)]);
            lastWorkspaceSlugRef.current = null;
            await syncSessionWorkspace(vm, sessionIdRef.current, false);
            publishEnv({
              distro: 'alpine',
              ready: true,
              installedTools: existingTools,
              apkMirrorReady: mirrorOk,
              workspaceDir: getSessionWorkspaceDir(sessionIdRef.current),
            });
            setBootState('ready');
            setStatusNote(
              existingTools.length > 0
                ? localeRef.current === 'zh'
                  ? `Alpine 就绪 · 已装: ${existingTools.slice(0, 6).join(', ')}`
                  : `Alpine live · Installed: ${existingTools.slice(0, 6).join(', ')}`
                : MESSAGES[localeRef.current].labAutoProvisionReady,
            );
          } else {
            const tools = await probeInstalledTools(vm);
            await Promise.all([probeDiskFree(vm), probeHomeDir(vm)]);
            lastWorkspaceSlugRef.current = null;
            await syncSessionWorkspace(vm, sessionIdRef.current, false);
            publishEnv({
              distro: 'base',
              ready: true,
              installedTools: tools,
              apkMirrorReady: false,
              workspaceDir: getSessionWorkspaceDir(sessionIdRef.current),
            });
            setBootState('ready');
            setStatusNote(
              localeRef.current === 'zh'
                ? '基础 Linux 运行中（离线 BusyBox）'
                : 'Base Linux live (offline BusyBox)',
            );
          }

          return vm;
        })().finally(() => {
          bootingPromiseRef.current = null;
        });

        bootingPromiseRef.current = promise;
        return promise;
      },
      [
        appendPaneBytes,
        closeAllSecondaryPanes,
        getRecentOutput,
        probeDiskFree,
        probeHomeDir,
        probeInstalledTools,
        publishEnv,
        stopKernel,
        syncSessionWorkspace,
        writeLineToPrimary,
        writeToPaneTerm,
      ],
    );

    // Switch isolated workspace folder automatically when active session changes (no VM reboot!)
    useEffect(() => {
      const vm = kernelRef.current;
      const dir = getSessionWorkspaceDir(sessionId);
      publishEnv({ workspaceDir: dir });
      if (vm && bootState === 'ready') {
        void syncSessionWorkspace(vm, sessionId, true);
      }
    }, [sessionId, bootState, publishEnv, syncSessionWorkspace]);

    // Auto-boot Alpine Linux on mount (fast boot; no forced package install until AI asks)
    useEffect(() => {
      const timer = setTimeout(() => {
        void bootKernel('alpine');
      }, 250);
      return () => clearTimeout(timer);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // AI-driven Unkernel auto-provisioning with detailed error capture for AI auto-diagnosis
    const provisionPlan = useCallback(
      (plan: LabSetupPlan): Promise<LabSetupResult> => {
        const run = async (): Promise<LabSetupResult> => {
          const validPkgs = (plan.packages ?? [])
            .map((p) => p.trim())
            .filter((p) => SAFE_PKG_REGEX.test(p))
            .slice(0, 12);
          const validCmds = (plan.commands ?? [])
            .map((c) => c.trim())
            .filter(Boolean)
            .slice(0, 8);

          if (validPkgs.length === 0 && validCmds.length === 0) {
            return { ok: true, plan };
          }

          let vm = kernelRef.current;
          if (distro !== 'alpine' && validPkgs.length > 0) {
            setDistro('alpine');
            vm = await bootKernel('alpine');
          } else if (!vm) {
            vm = await bootKernel(distro);
          }
          if (!vm) {
            return {
              ok: false,
              plan,
              error: 'Unkernel Linux VM is not available or failed to boot in this browser.',
            };
          }

          setIsProvisioning(true);
          const summary =
            plan.note ||
            (validPkgs.length > 0 ? validPkgs.join(', ') : validCmds[0].slice(0, 36));
          setStatusNote(
            localeRef.current === 'zh'
              ? `AI 自动配置环境: ${summary}...`
              : `AI provisioning: ${summary}...`,
          );
          writeLineToPrimary(
            `\r\n\x1b[36m[AI Auto-Setup] ${summary}${
              validPkgs.length > 0 ? ` (${validPkgs.join(' ')})` : ''
            }\x1b[0m`,
          );

          try {
            const slug = getSessionWorkspaceSlug(sessionIdRef.current);
            const parts: string[] = [
              `mkdir -p "$HOME/labs/${slug}"`,
              `cd "$HOME/labs/${slug}"`,
            ];
            if (validPkgs.length > 0) {
              parts.push(
                'printf "http://dl-cdn.alpinelinux.org/alpine/v3.24/main\\nhttp://dl-cdn.alpinelinux.org/alpine/v3.24/community\\n" | sudo tee /etc/apk/repositories >/dev/null',
              );
              parts.push(`sudo apk add --no-cache ${validPkgs.join(' ')}`);
            }
            for (const cmd of validCmds) {
              parts.push(cmd);
            }

            const res = await vm.exec('sh', ['-c', parts.join(' && ')], {
              timeout: 240000,
            });

            if (res.exitCode !== 0) {
              const stderr = (res.stderr || '').trim().slice(-2400);
              const stdout = (res.stdout || '').trim().slice(-1200);
              const detail = stderr || stdout || `exit ${res.exitCode}`;
              let diskFreeText: string | undefined;
              try {
                const df = await vm.exec('sh', ['-c', 'df -h / /home 2>/dev/null || df -h'], {
                  timeout: 5000,
                });
                diskFreeText = df.stdout.trim();
              } catch {
                // ignore
              }
              writeLineToPrimary(`\x1b[31m[AI Auto-Setup] failed: ${detail}\x1b[0m`);
              setStatusNote(
                localeRef.current === 'zh'
                  ? `环境配置失败 (exit ${res.exitCode}) · 正在交由 AI 分析`
                  : `Auto-setup failed (exit ${res.exitCode}) · Diagnosing with AI`,
              );
              return {
                ok: false,
                plan,
                exitCode: res.exitCode ?? undefined,
                stdout,
                stderr,
                error: detail,
                diskFree: diskFreeText,
              };
            }

            await vm.sync().catch(() => {});
            const found = await probeInstalledTools(vm);
            await probeDiskFree(vm);

            writeLineToPrimary(
              `\x1b[32m[AI Auto-Setup] ${
                localeRef.current === 'zh'
                  ? '依赖与练习环境已就绪！（已持久化保存）'
                  : 'Environment ready! (persisted)'
              }\x1b[0m`,
            );
            setStatusNote(
              found.length > 0
                ? localeRef.current === 'zh'
                  ? `Alpine 就绪 · 已装: ${found.slice(0, 6).join(', ')}`
                  : `Alpine live · Installed: ${found.slice(0, 6).join(', ')}`
                : MESSAGES[localeRef.current].labAutoProvisionReady,
            );
            return { ok: true, plan, exitCode: 0 };
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            let diskFreeText: string | undefined;
            try {
              const df = await vm.exec('sh', ['-c', 'df -h / /home 2>/dev/null || df -h'], {
                timeout: 5000,
              });
              diskFreeText = df.stdout.trim();
            } catch {
              // ignore
            }
            writeLineToPrimary(`\x1b[31m[AI Auto-Setup] ${msg}\x1b[0m`);
            setStatusNote(
              localeRef.current === 'zh'
                ? '环境配置异常 · 正在交由 AI 分析'
                : 'Auto-setup error · Diagnosing with AI',
            );
            return {
              ok: false,
              plan,
              error: msg,
              diskFree: diskFreeText,
            };
          } finally {
            setIsProvisioning(false);
          }
        };

        const queued = provisioningQueueRef.current.then(run, run);
        provisioningQueueRef.current = queued;
        return queued;
      },
      [bootKernel, distro, probeDiskFree, probeInstalledTools, writeLineToPrimary],
    );

    const removeSessionWorkspace = useCallback(
      async (targetSessionId: string) => {
        const vm = kernelRef.current;
        const slug = getSessionWorkspaceSlug(targetSessionId);
        if (!vm || slug === 'scratch') return;
        try {
          await vm.exec('sh', ['-c', `rm -rf "$HOME/labs/${slug}"`], { timeout: 8000 });
          await vm.sync({ timeout: 2000 }).catch(() => {});
          await probeDiskFree(vm);
        } catch {
          // Non-fatal cleanup error
        }
      },
      [probeDiskFree],
    );

    const handleResetDisk = useCallback(async () => {
      await stopKernel();
      try {
        await resetDataDisk({ name: DATA_DISK_NAME, backend: 'idb' });
      } catch {
        // ignore if disk wasn't created yet
      }
      writeLineToPrimary(
        `\r\n\x1b[33m[Practice Lab] ${
          localeRef.current === 'zh'
            ? '持久化磁盘已清空，正在重新启动...'
            : 'Persistent disk cleared, rebooting...'
        }\x1b[0m`,
      );
      void bootKernel(distro);
    }, [bootKernel, distro, stopKernel, writeLineToPrimary]);

    const writeToActivePane = useCallback((text: string) => {
      const active =
        panesRef.current.get(activePaneIdRef.current) ??
        panesRef.current.get(PRIMARY_PANE_ID);
      if (!active) return;
      if (active.isPrimary) {
        kernelRef.current?.write(text);
      } else if (active.pty) {
        void active.pty.write(text).catch(() => {});
      } else {
        active.pendingInput.push(text);
      }
      if (active.opened) {
        focusOnDesktop(active);
      }
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        async runCommand(command: string) {
          let vm = kernelRef.current;
          if (!vm) {
            vm = await bootKernel(distro);
            if (!vm) return;
            await new Promise((r) => setTimeout(r, 900));
          }
          const normalized = command.replace(/\r\n/g, '\n').trim();
          if (!normalized) return;
          writeToActivePane(`${normalized}\n`);
        },
        provisionPlan,
        removeSessionWorkspace,
        resetDisk: handleResetDisk,
        getRecentOutput,
        getEnvironment: () => envRef.current,
        focus() {
          const active =
            panesRef.current.get(activePaneIdRef.current) ??
            panesRef.current.get(PRIMARY_PANE_ID);
          if (active?.opened) {
            active.term.focus();
          }
        },
      }),
      [
        bootKernel,
        distro,
        getRecentOutput,
        handleResetDisk,
        provisionPlan,
        removeSessionWorkspace,
        writeToActivePane,
      ],
    );

    function handleClear() {
      const active =
        panesRef.current.get(activePaneIdRef.current) ??
        panesRef.current.get(PRIMARY_PANE_ID);
      if (!active) return;
      active.term.clear();
      active.outputLines = [];
      active.partialLine = '';
      onOutputLineCountChangeRef.current?.(0);
    }

    function handleFreshSandbox() {
      const vm = kernelRef.current;
      if (!vm) return;
      const slug = getSessionWorkspaceSlug(sessionIdRef.current);
      writeToActivePane(
        `rm -rf "$HOME/labs/${slug}" && mkdir -p "$HOME/labs/${slug}" && cd "$HOME/labs/${slug}" && pwd\n`,
      );
    }

    function handleDistroChange(next: LabDistroChoice) {
      setDistro(next);
      void bootKernel(next);
    }

    const canSplitMore = bootState === 'ready' && !spawningPane && paneCount < MAX_TERMINAL_PANES;

    const renderLayoutNode = (node: TerminalLayoutNode): ReactNode => {
      if (node.type === 'pane') {
        const isActive = activePaneId === node.id;
        const meta = paneMeta[node.id] ?? {
          index: node.id === PRIMARY_PANE_ID ? 1 : 2,
          label: node.id === PRIMARY_PANE_ID ? 'console' : 'shell',
        };
        const showMicroBar = paneCount > 1;

        return (
          <div
            key={node.id}
            onMouseDown={() => focusPane(node.id)}
            className={`relative flex h-full w-full min-h-0 min-w-0 flex-col overflow-hidden bg-[var(--bg-terminal)] ${
              showMicroBar && isActive
                ? 'ring-1 ring-inset ring-[var(--accent)]/45'
                : ''
            }`}
          >
            {showMicroBar && (
              <div
                className={`flex h-6 shrink-0 items-center justify-between gap-2 border-b border-[var(--hairline)] px-2 text-[11px] select-none ${
                  isActive
                    ? 'bg-[var(--bg-surface)] text-[var(--ink-primary)]'
                    : 'bg-[var(--bg-pane)]/75 text-[var(--ink-muted)]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-1.5 tabular-nums-mono">
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      isActive ? 'bg-[var(--accent)]' : 'bg-[var(--ink-muted)]/45'
                    }`}
                  />
                  <span className="font-semibold">#{meta.index}</span>
                  <span className="truncate opacity-80">{meta.label}</span>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    disabled={!canSplitMore}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleSplitPane(node.id, 'vertical');
                    }}
                    title={canSplitMore ? t.splitVertical : t.splitMaxReached}
                    aria-label={t.splitVertical}
                    className="ui-press inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ink-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)] disabled:opacity-35"
                  >
                    <SquareSplitVertical className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={!canSplitMore}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleSplitPane(node.id, 'horizontal');
                    }}
                    title={canSplitMore ? t.splitHorizontal : t.splitMaxReached}
                    aria-label={t.splitHorizontal}
                    className="ui-press inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ink-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)] disabled:opacity-35"
                  >
                    <SquareSplitHorizontal className="h-3 w-3" />
                  </button>
                  {node.id !== PRIMARY_PANE_ID && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        closePane(node.id);
                      }}
                      title={t.closePane}
                      aria-label={t.closePane}
                      className="ui-press inline-flex h-5 w-5 items-center justify-center rounded text-[var(--ink-muted)] hover:bg-[var(--status-err-bg)] hover:text-[var(--status-err-ink)]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div
              ref={(slot) => attachPaneHost(node.id, slot)}
              className="min-h-0 min-w-0 flex-1 overflow-hidden"
            />
          </div>
        );
      }

      const isVertical = node.direction === 'vertical';
      const firstPct = `${(node.ratio * 100).toFixed(2)}%`;
      const secondPct = `${((1 - node.ratio) * 100).toFixed(2)}%`;
      const isDragging = draggingSplitId === node.id;

      return (
        <div
          key={node.id}
          className={`flex h-full w-full min-h-0 min-w-0 overflow-hidden ${
            isVertical ? 'flex-col' : 'flex-row'
          }`}
        >
          <div
            style={isVertical ? { height: firstPct } : { width: firstPct }}
            className="min-h-0 min-w-0 shrink-0 overflow-hidden"
          >
            {renderLayoutNode(node.first)}
          </div>

          <div
            role="separator"
            aria-orientation={isVertical ? 'horizontal' : 'vertical'}
            onMouseDown={(e: ReactMouseEvent<HTMLDivElement>) => {
              e.preventDefault();
              startSplitDrag(
                node.id,
                node.direction,
                e.currentTarget.parentElement as HTMLDivElement | null,
              );
            }}
            onTouchStart={(e: ReactTouchEvent<HTMLDivElement>) => {
              startSplitDrag(
                node.id,
                node.direction,
                e.currentTarget.parentElement as HTMLDivElement | null,
              );
            }}
            className={`group relative shrink-0 bg-[var(--hairline-strong)] transition-colors ${
              isVertical ? 'h-px w-full cursor-row-resize' : 'h-full w-px cursor-col-resize'
            }`}
          >
            <div
              className={`absolute z-10 transition-colors duration-150 ${
                isVertical ? 'inset-x-0 -top-1 -bottom-1' : 'inset-y-0 -right-1 -left-1'
              } ${
                isDragging
                  ? 'bg-[var(--accent)]/55'
                  : 'bg-transparent group-hover:bg-[var(--accent)]/30'
              }`}
            />
          </div>

          <div
            style={isVertical ? { height: secondPct } : { width: secondPct }}
            className="min-h-0 min-w-0 flex-1 overflow-hidden"
          >
            {renderLayoutNode(node.second)}
          </div>
        </div>
      );
    };

    const statusDotColor =
      bootState === 'ready' && !isProvisioning
        ? 'bg-emerald-400'
        : bootState === 'booting' ||
            bootState === 'downloading' ||
            bootState === 'checking' ||
            bootState === 'provisioning' ||
            isProvisioning
          ? 'bg-amber-400 animate-pulse'
          : bootState === 'error' || bootState === 'unsupported'
            ? 'bg-red-400'
            : 'bg-zinc-500';

    return (
      <section className="@container flex h-full w-full flex-col bg-[var(--bg-terminal)]">
        {/* Aligned h-12 Single-Row Lab Header */}
        <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--hairline)] bg-[var(--bg-pane)] px-3.5">
          <div className="flex min-w-0 items-center gap-2">
            <TerminalSquare className="size-6 shrink-0 rounded-md bg-[var(--status-ok-bg)] p-1 text-[var(--status-ok-ink)]" />
            <span className="shrink-0 whitespace-nowrap text-[13.5px] font-semibold tracking-tight text-[var(--ink-primary)]">
              {t.labTitle}
            </span>
            <span
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--bg-surface)] px-1.5 py-1 text-xs text-[var(--ink-secondary)]"
              title={statusNote}
            >
              {isProvisioning ? (
                <Loader2 className="h-3 w-3 animate-spin text-[var(--status-warn-ink)]" />
              ) : (
                <span className={`h-2 w-2 rounded-full ${statusDotColor}`} />
              )}
              <span className="hidden @min-[550px]:inline">
                {isProvisioning || bootState === 'provisioning'
                  ? t.labProvisioning
                  : bootState === 'ready'
                    ? t.labLive
                    : bootState === 'booting' ||
                        bootState === 'downloading' ||
                        bootState === 'checking'
                      ? t.labBooting
                      : bootState === 'unsupported'
                        ? t.labUnsupported
                        : bootState === 'error'
                          ? t.labError
                          : t.labStopped}
              </span>
            </span>

            {/* Custom Sleek Distro Popover Pill */}
            <div ref={distroMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setDistroMenuOpen((v) => !v)}
                aria-expanded={distroMenuOpen}
                aria-label="Linux distro"
                className="ui-press inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--bg-surface)] px-2 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)]"
              >
                <span>{distro === 'alpine' ? 'Alpine' : 'Base'}</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-[var(--ink-muted)] transition-transform duration-200 ${
                    distroMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {distroMenuOpen && (
                <div className="ui-popover-down absolute top-full left-0 z-40 mt-1.5 w-60 rounded-xl bg-[var(--bg-elevated)] p-1.5 shadow-2xl ring-1 ring-[var(--hairline-strong)]">
                  {(
                    [
                      { id: 'alpine' as const, name: 'Alpine Linux', desc: t.distroAlpine },
                      { id: 'base' as const, name: 'Base Linux', desc: t.distroBase },
                    ] as const
                  ).map((item) => {
                    const active = distro === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setDistroMenuOpen(false);
                          if (item.id !== distro) handleDistroChange(item.id);
                        }}
                        className={`ui-press flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-2 text-left ${
                          active
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                            : 'text-[var(--ink-primary)] hover:bg-[var(--bg-surface)]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold">{item.name}</div>
                          <div className="mt-0.5 text-xs text-[var(--ink-muted)]">{item.desc}</div>
                        </div>
                        {active && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Quiet Ghost Icon Group + Split Button + Send to Tutor Pill */}
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              disabled={!canSplitMore}
              onClick={() => void handleSplitPane(activePaneIdRef.current, 'vertical')}
              className="ui-press inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)] disabled:opacity-40"
              title={paneCount >= MAX_TERMINAL_PANES ? t.splitMaxReached : t.splitVertical}
              aria-label={t.splitVertical}
            >
              <SquareSplitVertical className="h-3.5 w-3.5" />
            </button>

            <details
              className="relative"
              onBlur={event => {
                if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
              }}
              onKeyDown={event => {
                if (event.key !== 'Escape') return;
                event.currentTarget.open = false;
                event.currentTarget.querySelector('summary')?.focus();
              }}
            >
              <summary
                aria-label={locale === 'zh' ? '终端操作' : 'Terminal actions'}
                className="flex size-8 cursor-pointer list-none items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-surface)]"
              >
                <Ellipsis className="size-4" />
              </summary>
              <div
                className="ui-popover-down absolute top-full -right-10 z-30 mt-2 flex w-48 flex-col rounded-xl bg-[var(--bg-elevated)] p-1.5 text-xs shadow-xl ring-1 ring-[var(--hairline-strong)]"
                onClick={event => {
                  if ((event.target as Element).closest('button')) event.currentTarget.closest('details')!.open = false;
                }}
              >
                <button type="button" className="lab-action" onClick={handleClear}>
                  <Eraser /> {t.clear}
                </button>
                <button type="button" className="lab-action" onClick={() => void bootKernel(distro)}>
                  {bootState === 'ready' ? <RotateCcw /> : <Play />}
                  {bootState === 'ready' ? t.reboot : t.boot}
                </button>
                <hr className="my-1 border-[var(--hairline)]" />
                <button
                  type="button"
                  className="lab-action"
                  disabled={bootState !== 'ready'}
                  onClick={handleFreshSandbox}
                  title={t.freshSandboxTitle}
                >
                  <FolderX /> {locale === 'zh' ? '清空会话目录' : 'Reset workspace'}
                </button>
                {distro === 'alpine' && (
                  <button
                    type="button"
                    className="lab-action text-[var(--status-err-ink)]"
                    onClick={() => void handleResetDisk()}
                    title={t.resetDiskTitle}
                  >
                    <HardDrive /> {t.resetDisk}
                  </button>
                )}
              </div>
            </details>

            <div className="mx-1 h-4 w-px bg-[var(--hairline)]" />

            <button
              type="button"
              onClick={() => onShareOutput(getRecentOutput())}
              className="ui-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)]"
              title={t.sendToTutorTitle}
              aria-label={t.sendToTutor}
            >
              <SendToBack className="h-3.5 w-3.5 text-[var(--accent-ink)]" />
              <span className="hidden @min-[410px]:inline">{t.sendToTutor}</span>
            </button>
          </div>
        </div>

        {/* Status / Diagnostics bar with isolated workspace & live disk free meter */}
        <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-[var(--hairline)] bg-[var(--bg-terminal)] px-3.5 text-xs text-[var(--ink-muted)]">
          <div className="flex min-w-0 items-center gap-1.5">
            <Cpu className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
            <span className="truncate">{statusNote}</span>
          </div>
          <div className="flex shrink-0 items-center gap-2.5 tabular-nums-mono text-xs">
            <span
              className="hidden text-[var(--ink-secondary)] sm:inline"
              title={getSessionWorkspaceDir(sessionId)}
            >
              {getSessionWorkspaceDir(sessionId)}
            </span>
            {diskFree && (
              <span
                className={
                  diskFree.usedPct >= 85 ? 'text-[var(--status-warn-ink)]' : 'text-[var(--ink-muted)]'
                }
                title={`Disk ${diskFree.usedPct}% used`}
              >
                {diskFree.avail} free
              </span>
            )}
            <span className="text-[var(--ink-muted)]">
              {installedTools.length > 0 ? `${installedTools.length} tools` : 'aarch64'}
            </span>
          </div>
        </div>

        {/* Unsupported / Error banner */}
        {(bootState === 'unsupported' || errorDetail) && (
          <div className="border-b border-[var(--hairline)] bg-[var(--status-err-bg)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--status-err-ink)]">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="space-y-1">
                {bootState === 'unsupported' && supportReport ? (
                  <>
                    <div className="font-semibold">{t.labUnsupportedTitle}</div>
                    <div>
                      {supportReport.problems.join('; ')}. {t.labUnsupportedHint}
                    </div>
                  </>
                ) : (
                  <div>{errorDetail}</div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Multi-pane tmux-like xterm.js workspace */}
        <div className="min-h-0 flex-1 overflow-hidden">{renderLayoutNode(layout)}</div>

        {/* Guest `tutor` command hint footer (aligned h-9 with Sidebar footer, formatted code pills) */}
        <div className="flex h-9 shrink-0 items-center gap-1.5 overflow-hidden border-t border-[var(--hairline)] bg-[var(--bg-pane)] px-3.5 text-xs text-[var(--ink-muted)]">
          <span className="shrink-0">{locale === 'zh' ? '快捷命令' : 'CLI'}</span>
          <code className="shrink-0 rounded bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-xs text-[var(--ink-primary)]">
            {locale === 'zh' ? 'tutor 问题' : 'tutor <q>'}
          </code>
          <span className="shrink-0 text-[var(--ink-muted)]">·</span>
          <code className="shrink-0 rounded bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-xs text-[var(--ink-primary)]">
            {locale === 'zh' ? '命令 | tutor' : 'cmd | tutor'}
          </code>
        </div>
      </section>
    );
  },
);
