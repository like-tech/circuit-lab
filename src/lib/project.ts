import { isCircuitId, type CircuitId } from '../circuits';
import type { Schematic } from '../schematic/types';

export const PROJECT_FILE_FORMAT = 'circuit-lab-project';
export const PROJECT_FILE_VERSION = 1;
export const PROJECT_FILE_EXTENSION = '.cjsim';

export interface DemoProject {
  format: typeof PROJECT_FILE_FORMAT;
  version: typeof PROJECT_FILE_VERSION;
  mode: 'demo';
  circuitId: CircuitId;
  params: Record<string, number>;
  savedAt?: string;
}

export interface NetlistProject {
  format: typeof PROJECT_FILE_FORMAT;
  version: typeof PROJECT_FILE_VERSION;
  mode: 'netlist';
  netlist: {
    text: string;
    sourceName: string;
  };
  savedAt?: string;
}

export interface SchematicProject {
  format: typeof PROJECT_FILE_FORMAT;
  version: typeof PROJECT_FILE_VERSION;
  mode: 'schematic';
  schematic: Schematic;
  directives: string;
  sourceName: string;
  savedAt?: string;
}

export type ProjectFile = DemoProject | NetlistProject | SchematicProject;

export function parseProjectFile(text: string): ProjectFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('工程文件不是有效的 JSON。');
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('工程文件内容无效。');
  const candidate = parsed as Partial<ProjectFile> & {
    params?: unknown;
    netlist?: unknown;
    schematic?: unknown;
    directives?: unknown;
    sourceName?: unknown;
  };
  if (candidate.format !== PROJECT_FILE_FORMAT || candidate.version !== PROJECT_FILE_VERSION) {
    throw new Error('不是 Circuit Lab Phase 1 工程文件（格式或版本不匹配）。');
  }
  if (candidate.mode === 'demo') {
    if (!isCircuitId(candidate.circuitId)) throw new Error('工程中的电路类型无效。');
    return {
      format: PROJECT_FILE_FORMAT,
      version: PROJECT_FILE_VERSION,
      mode: 'demo',
      circuitId: candidate.circuitId,
      params: (candidate.params as Record<string, number>) ?? {},
      savedAt: candidate.savedAt,
    };
  }
  if (candidate.mode === 'netlist') {
    const netlist = candidate.netlist as { text?: unknown; sourceName?: unknown } | undefined;
    if (!netlist || typeof netlist.text !== 'string') throw new Error('工程中的网表内容无效。');
    return {
      format: PROJECT_FILE_FORMAT,
      version: PROJECT_FILE_VERSION,
      mode: 'netlist',
      netlist: {
        text: netlist.text,
        sourceName: typeof netlist.sourceName === 'string' ? netlist.sourceName : 'netlist.cir',
      },
      savedAt: candidate.savedAt,
    };
  }
  if (candidate.mode === 'schematic') {
    const schematic = candidate.schematic as Schematic | undefined;
    if (
      !schematic ||
      !Array.isArray(schematic.components) ||
      !Array.isArray(schematic.wires) ||
      !Array.isArray(schematic.flags)
    ) {
      throw new Error('工程中的原理图内容无效。');
    }
    return {
      format: PROJECT_FILE_FORMAT,
      version: PROJECT_FILE_VERSION,
      mode: 'schematic',
      schematic,
      directives: typeof candidate.directives === 'string' ? candidate.directives : '.tran 1u 5m',
      sourceName: typeof candidate.sourceName === 'string' ? candidate.sourceName : 'schematic.asc',
      savedAt: candidate.savedAt,
    };
  }
  throw new Error('工程文件的模式无效。');
}
