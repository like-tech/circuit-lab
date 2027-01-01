export interface SimRequest {
  id: number;
  deck: string;
}

export interface SimIncrementalRequest {
  id: number;
  kind: 'incremental';
  netlist: string;
  nodes: string[];
  chunkCount?: number;
}

export type SimWorkerRequest = SimRequest | SimIncrementalRequest;

export interface SimChunkMessage {
  id: number;
  kind: 'chunk';
  header: string[];
  columns: number[][];
  rows: number;
  tStart: number;
  tEnd: number;
  elapsedMs: number;
}

export interface SimResponse {
  id: number;
  ok: boolean;
  csv: string | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  error: string | null;
}

export interface SimIncrementalResponse extends SimResponse {
  kind: 'incremental';
}

export interface SimResult {
  csv: string;
  stdout: string;
  stderr: string;
  durationMs: number;
}
