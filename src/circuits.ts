import { formatTime, formatWithUnit, spiceValue } from './lib/units';
import {
  column,
  isTimeWaveform,
  lastValue,
  windowStats,
  type Waveform,
} from './lib/waveform';

export type CircuitId = 'rc' | 'diode';

export interface ParamSpec {
  key: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  hint?: string;
}

export interface Measurement {
  label: string;
  value: string;
  hint?: string;
}

export interface CircuitDefinition {
  id: CircuitId;
  name: string;
  shortName: string;
  badge: string;
  description: string;
  params: ParamSpec[];
  analysisLabel: string;
  elements: (params: Record<string, number>) => string;
  measurements: (params: Record<string, number>, waveform: Waveform) => Measurement[];
}

export const PROJECT_FORMAT = 'circuit-lab';
export const PROJECT_VERSION = 1;

const RC_PARAMS: ParamSpec[] = [
  { key: 'resistance', label: '电阻 R1', unit: 'Ω', min: 100, max: 10000, step: 100, defaultValue: 1000 },
  { key: 'capacitance', label: '电容 C1', unit: 'µF', min: 0.1, max: 10, step: 0.1, defaultValue: 1 },
  { key: 'amplitude', label: '脉冲幅值', unit: 'V', min: 1, max: 10, step: 1, defaultValue: 5 },
];

const DIODE_PARAMS: ParamSpec[] = [
  { key: 'amplitude', label: '输入幅值', unit: 'V', min: 5, max: 20, step: 1, defaultValue: 10 },
  { key: 'frequency', label: '输入频率', unit: 'Hz', min: 100, max: 5000, step: 100, defaultValue: 1000 },
  { key: 'capacitance', label: '滤波电容', unit: 'nF', min: 10, max: 1000, step: 10, defaultValue: 100 },
  { key: 'resistance', label: '负载电阻', unit: 'Ω', min: 100, max: 5000, step: 100, defaultValue: 1000 },
];

const DIODE_MODEL =
  '.model DMOD D(Is=2.52n Rs=0.568 N=1.752 Cjo=4p M=0.4 Bv=100 Ibv=100u Tt=20n)';

function rcElements(params: Record<string, number>): string {
  return [
    `V1 in 0 PULSE(0 ${spiceValue(params.amplitude)} 1u 1n 1n 5m 10m)`,
    `R1 in out ${spiceValue(params.resistance)}`,
    `C1 out 0 ${spiceValue(params.capacitance * 1e-6)}`,
  ].join('\n');
}

function diodeElements(params: Record<string, number>): string {
  return [
    `V1 in 0 SIN(0 ${spiceValue(params.amplitude)} ${spiceValue(params.frequency)})`,
    'D1 in out DMOD',
    `R1 out 0 ${spiceValue(params.resistance)}`,
    `C1 out 0 ${spiceValue(params.capacitance * 1e-9)}`,
    DIODE_MODEL,
  ].join('\n');
}

function rcMeasurements(params: Record<string, number>, waveform: Waveform): Measurement[] {
  const out = column(waveform, 'v(out)');
  if (!out) return [];
  const final = lastValue(out);
  const tau = params.resistance * params.capacitance * 1e-6;
  const cutoff = tau > 0 ? 1 / (2 * Math.PI * tau) : Number.NaN;
  return [
    {
      label: 'V(out) @ 5 ms',
      value: final === null ? '—' : formatWithUnit(final, 'V'),
      hint: isTimeWaveform(waveform) ? '瞬态末值' : undefined,
    },
    { label: '时间常数 τ', value: formatTime(tau), hint: 'R × C' },
    { label: '理论截止频率', value: formatWithUnit(cutoff, 'Hz'), hint: '-3 dB 频点' },
  ];
}

