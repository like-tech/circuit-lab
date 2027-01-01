import type { Point } from '../lib/geometry';
import type { PinDef, SchComponent, SymbolDef, SymbolKind } from './types';

export const SYMBOLS: Record<SymbolKind, SymbolDef> = {
  res: {
    kind: 'res',
    label: '电阻',
    shortLabel: 'R',
    prefix: 'R',
    pins: [
      { id: 'A', name: 'A', x: 16, y: 16 },
      { id: 'B', name: 'B', x: 16, y: 96 },
    ],
    netlistPins: ['A', 'B'],
    defaultValue: '1k',
    bounds: { x0: 0, y0: 16, x1: 32, y1: 96 },
    nameOffset: [30, 26],
    valueOffset: [30, 48],
  },
  cap: {
    kind: 'cap',
    label: '电容',
    shortLabel: 'C',
    prefix: 'C',
    pins: [
      { id: 'A', name: 'A', x: 16, y: 0 },
      { id: 'B', name: 'B', x: 16, y: 64 },
    ],
    netlistPins: ['A', 'B'],
    defaultValue: '1u',
    bounds: { x0: 0, y0: 0, x1: 32, y1: 64 },
    nameOffset: [30, 26],
    valueOffset: [30, 46],
  },
  ind: {
    kind: 'ind',
    label: '电感',
    shortLabel: 'L',
    prefix: 'L',
    pins: [
      { id: 'A', name: 'A', x: 16, y: 16 },
      { id: 'B', name: 'B', x: 16, y: 96 },
    ],
    netlistPins: ['A', 'B'],
    defaultValue: '1m',
    bounds: { x0: 0, y0: 16, x1: 32, y1: 96 },
    nameOffset: [30, 26],
    valueOffset: [30, 48],
  },
  voltage: {
    kind: 'voltage',
    label: '电压源',
    shortLabel: 'V',
    prefix: 'V',
    pins: [
      { id: '+', name: '+', x: 0, y: 16 },
      { id: '-', name: '-', x: 0, y: 96 },
    ],
    netlistPins: ['+', '-'],
    defaultValue: 'PULSE(0 5 0 1n 1n 5m 10m)',
    bounds: { x0: -16, y0: 16, x1: 16, y1: 96 },
    nameOffset: [24, 38],
    valueOffset: [24, 58],
  },
  current: {
    kind: 'current',
    label: '电流源',
    shortLabel: 'I',
    prefix: 'I',
    pins: [
      { id: '+', name: '+', x: 0, y: 0 },
      { id: '-', name: '-', x: 0, y: 80 },
    ],
    netlistPins: ['+', '-'],
    defaultValue: 'DC 1m',
    bounds: { x0: -16, y0: 0, x1: 16, y1: 80 },
    nameOffset: [24, 30],
    valueOffset: [24, 50],
  },
  diode: {
    kind: 'diode',
    label: '二极管',
    shortLabel: 'D',
    prefix: 'D',
    pins: [
      { id: '+', name: '+', x: 16, y: 0 },
      { id: '-', name: '-', x: 16, y: 64 },
    ],
    netlistPins: ['+', '-'],
    defaultValue: '1N4148',
    bounds: { x0: 0, y0: 0, x1: 32, y1: 64 },
    nameOffset: [30, 26],
    valueOffset: [30, 46],
  },
  npn: {
    kind: 'npn',
    label: 'NPN 三极管',
    shortLabel: 'NPN',
    prefix: 'Q',
    pins: [
      { id: 'C', name: 'C', x: 64, y: 0 },
      { id: 'B', name: 'B', x: 0, y: 48 },
      { id: 'E', name: 'E', x: 64, y: 96 },
    ],
    netlistPins: ['C', 'B', 'E'],
    defaultValue: '2N2222',
    bounds: { x0: 0, y0: 0, x1: 72, y1: 96 },
    nameOffset: [78, 24],
    valueOffset: [78, 44],
  },
  pnp: {
    kind: 'pnp',
    label: 'PNP 三极管',
    shortLabel: 'PNP',
    prefix: 'Q',
    pins: [
      { id: 'C', name: 'C', x: 64, y: 0 },
      { id: 'B', name: 'B', x: 0, y: 48 },
      { id: 'E', name: 'E', x: 64, y: 96 },
    ],
    netlistPins: ['C', 'B', 'E'],
    defaultValue: '2N3906',
    bounds: { x0: 0, y0: 0, x1: 72, y1: 96 },
    nameOffset: [78, 24],
    valueOffset: [78, 44],
  },
  nmos: {
    kind: 'nmos',
    label: 'NMOS',
    shortLabel: 'NMOS',
    prefix: 'M',
    pins: [
      { id: 'D', name: 'D', x: 48, y: 0 },
      { id: 'G', name: 'G', x: 0, y: 80 },
      { id: 'S', name: 'S', x: 48, y: 96 },
    ],
    netlistPins: ['D', 'G', 'S'],
    defaultValue: 'NMOS',
    bounds: { x0: 0, y0: 0, x1: 56, y1: 96 },
    nameOffset: [62, 24],
    valueOffset: [62, 44],
  },
  pmos: {
    kind: 'pmos',
    label: 'PMOS',
    shortLabel: 'PMOS',
    prefix: 'M',
    pins: [
      { id: 'D', name: 'D', x: 48, y: 0 },
      { id: 'G', name: 'G', x: 0, y: 80 },
      { id: 'S', name: 'S', x: 48, y: 96 },
    ],
    netlistPins: ['D', 'G', 'S'],
    defaultValue: 'PMOS',
    bounds: { x0: 0, y0: 0, x1: 56, y1: 96 },
    nameOffset: [62, 24],
    valueOffset: [62, 44],
  },
  opamp: {
    kind: 'opamp',
    label: '运放',
    shortLabel: 'OA',
    prefix: 'X',
    pins: [
      { id: 'invin', name: 'invin', x: -32, y: 48 },
      { id: 'noninvin', name: 'noninvin', x: -32, y: 80 },
      { id: 'out', name: 'out', x: 32, y: 64 },
    ],
    netlistPins: ['invin', 'noninvin', 'out'],
    defaultValue: 'OPAMP',
    bounds: { x0: -32, y0: 40, x1: 32, y1: 88 },
    nameOffset: [40, 52],
    valueOffset: [40, 72],
  },
  opamp5: {
    kind: 'opamp5',
    label: '五脚运放',
    shortLabel: 'OA5',
    prefix: 'X',
    pins: [
      { id: 'noninvin', name: 'noninvin', x: -32, y: 80 },
      { id: 'invin', name: 'invin', x: -32, y: 48 },
      { id: 'vpos', name: 'vpos', x: 0, y: 16 },
      { id: 'vneg', name: 'vneg', x: 0, y: 112 },
      { id: 'out', name: 'out', x: 32, y: 64 },
    ],
    netlistPins: ['noninvin', 'invin', 'vpos', 'vneg', 'out'],
    defaultValue: 'OPAMP5',
    bounds: { x0: -32, y0: 16, x1: 32, y1: 112 },
    nameOffset: [40, 52],
    valueOffset: [40, 72],
  },
  unknown: {
    kind: 'unknown',
    label: '未支持元件',
    shortLabel: '?',
    prefix: 'U',
    pins: [],
    netlistPins: [],
    defaultValue: '',
    bounds: { x0: -24, y0: -24, x1: 24, y1: 24 },
    nameOffset: [30, -2],
    valueOffset: [30, 16],
  },
};

