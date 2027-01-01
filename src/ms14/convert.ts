import { sanitizeNodeName } from '../schematic/connectivity';
import { pinWorld, rotateLocal, symbolFor } from '../schematic/symbols';
import type { SchComponent, SchFlag, SchWire, Schematic, SymbolKind } from '../schematic/types';
import type { Ms14Component, Ms14Document } from './types';

export interface Ms14Conversion {
  schematic: Schematic;
  directives: string;
  warnings: string[];
  incomplete: boolean;
  converted: number;
  placeholders: number;
  skippedInstruments: string[];
}

interface Point {
  x: number;
  y: number;
}

interface FitTransform {
  rotation: 0 | 90 | 180 | 270;
  mirror: boolean;
  scale: number;
  x: number;
  y: number;
  error: number;
}

interface TargetPin extends Point {
  name: string;
}

function primarySpiceLine(component: Ms14Component): string {
  const lines = component.spiceLines;
  if (!lines.length) return '';
  let line = lines[0].trim();
  for (let index = 1; index < lines.length; index += 1) {
    const next = lines[index].trim();
    if (!next.startsWith('+')) break;
    line += ` ${next.replace(/^\+/, '').trim()}`;
  }
  return line;
}

function modelBlocksFromBody(lines: string[]): Map<string, string> {
  const blocks = new Map<string, string>();
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    const model = /^\.model\s+(\S+)/i.exec(line);
    if (model) {
      const block = [line];
      index += 1;
      while (index < lines.length && lines[index].trim().startsWith('+')) {
        block.push(lines[index].trim());
        index += 1;
      }
      blocks.set(model[1].toLowerCase(), block.join('\n'));
      index -= 1;
      continue;
    }
    const subckt = /^\.subckt\s+(\S+)/i.exec(line);
    if (subckt) {
      const block: string[] = [];
      while (index < lines.length) {
        const current = lines[index].trim();
        block.push(current);
        index += 1;
        if (/^\.ends\b/i.test(current)) break;
      }
      blocks.set(subckt[1].toLowerCase(), block.join('\n'));
      index -= 1;
    }
  }
  return blocks;
}

function modelType(component: Ms14Component): 'npn' | 'pnp' | 'nmos' | 'pmos' | null {
  const match = /\.model\s+\S+\s+(npn|pnp|nmos|pmos)\b/i.exec(component.modelText);
  if (match) return match[1].toLowerCase() as 'npn' | 'pnp' | 'nmos' | 'pmos';
  const meta = `${component.family} ${component.part} ${component.modelName}`.toLowerCase();
  if (meta.includes('pnp')) return 'pnp';
  if (meta.includes('npn')) return 'npn';
  if (meta.includes('pmos')) return 'pmos';
  if (meta.includes('nmos')) return 'nmos';
  return null;
}

function instrumentKind(component: Ms14Component): 'scope' | 'instrument' | null {
  const ref = component.ref.toUpperCase();
  if (/^XSC/.test(ref)) return 'scope';
  if (/^X(FG|MM|SA|FC|TA|TB)/.test(ref)) return 'instrument';
  const meta = `${component.family} ${component.part} ${component.group}`.toUpperCase();
  if (meta.includes('SCOPE')) return 'scope';
  if (/INSTRUMENT|FUNCTION_GENERATOR|MULTIMETER|FREQUENCY_COUNTER|WATTMETER/.test(meta)) return 'instrument';
  return null;
}

function kindLabel(component: Ms14Component): string {
  return [component.family, component.part, component.modelName].filter(Boolean).join(' / ') || '未知元件';
}

function originalPinNames(kind: SymbolKind): string[] | null {
  switch (kind) {
    case 'res':
    case 'cap':
    case 'ind':
    case 'voltage':
    case 'current':
      return ['1', '2'];
    case 'diode':
      return ['A', 'K'];
    case 'npn':
    case 'pnp':
      return ['C', 'B', 'E'];
    case 'nmos':
    case 'pmos':
      return ['D', 'G', 'S'];
    default:
      return null;
  }
}

function pinKey(point: Point): string {
  return `${Math.round(point.x * 10) / 10},${Math.round(point.y * 10) / 10}`;
}

function nearPoint(a: Point, b: Point, epsilon = 0.15): boolean {
  return Math.abs(a.x - b.x) <= epsilon && Math.abs(a.y - b.y) <= epsilon;
}

