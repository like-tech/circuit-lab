import { pointOnSegment, pointsClose } from '../lib/geometry';
import { pinWorld, symbolFor } from './symbols';
import type { PinConnection, Schematic } from './types';

class UnionFind {
  private parent = new Map<string, string>();

  ensure(item: string): void {
    if (!this.parent.has(item)) this.parent.set(item, item);
  }

  find(item: string): string {
    const parent = this.parent.get(item);
    if (!parent) {
      this.ensure(item);
      return item;
    }
    if (parent === item) return item;
    const root = this.find(parent);
    this.parent.set(item, root);
    return root;
  }

  union(a: string, b: string): void {
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA !== rootB) this.parent.set(rootB, rootA);
  }
}

interface PinRecord {
  item: string;
  componentId: string;
  componentName: string;
  kind: PinConnection['kind'];
  pinId: string;
  pinName: string;
  x: number;
  y: number;
}

interface WireRecord {
  item: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface FlagRecord {
  item: string;
  x: number;
  y: number;
  name: string;
}

export function sanitizeNodeName(name: string): string {
  return name.trim().replace(/\s+/g, '_').replace(/[^A-Za-z0-9_.-]/g, '_');
}

function pointOnWire(x: number, y: number, wire: WireRecord): boolean {
  return pointOnSegment({ x, y }, wire.x1, wire.y1, wire.x2, wire.y2);
}

export interface NetExtraction {
  pinNets: Map<string, string>;
  nodes: string[];
  records: PinConnection[];
  warnings: string[];
}

export function extractNets(schematic: Schematic): NetExtraction {
  const union = new UnionFind();
  const pinRecords: PinRecord[] = [];
  const wireRecords: WireRecord[] = [];
  const flagRecords: FlagRecord[] = [];
  const warnings: string[] = [];

  for (const component of schematic.components) {
    const symbol = symbolFor(component.kind);
    for (const pin of symbol.pins) {
      const world = pinWorld(component, pin);
      const item = `p:${component.id}:${pin.id}`;
      union.ensure(item);
      pinRecords.push({
        item,
        componentId: component.id,
        componentName: component.name,
        kind: component.kind,
        pinId: pin.id,
        pinName: pin.name,
        x: world.x,
        y: world.y,
      });
    }
  }

  for (const wire of schematic.wires) {
    const item = `w:${wire.id}`;
    union.ensure(item);
    wireRecords.push({ item, x1: wire.x1, y1: wire.y1, x2: wire.x2, y2: wire.y2 });
  }

  for (const flag of schematic.flags) {
    const item = `f:${flag.id}`;
    union.ensure(item);
    flagRecords.push({ item, x: flag.x, y: flag.y, name: flag.name });
  }

  // Wire endpoints touching another wire (including T junctions) connect.
  for (let first = 0; first < wireRecords.length; first += 1) {
    for (let second = first + 1; second < wireRecords.length; second += 1) {
      const a = wireRecords[first];
      const b = wireRecords[second];
      if (
        pointsClose({ x: a.x1, y: a.y1 }, { x: b.x1, y: b.y1 }) ||
        pointsClose({ x: a.x1, y: a.y1 }, { x: b.x2, y: b.y2 }) ||
        pointsClose({ x: a.x2, y: a.y2 }, { x: b.x1, y: b.y1 }) ||
        pointsClose({ x: a.x2, y: a.y2 }, { x: b.x2, y: b.y2 }) ||
        pointOnWire(a.x1, a.y1, b) ||
        pointOnWire(a.x2, a.y2, b) ||
        pointOnWire(b.x1, b.y1, a) ||
        pointOnWire(b.x2, b.y2, a)
      ) {
        union.union(a.item, b.item);
      }
    }
  }

  // Pins and labels that sit on a wire (including its endpoints) connect.
  for (const pin of pinRecords) {
    for (const wire of wireRecords) {
      if (pointOnWire(pin.x, pin.y, wire)) union.union(pin.item, wire.item);
    }
  }
  for (const flag of flagRecords) {
    for (const wire of wireRecords) {
      if (pointOnWire(flag.x, flag.y, wire)) union.union(flag.item, wire.item);
    }
  }

  // Pins and labels touching directly without a wire.
  for (let first = 0; first < pinRecords.length; first += 1) {
    for (let second = first + 1; second < pinRecords.length; second += 1) {
      if (pointsClose(pinRecords[first], pinRecords[second])) {
        union.union(pinRecords[first].item, pinRecords[second].item);
      }
    }
  }
  for (const pin of pinRecords) {
    for (const flag of flagRecords) {
      if (pointsClose(pin, flag)) union.union(pin.item, flag.item);
    }
  }

  // Named labels connect by name, including multiple ground labels.
  const flagsByName = new Map<string, FlagRecord[]>();
  for (const flag of flagRecords) {
    const key = flag.name.trim().toLowerCase();
    const existing = flagsByName.get(key) ?? [];
    existing.push(flag);
    flagsByName.set(key, existing);
  }
  for (const group of flagsByName.values()) {
    for (let index = 1; index < group.length; index += 1) {
      union.union(group[0].item, group[index].item);
    }
  }

  const labelsByRoot = new Map<string, string[]>();
  for (const flag of flagRecords) {
    const root = union.find(flag.item);
    const labels = labelsByRoot.get(root) ?? [];
    labels.push(flag.name.trim());
    labelsByRoot.set(root, labels);
  }

  const pinsByRoot = new Map<string, PinRecord[]>();
  for (const pin of pinRecords) {
    const root = union.find(pin.item);
    const group = pinsByRoot.get(root) ?? [];
    group.push(pin);
    pinsByRoot.set(root, group);
  }

  const namesByRoot = new Map<string, string>();
  const assignedNames = new Set<string>(['0']);

  for (const [root, group] of pinsByRoot.entries()) {
    const labels = labelsByRoot.get(root) ?? [];
    const uniqueLabels = [...new Set(labels.filter(Boolean).map((label) => label.toLowerCase()))];
    if (uniqueLabels.includes('0')) {
      namesByRoot.set(root, '0');
      if (uniqueLabels.length > 1) {
        warnings.push(`网络同时连接了地和 ${labels.filter((label) => label.toLowerCase() !== '0').join(', ')}；已按地处理。`);
      }
      continue;
    }
    if (uniqueLabels.length > 1) {
      warnings.push(`同一网络出现多个标签：${labels.join(', ')}；使用第一个标签。`);
    }
    const label = labels.find((candidate) => candidate.length > 0);
    if (label) {
      let name = sanitizeNodeName(label);
      if (!name) name = `n${namesByRoot.size + 1}`;
      namesByRoot.set(root, name);
      assignedNames.add(name.toLowerCase());
    }
    if (!group.length) continue;
  }

  let unnamedIndex = 1;
  for (const [root] of pinsByRoot.entries()) {
    if (namesByRoot.has(root)) continue;
    let candidate = `n${unnamedIndex}`;
    while (assignedNames.has(candidate.toLowerCase())) {
      unnamedIndex += 1;
      candidate = `n${unnamedIndex}`;
    }
    namesByRoot.set(root, candidate);
    assignedNames.add(candidate.toLowerCase());
    unnamedIndex += 1;
  }

  const pinNets = new Map<string, string>();
  const records: PinConnection[] = [];
  for (const pin of pinRecords) {
    const root = union.find(pin.item);
    const net = namesByRoot.get(root) ?? '0';
    pinNets.set(`${pin.componentId}:${pin.pinId}`, net);
    records.push({
      componentId: pin.componentId,
      componentName: pin.componentName,
      kind: pin.kind,
      pinId: pin.pinId,
      pinName: pin.pinName,
      x: pin.x,
      y: pin.y,
      net,
    });
  }

  const nodes: string[] = [];
  const nodeSeen = new Set<string>();
  for (const record of records) {
    if (record.net === '0') continue;
    const key = record.net.toLowerCase();
    if (nodeSeen.has(key)) continue;
    nodeSeen.add(key);
    nodes.push(record.net);
  }

  return { pinNets, nodes, records, warnings };
}