export const PLACEABLE_SYMBOLS: SymbolKind[] = [
  'res',
  'cap',
  'ind',
  'voltage',
  'current',
  'diode',
  'npn',
  'pnp',
  'nmos',
  'pmos',
  'opamp',
  'opamp5',
];

export const LTSPICE_SYMBOL_MAP: Record<string, SymbolKind> = {
  res: 'res',
  cap: 'cap',
  ind: 'ind',
  voltage: 'voltage',
  current: 'current',
  diode: 'diode',
  npn: 'npn',
  pnp: 'pnp',
  nmos: 'nmos',
  pmos: 'pmos',
  opamp: 'opamp',
};

export function symbolFor(kind: SymbolKind): SymbolDef {
  return SYMBOLS[kind] ?? SYMBOLS.unknown;
}

export function normalizeRotation(value: number): 0 | 90 | 180 | 270 {
  const normalized = ((value % 360) + 360) % 360;
  if (normalized === 90) return 90;
  if (normalized === 180) return 180;
  if (normalized === 270) return 270;
  return 0;
}

export function rotateLocal(x: number, y: number, rotation: number): Point {
  switch (normalizeRotation(rotation)) {
    case 90:
      return { x: -y, y: x };
    case 180:
      return { x: -x, y: -y };
    case 270:
      return { x: y, y: -x };
    default:
      return { x, y };
  }
}

export function transformPoint(component: SchComponent, x: number, y: number): Point {
  const scale = component.scale && component.scale > 0 ? component.scale : 1;
  const rotated = rotateLocal(x * scale, y * scale, component.rotation);
  return {
    x: component.x + (component.mirror ? -rotated.x : rotated.x),
    y: component.y + rotated.y,
  };
}

export function pinWorld(component: SchComponent, pin: PinDef): Point {
  return transformPoint(component, pin.x, pin.y);
}

export function componentBounds(component: SchComponent): { x0: number; y0: number; x1: number; y1: number } {
  const symbol = symbolFor(component.kind);
  const corners = [
    transformPoint(component, symbol.bounds.x0, symbol.bounds.y0),
    transformPoint(component, symbol.bounds.x0, symbol.bounds.y1),
    transformPoint(component, symbol.bounds.x1, symbol.bounds.y0),
    transformPoint(component, symbol.bounds.x1, symbol.bounds.y1),
  ];
  return {
    x0: Math.min(...corners.map((point) => point.x)),
    y0: Math.min(...corners.map((point) => point.y)),
    x1: Math.max(...corners.map((point) => point.x)),
    y1: Math.max(...corners.map((point) => point.y)),
  };
}

export function orientationFromLtspice(value: string): { rotation: 0 | 90 | 180 | 270; mirror: boolean } {
  const mirror = value.startsWith('M');
  const digits = Number(value.replace(/^[RM]/, ''));
  return { rotation: normalizeRotation(Number.isFinite(digits) ? digits : 0), mirror };
}
