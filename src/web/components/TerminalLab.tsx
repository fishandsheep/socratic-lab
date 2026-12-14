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
  Cpu,
  DatabaseBackup,
  Eraser,
  FolderSync,
  Loader2,
  PackagePlus,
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
  LabPresetId,
  Locale,
} from '../../shared/types.js';
import { api } from '../api.js';
import { LAB_PRESETS, MESSAGES } from '../i18n.js';

export type LabDistroChoice = 'alpine' | 'base';

export interface TerminalLabHandle {
  runCommand: (command: string) => Promise<void>;
  installPreset: (presetId: LabPresetId) => Promise<boolean>;
  getRecentOutput: () => string;
  getEnvironment: () => LabEnvironmentState;
  focus: () => void;
}

interface TerminalLabProps {
  locale: Locale;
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
const PROBE_TOOLS = ['git', 'python3', 'gcc', 'make', 'jq', 'curl', 'bash', 'tree'];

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
    const localeRef = useRef(locale);
    const onGuestAskTutorRef = useRef(onGuestAskTutor);
    const envRef = useRef<LabEnvironmentState>({
      distro: 'alpine',
      ready: false,
      installedTools: [],
      activePresets: [],
      apkMirrorReady: false,
    });

    localeRef.current = locale;
    onGuestAskTutorRef.current = onGuestAskTutor;

    const [distro, setDistro] = useState<LabDistroChoice>('alpine');
    const [bootState, setBootState] = useState<BootState>('idle');
    const [statusNote, setStatusNote] = useState<string>(t.labBooting);
    const [supportReport, setSupportReport] = useState<SupportReport | null>(null);
    const [errorDetail, setErrorDetail] = useState<string | null>(null);
    const [installedTools, setInstalledTools] = useState<string[]>([]);
    const [installingPreset, setInstallingPreset] = useState<LabPresetId | null>(null);
    const [apkMirrorReady, setApkMirrorReady] = useState(false);

    const publishEnv = useCallback(
      (patch: Partial<LabEnvironmentState>) => {
        const next: LabEnvironmentState = {
          ...envRef.current,
          ...patch,
        };
        const activePresets = LAB_PRESETS.filter((p) =>
          next.installedTools.includes(p.probeBin),
        ).map((p) => p.id);
        next.activePresets = activePresets;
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

    const installPresetOnVm = useCallback(
      async (vm: KernelHandle, presetId: LabPresetId, quiet = false): Promise<boolean> => {
        const preset = LAB_PRESETS.find((p) => p.id === presetId);
        if (!preset) return false;

        setInstallingPreset(presetId);
        const label = preset.label[localeRef.current];
        setStatusNote(
          localeRef.current === 'zh'
            ? `正在安装 ${label} (${preset.packages.join(', ')})...`
            : `Installing ${label} (${preset.packages.join(', ')})...`,
        );
        if (!quiet) {
          termRef.current?.writeln(
            `\r\n\x1b[36m[Practice Lab] ${
              localeRef.current === 'zh' ? '正在安装' : 'Installing'
            } ${label}: apk add ${preset.packages.join(' ')}...\x1b[0m`,
          );
        }

        try {
          const repoSetup =
            'printf "http://dl-cdn.alpinelinux.org/alpine/v3.24/main\\nhttp://dl-cdn.alpinelinux.org/alpine/v3.24/community\\n" | sudo tee /etc/apk/repositories >/dev/null';
          const parts = [
            repoSetup,
            `sudo apk add --no-cache ${preset.packages.join(' ')}`,
          ];
          if (preset.initScript) {
            parts.push(preset.initScript);
          }

          const res = await vm.exec('sh', ['-c', parts.join(' && ')], {
            timeout: 120000,
          });

          if (res.exitCode !== 0) {
            const detail = (res.stderr || res.stdout || `exit ${res.exitCode}`).trim();
            termRef.current?.writeln(`\x1b[31m[Practice Lab] apk failed: ${detail}\x1b[0m`);
            setStatusNote(
              localeRef.current === 'zh'
                ? `${label} 安装失败`
                : `Failed to install ${label}`,
            );
            return false;
          }

          await vm.sync().catch(() => {});
          await probeInstalledTools(vm);

          termRef.current?.writeln(
            `\x1b[32m[Practice Lab] ${label} ${
              localeRef.current === 'zh' ? '已就绪！（已持久化保存）' : 'ready! (persisted)'
            }\x1b[0m`,
          );
          setStatusNote(
            localeRef.current === 'zh'
              ? `Alpine Linux 运行中 · ${label} 已就绪`
              : `Alpine Linux live · ${label} ready`,
          );
          return true;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          termRef.current?.writeln(`\x1b[31m[Practice Lab] ${msg}\x1b[0m`);
          return false;
        } finally {
          setInstallingPreset(null);
        }
      },
      [probeInstalledTools],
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
          background: '#0b0b0e',
          foreground: '#e4e4e7',
          cursor: '#f59e0b',
          selectionBackground: 'rgba(245, 158, 11, 0.25)',
          black: '#18181b',
          brightBlack: '#52525b',
          red: '#f87171',
          green: '#34d399',
          yellow: '#fbbf24',
          blue: '#60a5fa',
          magenta: '#c084fc',
          cyan: '#22d3ee',
          white: '#f4f4f5',
        },
        scrollback: 2500,
      });

