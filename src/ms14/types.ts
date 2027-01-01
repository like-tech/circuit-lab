export interface Ms14Component {
  cid: string;
  ref: string;
  family: string;
  part: string;
  modelName: string;
  modelRef: string;
  group: string;
  pins: Record<string, string>;
  template: string;
  params: string[];
  strings: string[];
  modelText: string;
  spiceLines: string[];
  kind?: string;
}

export interface Ms14Path {
  points: [number, number][];
  closed: boolean;
  filled: boolean;
}

export interface Ms14Text {
  text: string;
  x: number;
  y: number;
  size: number;
  bold: boolean;
  align: number;
  kind: 'name' | 'value' | 'text';
}

export interface Ms14Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Ms14Document {
  title: string;
  sourceName: string;
  components: Ms14Component[];
  nets: string[];
  bodyLines: string[];
  nodes: string[];
  warnings: string[];
  defaultDirective: string;
  savedTransient: boolean;
  savedAc: boolean;
  paths: Ms14Path[];
  wires: Ms14Path[];
  pins: { x: number; y: number }[];
  labels: Ms14Text[];
  netLabels: { text: string; x: number; y: number }[];
  bounds: Ms14Bounds;
  boxes: Record<string, Ms14Bounds>;
  componentPins: Record<string, { name: string; x: number; y: number }[]>;
  componentLabels: Record<
    string,
    { name: string; value: string; nameX?: number; nameY?: number; valueX?: number; valueY?: number }
  >;
}