function targetPinsFor(document: Ms14Document, source: Ms14Component, kind: SymbolKind): TargetPin[] | null {
  const names = originalPinNames(kind);
  const symbol = symbolFor(kind);
  const available = document.componentPins[source.cid] ?? [];
  if (!names || !available.length) return null;
  const result: TargetPin[] = [];
  for (let index = 0; index < symbol.pins.length; index += 1) {
    const wanted = names[index]?.toLowerCase();
    const exact = available.find((pin) => pin.name.trim().toLowerCase() === wanted);
    const fallback = available[index];
    const target = exact ?? fallback;
    if (!target) return null;
    result.push({ name: target.name, x: target.x, y: target.y });
  }
  return result;
}

function fitTransform(local: Point[], target: Point[]): FitTransform | null {
  if (local.length < 2 || local.length !== target.length) return null;
  const rotations: Array<0 | 90 | 180 | 270> = [0, 90, 180, 270];
  let best: FitTransform | null = null;
  const count = local.length;
  const targetCx = target.reduce((sum, point) => sum + point.x, 0) / count;
  const targetCy = target.reduce((sum, point) => sum + point.y, 0) / count;

  for (const rotation of rotations) {
    for (const mirror of [false, true]) {
      const oriented = local.map((point) => {
        const rotated = rotateLocal(point.x, point.y, rotation);
        return { x: mirror ? -rotated.x : rotated.x, y: rotated.y };
      });
      const orientedCx = oriented.reduce((sum, point) => sum + point.x, 0) / count;
      const orientedCy = oriented.reduce((sum, point) => sum + point.y, 0) / count;
      let denominator = 0;
      let numerator = 0;
      for (let index = 0; index < count; index += 1) {
        const ox = oriented[index].x - orientedCx;
        const oy = oriented[index].y - orientedCy;
        const tx = target[index].x - targetCx;
        const ty = target[index].y - targetCy;
        denominator += ox * ox + oy * oy;
        numerator += ox * tx + oy * ty;
      }
      if (denominator < 1e-9 || numerator <= 0) continue;
      const scale = numerator / denominator;
      const x = targetCx - scale * orientedCx;
      const y = targetCy - scale * orientedCy;
      let error = 0;
      for (let index = 0; index < count; index += 1) {
        const predictedX = scale * oriented[index].x + x;
        const predictedY = scale * oriented[index].y + y;
        const dx = predictedX - target[index].x;
        const dy = predictedY - target[index].y;
        error += dx * dx + dy * dy;
      }
      if (!best || error < best.error - 1e-6) {
        best = { rotation, mirror, scale, x, y, error };
      }
    }
  }
  return best;
}

function clampScale(value: number): number {
  return Math.round(value / 10) * 10;
}

