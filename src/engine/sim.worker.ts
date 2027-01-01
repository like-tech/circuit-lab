/// <reference lib="webworker" />

import createNgspiceModule from '@o.z/ngspice-wasm';
import { appUrl } from '../lib/base';
import { parseWrdata } from '../lib/waveform';
import type {
  SimChunkMessage,
  SimIncrementalRequest,
  SimIncrementalResponse,
  SimRequest,
  SimResponse,
  SimWorkerRequest,
} from './protocol';
import { SPINIT } from './spinit';

const MEMINFO =
  'MemTotal:        2097152 kB\nMemFree:         2097152 kB\nMemAvailable:    2097152 kB\n';
const SPICEINIT = [
  'set filetype=ascii',
  'set wr_singlescale',
  'set wr_vecnames',
  'set numdgt=10',
  '',
].join('\n');

const scope = self as unknown as DedicatedWorkerGlobalScope;
const MAX_LOG_CHARS = 20_000;

function trimLog(text: string): string {
  return text.length > MAX_LOG_CHARS ? `${text.slice(0, MAX_LOG_CHARS)}\n…(log truncated)` : text;
}

function parseSpiceNumber(raw: string | undefined): number | null {
  if (!raw) return null;
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)([a-zµ]*)$/i.exec(raw.trim());
  if (!match) {
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  }
  const suffix = match[2].toLowerCase();
  const scales: Record<string, number> = {
    '': 1,
    f: 1e-15,
    p: 1e-12,
    n: 1e-9,
    u: 1e-6,
    µ: 1e-6,
    m: 1e-3,
    k: 1e3,
    meg: 1e6,
    g: 1e9,
    t: 1e12,
    mil: 25.4e-6,
  };
  const scale = scales[suffix];
  return scale ? Number(match[1]) * scale : null;
}

function parseTranStop(netlist: string): number {
  const line = netlist
    .split(/\r?\n/)
    .map((candidate) => candidate.trim())
    .find((candidate) => /^\.tran\b/i.test(candidate));
  if (!line) return 5e-3;
  const tokens = line.split(/\s+/);
  const stop = parseSpiceNumber(tokens[2]);
  return stop && stop > 0 ? stop : 5e-3;
}

function prepareFilesystem(
  module: Awaited<ReturnType<typeof createNgspiceModule>>,
  deck: string,
  path: string,
): void {
  const FS = module.FS;
  FS.mkdirTree('/proc');
  FS.writeFile('/proc/meminfo', MEMINFO);
  FS.mkdirTree('/usr/local/share/ngspice/scripts');
  FS.writeFile('/usr/local/share/ngspice/scripts/spinit', SPINIT);
  FS.mkdirTree('/work');
  FS.writeFile('/work/.spiceinit', SPICEINIT);
  FS.writeFile(path, deck);
  FS.chdir('/work');
}

function invokeMain(
  module: Awaited<ReturnType<typeof createNgspiceModule>>,
  args: string[],
): number {
  const savedStack = module.stackSave();
  const pointers: number[] = [];
  for (const arg of args) {
    const length = module.lengthBytesUTF8(arg) + 1;
    const pointer = module.stackAlloc(length);
    module.stringToUTF8(arg, pointer, length);
    pointers.push(pointer);
  }
  const argv = module.stackAlloc(args.length * 4);
  pointers.forEach((pointer, index) => {
    module.HEAP32[argv / 4 + index] = pointer;
  });

  let exitCode = 0;
  try {
    const code = module._main(args.length, argv);
    if (typeof code === 'number') exitCode = code;
  } catch (error) {
    if (error && typeof error === 'object' && (error as { name?: string }).name === 'ExitStatus') {
      exitCode = Number((error as { status?: number }).status ?? 0);
    } else {
      throw error;
    }
  } finally {
    module.stackRestore(savedStack);
  }
  return exitCode;
}