function diodeMeasurements(_params: Record<string, number>, waveform: Waveform): Measurement[] {
  const out = column(waveform, 'v(out)');
  if (!out) return [];
  const stats = windowStats(waveform, out, 1e-3);
  if (!stats) return [];
  return [
    { label: '平均输出', value: formatWithUnit(stats.average, 'V'), hint: '最后 1 ms' },
    { label: '纹波 Vpp', value: formatWithUnit(stats.ripple, 'V'), hint: '最后 1 ms' },
    { label: '峰值输出', value: formatWithUnit(stats.max, 'V'), hint: '最后 1 ms' },
  ];
}

export const CIRCUITS: Record<CircuitId, CircuitDefinition> = {
  rc: {
    id: 'rc',
    name: 'RC 低通滤波器',
    shortName: 'RC 低通',
    badge: '一阶线性网络',
    description: '阶跃输入下观察电容充电、时间常数与输出建立过程。',
    params: RC_PARAMS,
    analysisLabel: '瞬态 · 0–5 ms',
    elements: rcElements,
    measurements: rcMeasurements,
  },
  diode: {
    id: 'diode',
    name: '二极管半波整流',
    shortName: '半波整流',
    badge: '非线性电路',
    description: '正弦输入经二极管、滤波电容和负载后的整流与纹波。',
    params: DIODE_PARAMS,
    analysisLabel: '瞬态 · 0–5 ms',
    elements: diodeElements,
    measurements: diodeMeasurements,
  },
};

export const CIRCUIT_ORDER: CircuitId[] = ['rc', 'diode'];

export function defaultParams(circuit: CircuitDefinition): Record<string, number> {
  return Object.fromEntries(circuit.params.map((param) => [param.key, param.defaultValue]));
}

export function circuitParams(circuit: CircuitDefinition, values: Record<string, number>): Record<string, number> {
  const params = defaultParams(circuit);
  for (const spec of circuit.params) {
    const value = values?.[spec.key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      params[spec.key] = Math.min(spec.max, Math.max(spec.min, value));
    }
  }
  return params;
}

export function isCircuitId(value: unknown): value is CircuitId {
  return value === 'rc' || value === 'diode';
}

export function circuitTitle(circuit: CircuitDefinition): string {
  return `Circuit Lab - ${circuit.shortName}`;
}

export function metadataLine(circuit: CircuitDefinition, params: Record<string, number>): string {
  return `* @circuit-lab ${JSON.stringify({
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    circuitId: circuit.id,
    params,
  })}`;
}

/** Portable .cir with a title, metadata, elements and a simulation directive. */
export function buildPortableNetlist(circuit: CircuitDefinition, params: Record<string, number>): string {
  return [
    circuitTitle(circuit),
    metadataLine(circuit, params),
    circuit.elements(params),
    '.tran 1u 5m',
    '.end',
    '',
  ].join('\n');
}

/** Deck executed by ngspice; the control block writes the vectors we plot. */
export function buildSimulationDeck(circuit: CircuitDefinition, params: Record<string, number>): string {
  return [
    circuitTitle(circuit),
    metadataLine(circuit, params),
    circuit.elements(params),
    '.control',
    'tran 1u 5m',
    'wrdata /work/out.csv v(in) v(out)',
    '.endc',
    '.end',
    '',
  ].join('\n');
}

export interface CircuitMetadata {
  circuitId: CircuitId;
  params: Record<string, number>;
}

export function readCircuitMetadata(text: string): CircuitMetadata | null {
  const line = text
    .split(/\r?\n/)
    .find((candidate) => /^\*\s*@circuit-lab\s+/.test(candidate.trim()));
  if (!line) return null;
  const payload = line.trim().replace(/^\*\s*@circuit-lab\s+/, '');
  try {
    const parsed = JSON.parse(payload) as {
      format?: string;
      version?: number;
      circuitId?: unknown;
      params?: Record<string, number>;
    };
    if (parsed.format !== PROJECT_FORMAT || parsed.version !== PROJECT_VERSION || !isCircuitId(parsed.circuitId)) {
      return null;
    }
    return {
      circuitId: parsed.circuitId,
      params: parsed.params ?? {},
    };
  } catch {
    return null;
  }
}
