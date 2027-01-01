export type EditorTool = 'select' | 'wire' | 'place' | 'ground' | 'label' | 'pan';

export interface ViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type SymbolKind =
  | 'res'
  | 'cap'
  | 'ind'
  | 'voltage'
  | 'current'
  | 'diode'
  | 'npn'
  | 'pnp'
  | 'nmos'
  | 'pmos'
  | 'opamp'
  | 'opamp5'
  | 'unknown';

export interface PinDef {
  id: string;
  name: string;
  x: number;
  y: number;
}

export interface SymbolBounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface SymbolDef {
  kind: SymbolKind;
  label: string;
  shortLabel: string;
  prefix: string;
  pins: PinDef[];
  netlistPins: string[];
  defaultValue: string;
  bounds: SymbolBounds;
  nameOffset: [number, number];
  valueOffset: [number, number];
}

export interface SchComponent {
  id: string;
  kind: SymbolKind;
  x: number;
  y: number;
  rotation: 0 | 90 | 180 | 270;
  mirror: boolean;
  scale?: number;
  name: string;
  value: string;
  displayValue?: string;
  labelOffset?: {
    name?: [number, number];
    value?: [number, number];
  };
  unknownName?: string;
}

export interface SchWire {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface SchFlag {
  id: string;
  x: number;
  y: number;
  name: string;
  attach?: {
    componentId: string;
    pinId: string;
  };
}

export interface Schematic {
  components: SchComponent[];
  wires: SchWire[];
  flags: SchFlag[];
}

export interface PinConnection {
  componentId: string;
  componentName: string;
  kind: SymbolKind;
  pinId: string;
  pinName: string;
  x: number;
  y: number;
  net: string;
}

export interface NetlistBuild {
  netlist: string;
  deck: string;
  nodes: string[];
  warnings: string[];
  usedModels: string[];
}

export interface AscImportResult {
  schematic: Schematic;
  directives: string[];
  warnings: string[];
  title: string;
  sourceName: string;
}