async function runDeck(deck: string): Promise<SimResponse> {
  const started = performance.now();
  const stdout: string[] = [];
  const stderr: string[] = [];
  let module: Awaited<ReturnType<typeof createNgspiceModule>> | null = null;

  try {
    module = await createNgspiceModule({
      noInitialRun: true,
      noExitRuntime: true,
      print: (line: string) => stdout.push(line),
      printErr: (line: string) => stderr.push(line),
    });

    const FS = module.FS;
    FS.mkdirTree('/proc');
    FS.writeFile('/proc/meminfo', MEMINFO);
    FS.mkdirTree('/usr/local/share/ngspice/scripts');
    FS.writeFile('/usr/local/share/ngspice/scripts/spinit', SPINIT);
    FS.mkdirTree('/work');
    FS.writeFile('/work/.spiceinit', SPICEINIT);
    FS.writeFile('/work/deck.cir', deck);
    FS.chdir('/work');

    let exitCode = 0;
    try {
      exitCode = invokeMain(module, ['ngspice', '-b', '/work/deck.cir']);
    } catch (error) {
      stderr.push(`*** JavaScript exception: ${String(error)} ***`);
      exitCode = 134;
    }

    let csv: string | null = null;
    try {
      csv = module.FS.readFile('/work/out.csv', { encoding: 'utf8' }) as string;
    } catch {
      csv = null;
    }

    const error = exitCode !== 0 ? `ngspice 退出码 ${exitCode}` : csv ? null : '仿真未生成波形数据';

    return {
      id: 0,
      ok: exitCode === 0 && csv !== null,
      csv,
      stdout: trimLog(stdout.join('\n')),
      stderr: trimLog(stderr.join('\n')),
      durationMs: Math.round(performance.now() - started),
      error,
    };
  } catch (error) {
    return {
      id: 0,
      ok: false,
      csv: null,
      stdout: trimLog(stdout.join('\n')),
      stderr: trimLog(stderr.join('\n')),
      durationMs: Math.round(performance.now() - started),
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

interface CommandStep {
  kind: 'command';
  line: string;
}

interface CaptureStep {
  kind: 'capture';
  index: number;
}

type IncrementalStep = CommandStep | CaptureStep;

function readControl(id: number): {
  runId?: number;
  paused?: boolean;
  delayMs?: number;
  cancelled?: boolean;
} {
  try {
    const xhr = new XMLHttpRequest();
    // A synchronous request to the app's service worker is a same-origin,
    // static-hosting-safe control channel for the worker that is currently
    // blocked inside the synchronous ngspice main loop.
    xhr.open('GET', `${appUrl('__run-control')}?id=${id}&t=${Date.now()}`, false);
    xhr.send();
    if (xhr.status >= 200 && xhr.status < 300 && xhr.responseText) {
      return JSON.parse(xhr.responseText) as {
        runId?: number;
        paused?: boolean;
        delayMs?: number;
        cancelled?: boolean;
      };
    }
  } catch {
    // No controller or no service worker (e.g. dev mode): run at full speed.
  }
  return {};
}

async function runIncremental(request: SimIncrementalRequest): Promise<SimIncrementalResponse> {
  const started = performance.now();
  const stdout: string[] = [];
  const stderr: string[] = [];
  const chunkCount = Math.min(160, Math.max(8, Math.round(request.chunkCount ?? 80)));
  const tstop = parseTranStop(request.netlist);
  const vectorList = request.nodes.length
    ? request.nodes.map((node) => `v(${node})`).join(' ')
    : 'all';

  const steps: IncrementalStep[] = [];
  for (let index = 0; index < chunkCount; index += 1) {
    const time = tstop * ((index + 1) / chunkCount);
    steps.push({ kind: 'command', line: `stop when time=${time.toExponential(9)}` });
  }
  steps.push({ kind: 'command', line: 'run' });
  for (let index = 0; index < chunkCount; index += 1) {
    steps.push({
      kind: 'command',
      line: `wrdata /work/part-${index}.csv ${vectorList}`,
    });
    steps.push({ kind: 'command', line: `echo READY_${index}` });
    steps.push({ kind: 'capture', index });
    steps.push({
      kind: 'command',
      line: index === chunkCount - 1 ? 'quit' : 'resume',
    });
  }

  let module: Awaited<ReturnType<typeof createNgspiceModule>> | null = null;
  let stepIndex = 0;
  let line = '';
  let linePos = 0;
  let lastRows = 0;
  let lastCsv: string | null = null;
  let captured = 0;
  let cancelRequested = false;
  let quitSent = false;

  function capture(index: number): void {
    if (!module) return;
    let csv: string;
    try {
      csv = module.FS.readFile(`/work/part-${index}.csv`, { encoding: 'utf8' }) as string;
    } catch {
      return;
    }
    try {
      const wave = parseWrdata(csv);
      const total = wave.columns[0]?.length ?? 0;
      if (total <= lastRows) return;
      const start = lastRows;
      const columns = wave.columns.map((column) => column.slice(start));
      const tStart = wave.columns[0]?.[start] ?? 0;
      const tEnd = wave.columns[0]?.[total - 1] ?? 0;
      lastRows = total;
      lastCsv = csv;
      captured += 1;
      const chunk: SimChunkMessage = {
        id: request.id,
        kind: 'chunk',
        header: wave.header,
        columns,
        rows: total,
        tStart,
        tEnd,
        elapsedMs: Math.round(performance.now() - started),
      };
      scope.postMessage(chunk);
    } catch {
      // A partial file can be incomplete when the simulation stops at a
      // breakpoint; ignore this capture and keep the previous waveform.
    }
  }

  function waitForControl(): void {
    const waitStarted = performance.now();
    for (;;) {
      const control = readControl(request.id);
      if (control.runId !== undefined && control.runId !== request.id) {
        cancelRequested = true;
        return;
      }
      if (control.cancelled) {
        cancelRequested = true;
        return;
      }
      const delay = Math.max(0, Math.min(2000, Number(control.delayMs) || 0));
      if (!control.paused && performance.now() - waitStarted >= delay) return;
      // The worker is inside the synchronous ngspice main loop. Polling a
      // same-origin localStorage flag is a synchronous pause channel from
      // the main thread without requiring SharedArrayBuffer/cross-origin
      // isolation, which a static/PWA build cannot guarantee.
      const until = performance.now() + 8;
      while (performance.now() < until) {
        // busy wait briefly, then poll again
      }
    }
  }

  function stdin(): number | null {
    if (linePos < line.length) return line.charCodeAt(linePos++);
    if (cancelRequested && !quitSent) {
      quitSent = true;
      stepIndex = steps.length;
      line = 'quit\n';
      linePos = 0;
      return stdin();
    }
    if (stepIndex >= steps.length) return null;
    const step = steps[stepIndex];
    stepIndex += 1;
    if (step.kind === 'command') {
      line = `${step.line}\n`;
      linePos = 0;
      return stdin();
    }
    capture(step.index);
    waitForControl();
    return stdin();
  }

  try {
    module = await createNgspiceModule({
      noInitialRun: true,
      noExitRuntime: true,
      print: (output: string) => stdout.push(output),
      printErr: (output: string) => stderr.push(output),
      stdin,
    });

    prepareFilesystem(module, request.netlist, '/work/incremental.cir');

    let exitCode = 0;
    try {
      exitCode = invokeMain(module, ['ngspice', '-i', '/work/incremental.cir']);
    } catch (error) {
      if (error && typeof error === 'object' && (error as { name?: string }).name !== 'ExitStatus') {
        stderr.push(`*** JavaScript exception: ${String(error)} ***`);
        exitCode = 134;
      }
    }

    const error = cancelRequested
      ? '仿真已停止'
      : exitCode !== 0
        ? `ngspice 退出码 ${exitCode}`
        : captured > 0
          ? null
          : '仿真未生成波形数据';

    return {
      id: request.id,
      kind: 'incremental',
      ok: captured > 0 && !cancelRequested && exitCode === 0,
      csv: lastCsv,
      stdout: trimLog(stdout.join('\n')),
      stderr: trimLog(stderr.join('\n')),
      durationMs: Math.round(performance.now() - started),
      error,
    };
  } catch (error) {
    return {
      id: request.id,
      kind: 'incremental',
      ok: false,
      csv: null,
      stdout: trimLog(stdout.join('\n')),
      stderr: trimLog(stderr.join('\n')),
      durationMs: Math.round(performance.now() - started),
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

scope.onmessage = async (event: MessageEvent<SimWorkerRequest>) => {
  const request = event.data;
  if ('kind' in request && request.kind === 'incremental') {
    const result = await runIncremental(request);
    scope.postMessage(result);
    return;
  }
  const result = await runDeck((request as SimRequest).deck);
  scope.postMessage({ ...result, id: request.id });
};
