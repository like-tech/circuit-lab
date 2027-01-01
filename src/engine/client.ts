import type {
  SimChunkMessage,
  SimIncrementalRequest,
  SimRequest,
  SimResponse,
  SimResult,
} from './protocol';

type Pending = {
  resolve: (result: SimResult) => void;
  reject: (error: Error) => void;
  onChunk?: (chunk: SimChunkMessage) => void;
};

export interface IncrementalControl {
  paused?: boolean;
  delayMs?: number;
  cancelled?: boolean;
}

function postControl(message: unknown): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.controller?.postMessage(message);
}

export class SimulationClient {
  private worker: Worker;
  private sequence = 0;
  private pending = new Map<number, Pending>();

  constructor() {
    this.worker = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (event: MessageEvent<SimResponse | SimChunkMessage>) => {
      const message = event.data;
      const request = this.pending.get(message.id);
      if (!request) return;
      if ('kind' in message && message.kind === 'chunk') {
        request.onChunk?.(message);
        return;
      }
      const response = message as SimResponse;
      this.pending.delete(response.id);
      if (!response.ok || !response.csv) {
        const details = [response.error, response.stderr, response.stdout]
          .filter(Boolean)
          .join('\n')
          .trim();
        request.reject(new Error(details || '仿真失败'));
        return;
      }
      request.resolve({
        csv: response.csv,
        stdout: response.stdout,
        stderr: response.stderr,
        durationMs: response.durationMs,
      });
    };
    this.worker.onerror = (event) => {
      const error = new Error(event.message || '仿真 Worker 异常');
      for (const request of this.pending.values()) request.reject(error);
      this.pending.clear();
    };
  }

  run(deck: string): Promise<SimResult> {
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const request: SimRequest = { id, deck };
      this.worker.postMessage(request);
    });
  }

  runIncremental(
    netlist: string,
    nodes: string[],
    chunkCount: number,
    onChunk: (chunk: SimChunkMessage) => void,
    initialDelayMs = 0,
  ): { id: number; promise: Promise<SimResult> } {
    const id = ++this.sequence;
    this.setIncrementalControl(id, { paused: false, delayMs: initialDelayMs });
    const promise = new Promise<SimResult>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onChunk });
      const request: SimIncrementalRequest = { id, kind: 'incremental', netlist, nodes, chunkCount };
      this.worker.postMessage(request);
    });
    return { id, promise };
  }

  setIncrementalControl(id: number, control: IncrementalControl): void {
    postControl({
      type: 'circuit-lab-run-control',
      id,
      control: { runId: id, ...control },
    });
  }

  clearIncrementalControl(id: number): void {
    postControl({ type: 'circuit-lab-run-control-clear', id });
  }

  terminate(): void {
    this.worker.terminate();
    for (const [id, request] of this.pending) {
      this.clearIncrementalControl(id);
      request.reject(new Error('仿真已终止'));
    }
    this.pending.clear();
  }
}