      const fit = new FitAddon();
      term.loadAddon(fit);
      term.open(el);
      fit.fit();

      term.writeln('\x1b[33mSocratic Lab · Unkernel Practice Lab\x1b[0m');
      term.writeln(
        '\x1b[90mLinux 7.x WebAssembly Kernel · Alpine + Local APK Mirror + `tutor` command\x1b[0m',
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
        try {
          fit.fit();
        } catch {
          // Ignore fit errors when hidden
        }
      });
      observer.observe(el);

      return () => {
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
          setApkMirrorReady(false);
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
            term?.writeln(
              `\x1b[90m${
                localeRef.current === 'zh'
                  ? '正在本地缓存 Alpine Linux 镜像...'
                  : 'Preparing Alpine Linux image locally...'
              }\x1b[0m`,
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

          // Local caching Alpine APK mirror through our Hono server (works on localhost AND HTTPS tunnels!)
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

          // Guest `tutor` command so learners can ask the Tutor straight from the Linux shell!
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
            memoryMiB: 256,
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
                // Fall back to ephemeral RAM overlay if IndexedDB disk is locked by another tab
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
            setBootState('provisioning');
            setStatusNote(
              localeRef.current === 'zh'
                ? '正在配置本地 apk 镜像与基础学习工具...'
                : 'Configuring local apk mirror & checking starter tools...',
            );

            // Point apk to our local caching HTTP mirror route
            try {
              await vm.exec('sh', [
                '-c',
                'printf "http://dl-cdn.alpinelinux.org/alpine/v3.24/main\\nhttp://dl-cdn.alpinelinux.org/alpine/v3.24/community\\n" | sudo tee /etc/apk/repositories >/dev/null',
              ]);
              setApkMirrorReady(true);
            } catch {
              setApkMirrorReady(false);
            }

            const existingTools = await probeInstalledTools(vm);
            publishEnv({
              distro: 'alpine',
              ready: true,
              installedTools: existingTools,
              apkMirrorReady: true,
            });
            setBootState('ready');

            // Auto-provision Git starter toolkit on first boot if not already persisted!
            if (!existingTools.includes('git')) {
              setStatusNote(
                localeRef.current === 'zh'
                  ? '首次初始化：正在自动安装 Git 工具套件（安装后将持久化保存）...'
                  : 'First-time setup: installing Git toolkit (persisted for future sessions)...',
              );
              void installPresetOnVm(vm, 'git', false);
            } else {
              setStatusNote(
                localeRef.current === 'zh'
                  ? `Alpine Linux 运行中 · 已就绪: ${existingTools.join(', ')}`
                  : `Alpine Linux live · Ready: ${existingTools.join(', ')}`,
              );
            }
          } else {
            const tools = await probeInstalledTools(vm);
            publishEnv({
              distro: 'base',
              ready: true,
              installedTools: tools,
              apkMirrorReady: false,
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
        installPresetOnVm,
        onOutputLineCountChange,
        probeInstalledTools,
        publishEnv,
        stopKernel,
      ],
    );

    // Auto-boot Alpine Linux on mount
    useEffect(() => {
      const timer = setTimeout(() => {
        void bootKernel('alpine');
      }, 250);
      return () => clearTimeout(timer);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const handleInstallPreset = useCallback(
      async (presetId: LabPresetId): Promise<boolean> => {
        if (distro !== 'alpine') {
          setDistro('alpine');
          const vm = await bootKernel('alpine');
          if (!vm) return false;
          return installPresetOnVm(vm, presetId);
        }
        let vm = kernelRef.current;
        if (!vm) {
          vm = await bootKernel('alpine');
          if (!vm) return false;
        }
        if (envRef.current.activePresets.includes(presetId)) {
          return true;
        }
        return installPresetOnVm(vm, presetId);
      },
      [bootKernel, distro, installPresetOnVm],
    );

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
        installPreset: handleInstallPreset,
        getRecentOutput,
        getEnvironment: () => envRef.current,
        focus() {
          termRef.current?.focus();
        },
      }),
      [bootKernel, distro, getRecentOutput, handleInstallPreset],
    );

    function handleClear() {
      termRef.current?.clear();
      outputLinesRef.current = [];
      partialLineRef.current = '';
      onOutputLineCountChange?.(0);
    }

    async function handleResetDisk() {
      await stopKernel();
      try {
        await resetDataDisk({ name: DATA_DISK_NAME, backend: 'idb' });
      } catch {
        // ignore if disk wasn't created yet
      }
      termRef.current?.writeln(
        `\r\n\x1b[33m[Practice Lab] ${
          locale === 'zh' ? '持久化磁盘已清空，正在重新启动...' : 'Persistent disk cleared, rebooting...'
        }\x1b[0m`,
      );
      void bootKernel(distro);
    }

    function handleFreshSandbox() {
      const vm = kernelRef.current;
      if (!vm) return;
      vm.write('rm -rf ~/sandbox && mkdir -p ~/sandbox && cd ~/sandbox && pwd\n');
      termRef.current?.focus();
    }

    function handleDistroChange(next: LabDistroChoice) {
      setDistro(next);
      void bootKernel(next);
    }

    const statusDotColor =
      bootState === 'ready' && !installingPreset
        ? 'bg-emerald-400'
        : bootState === 'booting' ||
            bootState === 'downloading' ||
            bootState === 'checking' ||
            bootState === 'provisioning' ||
            Boolean(installingPreset)
          ? 'bg-amber-400 animate-pulse'
          : bootState === 'error' || bootState === 'unsupported'
            ? 'bg-red-400'
            : 'bg-zinc-500';

    return (
      <section className="flex h-full w-full flex-col bg-[#0b0b0e]">
        {/* Lab Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/90 bg-zinc-950 px-3 py-2.5">
          <div className="flex items-center gap-2">
            <TerminalSquare className="h-4 w-4 text-emerald-400" />
            <span className="text-xs font-semibold text-zinc-100">{t.labTitle}</span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-300">
              <span className={`h-1.5 w-1.5 rounded-full ${statusDotColor}`} />
              {installingPreset || bootState === 'provisioning'
                ? t.labProvisioning
                : bootState === 'ready'
                  ? t.labLive
                  : bootState === 'booting' || bootState === 'downloading' || bootState === 'checking'
                    ? t.labBooting
                    : bootState === 'unsupported'
                      ? t.labUnsupported
                      : bootState === 'error'
                        ? t.labError
                        : t.labStopped}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <select
              value={distro}
              onChange={(e) => handleDistroChange(e.target.value as LabDistroChoice)}
              className="max-w-[165px] truncate rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200 outline-none focus:border-zinc-600"
              aria-label="Linux distro"
            >
              <option value="alpine">{t.distroAlpine}</option>
              <option value="base">{t.distroBase}</option>
            </select>

            <button
              type="button"
              onClick={() => void bootKernel(distro)}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 transition hover:bg-zinc-800 hover:text-zinc-100"
              title={bootState === 'ready' ? t.reboot : t.boot}
            >
              {bootState === 'ready' ? (
                <RotateCcw className="h-3 w-3" />
              ) : (
                <Play className="h-3 w-3 text-emerald-400" />
              )}
              <span className="hidden sm:inline">
                {bootState === 'ready' ? t.reboot : t.boot}
              </span>
            </button>

            {distro === 'alpine' && (
              <button
                type="button"
                onClick={() => void handleResetDisk()}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-200"
                title={t.resetDiskTitle}
              >
                <DatabaseBackup className="h-3 w-3" />
              </button>
            )}

            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-200"
              title={t.clear}
            >
              <Eraser className="h-3 w-3" />
            </button>

            <button
              type="button"
              onClick={() => onShareOutput(getRecentOutput())}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-300 transition hover:bg-amber-500/20"
              title={t.sendToTutorTitle}
            >
              <SendToBack className="h-3 w-3" />
              <span>{t.sendToTutor}</span>
            </button>
          </div>
        </div>

        {/* One-Click Learning Toolkits Bar (Alpine) */}
        {distro === 'alpine' && (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-zinc-900 bg-zinc-950/90 px-3 py-1.5">
            <span className="text-[10px] font-medium text-zinc-500">{t.labToolsLabel}</span>
            {LAB_PRESETS.map((preset) => {
              const isInstalled = installedTools.includes(preset.probeBin);
              const isInstalling = installingPreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={isInstalling || bootState !== 'ready' || !apkMirrorReady}
                  onClick={() => void handleInstallPreset(preset.id)}
                  title={preset.description[locale]}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium transition disabled:opacity-50 ${
                    isInstalled
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-amber-500/40 hover:text-amber-300'
                  }`}
                >
                  {isInstalling ? (
                    <Loader2 className="h-2.5 w-2.5 animate-spin text-amber-400" />
                  ) : isInstalled ? (
                    <Check className="h-2.5 w-2.5 text-emerald-400" />
                  ) : (
                    <PackagePlus className="h-2.5 w-2.5 text-zinc-400" />
                  )}
                  <span>{preset.label[locale]}</span>
                </button>
              );
            })}
            <button
              type="button"
              disabled={bootState !== 'ready'}
              onClick={handleFreshSandbox}
              title={t.freshSandboxTitle}
              className="ml-auto inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10px] font-medium text-zinc-300 transition hover:border-sky-500/40 hover:text-sky-300 disabled:opacity-50"
            >
              <FolderSync className="h-2.5 w-2.5 text-sky-400" />
              <span>{t.freshSandbox}</span>
            </button>
          </div>
        )}

        {/* Status / Diagnostics bar */}
        <div className="flex items-center justify-between border-b border-zinc-900 bg-zinc-950/60 px-3 py-1 text-[11px] text-zinc-500">
          <div className="flex items-center gap-1.5 truncate">
            <Cpu className="h-3 w-3 shrink-0 text-zinc-600" />
            <span className="truncate">{statusNote}</span>
          </div>
          <span className="shrink-0 font-mono text-[10px] text-zinc-600">
            aarch64 · wasm
          </span>
        </div>

        {/* Unsupported / Error banner */}
        {(bootState === 'unsupported' || errorDetail) && (
          <div className="border-b border-red-500/30 bg-red-950/30 px-3 py-2.5 text-xs text-red-200">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <div className="space-y-1">
                {bootState === 'unsupported' && supportReport ? (
                  <>
                    <div className="font-medium">{t.labUnsupportedTitle}</div>
                    <div className="text-[11px] text-red-300/90">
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

        {/* Guest `tutor` command hint footer */}
        <div className="border-t border-zinc-900 bg-zinc-950/90 px-3 py-1 text-[10px] text-zinc-500">
          {t.labHint}
        </div>
      </section>
    );
  },
);
