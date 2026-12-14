import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';

export interface JsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

export interface JsonRpcMessage {
  jsonrpc?: string;
  id?: string | number;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: JsonRpcError;
}

export type NotificationHandler = (method: string, params: unknown) => void;
export type ServerRequestHandler = (
  method: string,
  params: unknown,
  id: string | number,
) => Promise<unknown>;

interface PendingRequest {
  method: string;
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
}

export interface JsonRpcClientOptions {
  command: string;
  args: string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  includeJsonRpcField?: boolean;
  onExit?: (code: number | null, signal: NodeJS.Signals | null, stderr: string) => void;
}

/**
 * Bidirectional line-delimited JSON-RPC client over stdio.
 * Used by both ACP (`agy acp`, `opencode acp`) and Codex App Server (`codex app-server`).
 */
export class StdioJsonRpcClient {
  private readonly proc: ChildProcessWithoutNullStreams;
  private readonly includeJsonRpcField: boolean;
  private readonly pending = new Map<string | number, PendingRequest>();
  private notificationHandlers = new Set<NotificationHandler>();
  private serverRequestHandler: ServerRequestHandler | null = null;
  private nextId = 1;
  private buffer = '';
  private stderrTail = '';
  private closed = false;

  constructor(options: JsonRpcClientOptions) {
    this.includeJsonRpcField = options.includeJsonRpcField ?? true;
    this.proc = spawn(options.command, options.args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (chunk: string) => {
      this.handleStdout(chunk);
    });

    this.proc.stderr.setEncoding('utf8');
    this.proc.stderr.on('data', (chunk: string) => {
      this.stderrTail = (this.stderrTail + chunk).slice(-4000);
    });

    this.proc.on('error', (err) => {
      this.rejectAll(new Error(`Failed to spawn ${options.command}: ${err.message}`));
    });

    this.proc.on('exit', (code, signal) => {
      this.closed = true;
      const reason = `Agent process "${options.command}" exited (code=${code}, signal=${signal})${
        this.stderrTail.trim() ? `: ${this.stderrTail.trim().slice(-300)}` : ''
      }`;
      this.rejectAll(new Error(reason));
      options.onExit?.(code, signal, this.stderrTail);
    });
  }

  get isAlive(): boolean {
    return !this.closed && !this.proc.killed;
  }

  onNotification(handler: NotificationHandler): () => void {
    this.notificationHandlers.add(handler);
    return () => {
      this.notificationHandlers.delete(handler);
    };
  }

  setServerRequestHandler(handler: ServerRequestHandler): void {
    this.serverRequestHandler = handler;
  }

  private writeMessage(payload: Record<string, unknown>): void {
    if (this.closed || !this.proc.stdin.writable) {
      throw new Error('JSON-RPC transport is closed');
    }
    const envelope = this.includeJsonRpcField
      ? { jsonrpc: '2.0', ...payload }
      : payload;
    this.proc.stdin.write(`${JSON.stringify(envelope)}\n`);
  }

  request<T = unknown>(
    method: string,
    params?: unknown,
    timeoutMs = 0,
  ): Promise<T> {
    if (this.closed) {
      return Promise.reject(new Error(`Transport closed before calling ${method}`));
    }

    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error(`JSON-RPC request "${method}" timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }

      this.pending.set(id, {
        method,
        resolve: resolve as (v: unknown) => void,
        reject,
        timer,
      });

      try {
        this.writeMessage(
          params === undefined ? { id, method } : { id, method, params },
        );
      } catch (err) {
        if (timer) clearTimeout(timer);
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  notify(method: string, params?: unknown): void {
    this.writeMessage(params === undefined ? { method } : { method, params });
  }

  private handleStdout(chunk: string): void {
    this.buffer += chunk;
    let newlineIndex: number;
    while ((newlineIndex = this.buffer.indexOf('\n')) !== -1) {
      const line = this.buffer.slice(0, newlineIndex).trim();
      this.buffer = this.buffer.slice(newlineIndex + 1);
      if (!line) continue;

      let msg: JsonRpcMessage;
      try {
        msg = JSON.parse(line) as JsonRpcMessage;
      } catch {
        // Ignore non-JSON diagnostic lines on stdout if any
        continue;
      }
      this.dispatch(msg);
    }
  }

  private dispatch(msg: JsonRpcMessage): void {
    const hasId = msg.id !== undefined && msg.id !== null;
    const hasMethod = typeof msg.method === 'string';

    // 1. Response to our outgoing request
    if (hasId && !hasMethod) {
      const pending = this.pending.get(msg.id!);
      if (!pending) return;
      this.pending.delete(msg.id!);
      if (pending.timer) clearTimeout(pending.timer);

      if (msg.error) {
        pending.reject(
          new Error(
            `JSON-RPC error on "${pending.method}" (${msg.error.code}): ${msg.error.message}`,
          ),
        );
      } else {
        pending.resolve(msg.result);
      }
      return;
    }

    // 2. Server-initiated request (e.g., tool permission / approval)
    if (hasId && hasMethod) {
      const id = msg.id!;
      const method = msg.method!;
      if (!this.serverRequestHandler) {
        this.safeWrite({
          id,
          error: { code: -32601, message: `Unhandled client method: ${method}` },
        });
        return;
      }

      Promise.resolve(this.serverRequestHandler(method, msg.params, id))
        .then((result) => {
          this.safeWrite({ id, result: result ?? {} });
        })
        .catch((err: unknown) => {
          this.safeWrite({
            id,
            error: {
              code: -32000,
              message: err instanceof Error ? err.message : String(err),
            },
          });
        });
      return;
    }

    // 3. Server notification
    if (hasMethod) {
      for (const handler of this.notificationHandlers) {
        try {
          handler(msg.method!, msg.params);
        } catch {
          // Protect dispatch loop from listener errors
        }
      }
    }
  }

  private safeWrite(payload: Record<string, unknown>): void {
    try {
      if (!this.closed) this.writeMessage(payload);
    } catch {
      // Ignore write failures during shutdown
    }
  }

  private rejectAll(err: Error): void {
    for (const [id, pending] of this.pending) {
      if (pending.timer) clearTimeout(pending.timer);
      pending.reject(err);
      this.pending.delete(id);
    }
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.rejectAll(new Error('JSON-RPC client closed'));
    try {
      this.proc.stdin.end();
    } catch {
      // ignore
    }
    this.proc.kill('SIGTERM');
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        try {
          this.proc.kill('SIGKILL');
        } catch {
          // ignore
        }
        resolve();
      }, 1500);
      this.proc.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
}
