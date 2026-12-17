import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Cpu,
  Eraser,
  FolderX,
  HardDrive,
  Loader2,
  Play,
  RotateCcw,
  SendToBack,
  TerminalSquare,
} from 'lucide-react';
import {
  checkSupport,
  createKernel,
  fetchRoutes,
  resetDataDisk,
  type KernelHandle,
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
    const containerRef = useRef<HTMLDivElement | null>(null);
    const termRef = useRef<XTerm | null>(null);
    const fitRef = useRef<FitAddon | null>(null);
    const kernelRef = useRef<KernelHandle | null>(null);
    const outputUnsubRef = useRef<(() => void) | null>(null);
    const decoderRef = useRef(new TextDecoder());
    const outputLinesRef = useRef<string[]>([]);
    const partialLineRef = useRef('');
    const bootingPromiseRef = useRef<Promise<KernelHandle | null> | null>(null);
    const provisioningQueueRef = useRef<Promise<LabSetupResult>>(
      Promise.resolve({ ok: true, plan: { packages: [] } }),
    );
    const localeRef = useRef(locale);
    const sessionIdRef = useRef<string | null>(sessionId);
    const lastWorkspaceSlugRef = useRef<string | null>(null);
    const onGuestAskTutorRef = useRef(onGuestAskTutor);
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

    const appendCapturedBytes = useCallback(
      (bytes: Uint8Array) => {
        const text = stripAnsi(decoderRef.current.decode(bytes, { stream: true }));
        if (!text) return;
        const combined = partialLineRef.current + text;
        const parts = combined.split('\n');
        partialLineRef.current = parts.pop() ?? '';
        if (parts.length > 0) {
          outputLinesRef.current.push(...parts);
          if (outputLinesRef.current.length > 180) {
            outputLinesRef.current = outputLinesRef.current.slice(-180);
          }
          onOutputLineCountChange?.(outputLinesRef.current.length);
        }
      },
      [onOutputLineCountChange],
    );

    const getRecentOutput = useCallback(() => {
      const lines = [...outputLinesRef.current];
      if (partialLineRef.current.trim()) {
        lines.push(partialLineRef.current);
      }
      return lines.slice(-90).join('\n').trim();
    }, []);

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
          // BusyBox/Alpine df -h columns: Filesystem Size Used Available Use% Mounted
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
            termRef.current?.writeln(
              `\r\n\x1b[90m─── ${
                localeRef.current === 'zh' ? '已切换会话工作区' : 'Workspace'
              }: ${dir} ───\x1b[0m`,
            );
          }
          vm.write(`cd "$HOME/labs/${slug}"\n`);
        }
      },
      [publishEnv],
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

    // Initialize xterm.js once
    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;

      const term = new XTerm({
        cursorBlink: true,
        fontSize: 13,
        lineHeight: 1.35,
        fontFamily:
          'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
        theme: {
          ...XTERM_THEMES[
            document.documentElement.getAttribute('data-theme') === 'light'
              ? 'light'
              : 'dark'
          ],
        },
        scrollback: 2500,
      });

      // Live-switch the terminal palette when the app theme toggles
      const themeObserver = new MutationObserver(() => {
        const mode =
          document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
        term.options.theme = { ...XTERM_THEMES[mode] };
      });
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme'],
      });

      const fit = new FitAddon();
      term.loadAddon(fit);
      term.open(el);
      fit.fit();

      term.writeln('\x1b[33mSocratic Lab · Unkernel Practice Lab\x1b[0m');
      term.writeln(
        '\x1b[90mLinux 7.x WebAssembly Kernel · AI Auto-Provisioned Alpine + `tutor` command\x1b[0m',
      );
      term.writeln('');

      const dataDisp = term.onData((data) => {
        kernelRef.current?.write(data);
      });

      const resizeDisp = term.onResize(({ cols, rows }) => {
        kernelRef.current?.resize(cols, rows);
      });

      termRef.current = term;
      fitRef.current = fit;

      const observer = new ResizeObserver(() => {
        if (!termRef.current || !el.isConnected || el.clientWidth === 0 || el.clientHeight === 0) {
          return;
        }
        try {
          fit.fit();
        } catch {
          // Ignore fit errors when hidden or disposed
        }
      });
      observer.observe(el);

      return () => {
        themeObserver.disconnect();
        observer.disconnect();
        dataDisp.dispose();
        resizeDisp.dispose();
        outputUnsubRef.current?.();
        void kernelRef.current?.stop();
        kernelRef.current = null;
        term.dispose();
        termRef.current = null;
        fitRef.current = null;
      };
    }, []);

    // Re-fit when panel becomes visible
    useEffect(() => {
      if (visible && fitRef.current) {
        const id = requestAnimationFrame(() => {
          try {
            fitRef.current?.fit();
            if (termRef.current && kernelRef.current) {
              kernelRef.current.resize(termRef.current.cols, termRef.current.rows);
            }
          } catch {
            // ignore
          }
        });
        return () => cancelAnimationFrame(id);
      }
    }, [visible]);

    const stopKernel = useCallback(async () => {
      outputUnsubRef.current?.();
      outputUnsubRef.current = null;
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
    }, []);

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

          const term = termRef.current;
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
            term?.writeln('\x1b[31mUnkernel cannot boot in this browser:\x1b[0m');
            for (const p of report.problems) {
              term?.writeln(`  - ${p}`);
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
              term?.writeln(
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
                ? '[Socratic Lab] 已发送给左侧苏格拉底导师。\n'
                : '[Socratic Lab] Sent to Socratic Tutor.\n';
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
            term?.writeln(`\r\n\x1b[31mUnkernel boot error: ${msg}\x1b[0m`);
            return null;
          }

          kernelRef.current = vm;
          outputLinesRef.current = [];
          partialLineRef.current = '';
          onOutputLineCountChange?.(0);

          const reader = vm.output.getReader();
          let active = true;
          outputUnsubRef.current = () => {
            active = false;
            void reader.cancel().catch(() => {});
          };

          void (async () => {
            try {
              while (active) {
                const { value, done } = await reader.read();
                if (done || !active) break;
                if (value) {
                  termRef.current?.write(value);
                  appendCapturedBytes(value);
                }
              }
            } catch {
              // Stream closed on kernel stop
            }
          })();

          if (termRef.current) {
            vm.resize(termRef.current.cols, termRef.current.rows);
          }

          void vm.exited.then((res) => {
            if (kernelRef.current === vm) {
              kernelRef.current = null;
              setBootState('idle');
              setStatusNote(`Kernel exited (${res.kind}, code ${res.code})`);
              publishEnv({ ready: false });
              termRef.current?.writeln(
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
            await probeDiskFree(vm);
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
            await probeDiskFree(vm);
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
        appendCapturedBytes,
        getRecentOutput,
        onOutputLineCountChange,
        probeDiskFree,
        probeInstalledTools,
        publishEnv,
        stopKernel,
        syncSessionWorkspace,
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
          termRef.current?.writeln(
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
              let diskFree: string | undefined;
              try {
                const df = await vm.exec('sh', ['-c', 'df -h / /home 2>/dev/null || df -h'], {
                  timeout: 5000,
                });
                diskFree = df.stdout.trim();
              } catch {
                // ignore
              }
              termRef.current?.writeln(`\x1b[31m[AI Auto-Setup] failed: ${detail}\x1b[0m`);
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
                diskFree,
              };
            }

            await vm.sync().catch(() => {});
            const found = await probeInstalledTools(vm);
            await probeDiskFree(vm);

            termRef.current?.writeln(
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
            let diskFree: string | undefined;
            try {
              const df = await vm.exec('sh', ['-c', 'df -h / /home 2>/dev/null || df -h'], {
                timeout: 5000,
              });
              diskFree = df.stdout.trim();
            } catch {
              // ignore
            }
            termRef.current?.writeln(`\x1b[31m[AI Auto-Setup] ${msg}\x1b[0m`);
            setStatusNote(
              localeRef.current === 'zh'
                ? `环境配置异常 · 正在交由 AI 分析`
                : `Auto-setup error · Diagnosing with AI`,
            );
            return {
              ok: false,
              plan,
              error: msg,
              diskFree,
            };
          } finally {
            setIsProvisioning(false);
          }
        };

        const queued = provisioningQueueRef.current.then(run, run);
        provisioningQueueRef.current = queued;
        return queued;
      },
      [bootKernel, distro, probeDiskFree, probeInstalledTools],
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
      termRef.current?.writeln(
        `\r\n\x1b[33m[Practice Lab] ${
          localeRef.current === 'zh'
            ? '持久化磁盘已清空，正在重新启动...'
            : 'Persistent disk cleared, rebooting...'
        }\x1b[0m`,
      );
      void bootKernel(distro);
    }, [bootKernel, distro, stopKernel]);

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
          vm.write(`${normalized}\n`);
          termRef.current?.focus();
        },
        provisionPlan,
        removeSessionWorkspace,
        resetDisk: handleResetDisk,
        getRecentOutput,
        getEnvironment: () => envRef.current,
        focus() {
          termRef.current?.focus();
        },
      }),
      [
        bootKernel,
        distro,
        getRecentOutput,
        handleResetDisk,
        provisionPlan,
        removeSessionWorkspace,
      ],
    );

    function handleClear() {
      termRef.current?.clear();
      outputLinesRef.current = [];
      partialLineRef.current = '';
      onOutputLineCountChange?.(0);
    }

    function handleFreshSandbox() {
      const vm = kernelRef.current;
      if (!vm) return;
      const slug = getSessionWorkspaceSlug(sessionIdRef.current);
      vm.write(
        `rm -rf "$HOME/labs/${slug}" && mkdir -p "$HOME/labs/${slug}" && cd "$HOME/labs/${slug}" && pwd\n`,
      );
      termRef.current?.focus();
    }

    function handleDistroChange(next: LabDistroChoice) {
      setDistro(next);
      void bootKernel(next);
    }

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
      <section className="flex h-full w-full flex-col bg-[var(--bg-terminal)]">
        {/* Aligned h-12 Single-Row Lab Header */}
        <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--hairline)] bg-[var(--bg-pane)] px-3.5">
          <div className="flex min-w-0 items-center gap-2">
            <TerminalSquare className="h-4 w-4 shrink-0 text-[var(--status-ok-ink)]" />
            <span className="shrink-0 whitespace-nowrap text-[13.5px] font-semibold tracking-tight text-[var(--ink-primary)]">
              {t.labTitle}
            </span>
            <span
              className="inline-flex shrink-0 items-center gap-1.5 text-xs text-[var(--ink-secondary)] 2xl:rounded-full 2xl:bg-[var(--bg-surface)] 2xl:px-2 2xl:py-0.5"
              title={statusNote}
            >
              {isProvisioning ? (
                <Loader2 className="h-3 w-3 animate-spin text-[var(--status-warn-ink)]" />
              ) : (
                <span className={`h-2 w-2 rounded-full ${statusDotColor}`} />
              )}
              <span className="hidden 2xl:inline">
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

          {/* Quiet Ghost Icon Group + Send to Tutor Pill */}
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => void bootKernel(distro)}
              className="ui-press inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]"
              title={bootState === 'ready' ? t.reboot : t.boot}
              aria-label={bootState === 'ready' ? t.reboot : t.boot}
            >
              {bootState === 'ready' ? (
                <RotateCcw className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5 text-[var(--status-ok-ink)]" />
              )}
            </button>

            <button
              type="button"
              disabled={bootState !== 'ready'}
              onClick={handleFreshSandbox}
              className="ui-press inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)] disabled:opacity-40"
              title={t.freshSandboxTitle}
              aria-label={t.freshSandboxTitle}
            >
              <FolderX className="h-3.5 w-3.5" />
            </button>

            {distro === 'alpine' && (
              <button
                type="button"
                onClick={() => void handleResetDisk()}
                className="ui-press inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]"
                title={t.resetDiskTitle}
                aria-label={t.resetDiskTitle}
              >
                <HardDrive className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={handleClear}
              className="ui-press inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]"
              title={t.clear}
              aria-label={t.clear}
            >
              <Eraser className="h-3.5 w-3.5" />
            </button>

            <div className="mx-1 h-4 w-px bg-[var(--hairline)]" />

            <button
              type="button"
              onClick={() => onShareOutput(getRecentOutput())}
              className="ui-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)]"
              title={t.sendToTutorTitle}
            >
              <SendToBack className="h-3.5 w-3.5 text-[var(--accent-ink)]" />
              <span>{t.sendToTutor}</span>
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

        {/* xterm.js mount point */}
        <div ref={containerRef} className="min-h-0 flex-1 overflow-hidden" />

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