export function convertMs14ToSchematic(document: Ms14Document, directiveText: string): Ms14Conversion {
  const warnings = [...document.warnings];
  const modelBlocks = modelBlocksFromBody(document.bodyLines);
  const usedModels = new Set<string>();
  const components: SchComponent[] = [];
  const flags: SchFlag[] = [];
  const wires: SchWire[] = [];
  const skippedInstruments: string[] = [];
  const usedNames = new Set<string>();
  const flagKeys = new Set<string>();
  const instrumentPins: Point[] = [];
  const groundSources: Ms14Component[] = [];
  const anchors = new Map<string, { component: SchComponent; pinId: string; x: number; y: number }>();
  const usedNetNames = new Set<string>(['0']);
  const netAliases = new Map<string, string>();
  let placeholders = 0;
  let incomplete = false;
  let componentCounter = 0;
  let flagCounter = 0;
  let wireCounter = 0;

  function addFlag(x: number, y: number, name: string, attach?: { componentId: string; pinId: string }): boolean {
    const key = `${Math.round(x * 10) / 10},${Math.round(y * 10) / 10},${name.toLowerCase()}`;
    if (flagKeys.has(key)) return false;
    flagKeys.add(key);
    flags.push({
      id: `ms14-f-${flagCounter}`,
      x,
      y,
      name,
      ...(attach ? { attach } : {}),
    });
    flagCounter += 1;
    return true;
  }

  function netFlagName(original: string): string {
    if (original === '0') return '0';
    const existing = netAliases.get(original);
    if (existing) return existing;
    const base = sanitizeNodeName(original) || `N${netAliases.size + 1}`;
    let candidate = base;
    let suffix = 2;
    while (usedNetNames.has(candidate.toLowerCase())) {
      candidate = `${base}_${suffix}`;
      suffix += 1;
    }
    usedNetNames.add(candidate.toLowerCase());
    netAliases.set(original, candidate);
    return candidate;
  }

  // Collect instrument pins first; their measurement wires should not be
  // imported into the editable schematic (the instrument itself is skipped).
  for (const source of document.components) {
    const ref = source.ref.trim();
    if (ref === '0') {
      groundSources.push(source);
      continue;
    }
    const instrument = instrumentKind(source);
    if (!instrument) continue;
    skippedInstruments.push(ref);
    for (const pin of document.componentPins[source.cid] ?? []) instrumentPins.push({ x: pin.x, y: pin.y });
    if (instrument === 'instrument') {
      incomplete = true;
      warnings.push(`已跳过仪器 ${ref}（${kindLabel(source)}）；转换后的电路不完整。`);
    } else {
      warnings.push(`已跳过示波器 ${ref}，相关测量导线未导入。`);
    }
  }

  for (const source of document.components) {
    const ref = source.ref.trim();
    if (!ref || ref === '0') continue;
    if (instrumentKind(source)) continue;

    const line = primarySpiceLine(source);
    if (!line) {
      warnings.push(`元件 ${ref} 没有可用的 SPICE 元件行，未转换。`);
      incomplete = true;
      continue;
    }

    const first = line.charAt(0).toLowerCase();
    const tokens = line.split(/\s+/);
    let kind: SymbolKind | null = null;
    let value = '';
    let model = '';

    if (first === 'r') {
      kind = 'res';
      value = tokens[3] || symbolFor('res').defaultValue;
    } else if (first === 'c') {
      kind = 'cap';
      value = tokens[3] || symbolFor('cap').defaultValue;
    } else if (first === 'l') {
      kind = 'ind';
      value = tokens[3] || symbolFor('ind').defaultValue;
    } else if (first === 'v') {
      kind = 'voltage';
      value = tokens.slice(3).join(' ') || '0';
    } else if (first === 'i') {
      kind = 'current';
      value = tokens.slice(3).join(' ') || '0';
    } else if (first === 'd') {
      kind = 'diode';
      model = tokens[tokens.length - 1] || '1N4148';
      value = model;
      usedModels.add(model);
    } else if (first === 'q') {
      const type = modelType(source) ?? 'npn';
      kind = type === 'pnp' ? 'pnp' : 'npn';
      model = tokens[tokens.length - 1] || kind.toUpperCase();
      value = model;
      usedModels.add(model);
    } else if (first === 'm') {
      const type = modelType(source) ?? 'nmos';
      kind = type === 'pmos' ? 'pmos' : 'nmos';
      model = tokens[tokens.length - 1] || kind.toUpperCase();
      value = model;
      usedModels.add(model);
      if (tokens.length >= 6 && tokens[4] && tokens[4] !== tokens[3]) {
        warnings.push(`${ref} 的衬底节点未保留，已在编辑器中等效连接到源极。`);
      }
    }

    if (!kind) {
      const placeholder = symbolFor('unknown');
      const box = document.boxes[source.cid];
      const targetX = box ? (box.x0 + box.x1) / 2 : 0;
      const targetY = box ? (box.y0 + box.y1) / 2 : 0;
      const localCenterX = (placeholder.bounds.x0 + placeholder.bounds.x1) / 2;
      const localCenterY = (placeholder.bounds.y0 + placeholder.bounds.y1) / 2;
      components.push({
        id: `ms14-c-${componentCounter}`,
        kind: 'unknown',
        x: clampScale(targetX - localCenterX),
        y: clampScale(targetY - localCenterY),
        rotation: 0,
        mirror: false,
        name: ref,
        value: source.modelName || source.part || source.family || '',
        unknownName: kindLabel(source),
      });
      componentCounter += 1;
      placeholders += 1;
      incomplete = true;
      warnings.push(`未转换 ${ref}（${kindLabel(source)}）；已放为占位符，不参与仿真。`);
      continue;
    }

    const symbol = symbolFor(kind);
    const targets = targetPinsFor(document, source, kind);
    const fit = targets ? fitTransform(symbol.pins.map((pin) => ({ x: pin.x, y: pin.y })), targets) : null;
    if (!targets || !fit) {
      warnings.push(`无法对齐 ${ref} 的原始引脚，未转换。`);
      incomplete = true;
      continue;
    }

    const rms = Math.sqrt(fit.error / symbol.pins.length);
    if (rms > 1.5) {
      warnings.push(`${ref} 的编辑器符号与原始引脚形状不完全匹配，导线可能有轻微偏差。`);
    }

    let name = ref;
    if (usedNames.has(name.toLowerCase())) {
      let suffix = 2;
      while (usedNames.has(`${name}_${suffix}`.toLowerCase())) suffix += 1;
      name = `${name}_${suffix}`;
    }
    usedNames.add(name.toLowerCase());

    const originalLabels = document.componentLabels[source.cid];
    const labelOffset = originalLabels
      ? {
          ...(originalLabels.nameX !== undefined && originalLabels.nameY !== undefined
            ? { name: [originalLabels.nameX - fit.x, originalLabels.nameY - fit.y] as [number, number] }
            : {}),
          ...(originalLabels.valueX !== undefined && originalLabels.valueY !== undefined
            ? { value: [originalLabels.valueX - fit.x, originalLabels.valueY - fit.y] as [number, number] }
            : {}),
        }
      : undefined;
    const component: SchComponent = {
      id: `ms14-c-${componentCounter}`,
      kind,
      x: fit.x,
      y: fit.y,
      rotation: fit.rotation,
      mirror: fit.mirror,
      scale: fit.scale,
      name,
      value,
      displayValue: originalLabels?.value || undefined,
      ...(labelOffset && (labelOffset.name || labelOffset.value) ? { labelOffset } : {}),
    };
    componentCounter += 1;
    components.push(component);

    for (let index = 0; index < targets.length; index += 1) {
      const target = targets[index];
      const pin = symbol.pins[index];
      const net = source.pins[target.name];
      if (!net || net === 'NC' || /^nc_/i.test(net)) continue;
      if (anchors.has(net)) continue;
      const world = pinWorld(component, pin);
      anchors.set(net, { component, pinId: pin.id, x: world.x, y: world.y });
    }
  }

  for (const ground of groundSources) {
    for (const pin of document.componentPins[ground.cid] ?? []) {
      if (instrumentPins.some((instrument) => nearPoint(instrument, pin))) continue;
      addFlag(pin.x, pin.y, '0');
    }
  }

  let hasGroundFlag = flags.some((flag) => flag.name === '0');
  for (const [net, anchor] of anchors) {
    if (net === '0') {
      if (!hasGroundFlag) {
        addFlag(anchor.x, anchor.y, '0');
        hasGroundFlag = true;
      }
      continue;
    }
    if (net === 'NC' || /^nc_/i.test(net)) continue;
    addFlag(anchor.x, anchor.y, netFlagName(net), { componentId: anchor.component.id, pinId: anchor.pinId });
  }

  for (const wire of document.wires) {
    if (!wire.points.length) continue;
    const first = wire.points[0];
    const last = wire.points[wire.points.length - 1];
    if (instrumentPins.some((pin) => nearPoint(pin, { x: first[0], y: first[1] }) || nearPoint(pin, { x: last[0], y: last[1] }))) {
      continue;
    }
    for (let index = 0; index + 1 < wire.points.length; index += 1) {
      const [x1, y1] = wire.points[index];
      const [x2, y2] = wire.points[index + 1];
      if (Math.abs(x1 - x2) < 0.01 && Math.abs(y1 - y2) < 0.01) continue;
      wires.push({ id: `ms14-w-${wireCounter}`, x1, y1, x2, y2 });
      wireCounter += 1;
    }
  }

  if (wires.length) {
    warnings.push(`已导入 ${wires.length} 条原始导线；元件符号按原始引脚坐标对齐。`);
  }
  if (!components.length) {
    warnings.push('没有可转换的电路元件。');
    incomplete = true;
  }
  if (!wires.length) {
    warnings.push('原图没有可导入的导线，或导线只连接到被跳过的仪器。');
  }

  for (const model of usedModels) {
    if (!modelBlocks.has(model.toLowerCase())) {
      warnings.push(`没有找到模型 ${model} 的定义；编辑器可能使用通用模型或报错。`);
    }
  }

  const modelLines = [...usedModels]
    .map((model) => modelBlocks.get(model.toLowerCase()))
    .filter((block): block is string => Boolean(block));
  const directives = [
    '* 由 Multisim .ms14 转换：保留原始导线，元件符号按原始引脚坐标对齐。',
    directiveText.trim() || '.tran 1u 5m',
    ...modelLines,
  ].join('\n');

  return {
    schematic: { components, wires, flags },
    directives,
    warnings: [...new Set(warnings)],
    incomplete,
    converted: components.filter((component) => component.kind !== 'unknown').length,
    placeholders,
    skippedInstruments,
  };
}
