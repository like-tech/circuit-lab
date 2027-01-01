import { orientationFromLtspice, LTSPICE_SYMBOL_MAP, symbolFor } from './symbols';
import type { AscImportResult, SchComponent, Schematic, SymbolKind } from './types';

function symbolBaseName(rawName: string): string {
  return rawName.split(/[\\/]/).pop()?.toLowerCase() ?? rawName.toLowerCase();
}

function nextName(prefix: string, used: Set<string>): string {
  let index = 1;
  let candidate = `${prefix}${index}`;
  while (used.has(candidate.toLowerCase())) {
    index += 1;
    candidate = `${prefix}${index}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

export function parseAsc(text: string, sourceName: string): AscImportResult {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const components: SchComponent[] = [];
  const warnings: string[] = [];
  const directives: string[] = [];
  const unknownNames = new Map<string, string>();
  const schematic: Schematic = { components, wires: [], flags: [] };
  const usedNames = new Set<string>();
  let current: SchComponent | null = null;
  let currentValue = '';
  let currentValue2 = '';
  let currentSpiceModel = '';
  let counter = 0;

  const finishCurrent = () => {
    if (!current) return;
    if (current.kind === 'unknown') {
      if (!current.name) current.name = nextName('U', usedNames);
      current.value = current.value || '';
    } else {
      const symbol = symbolFor(current.kind);
      if (!current.name) current.name = nextName(symbol.prefix, usedNames);
      if (!current.value) current.value = currentSpiceModel || currentValue2 || symbol.defaultValue;
    }
    current = null;
    currentValue = '';
    currentValue2 = '';
    currentSpiceModel = '';
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('SYMBOL ')) {
      finishCurrent();
      const match = line.match(/^SYMBOL\s+(\S+)\s+(-?\d+)\s+(-?\d+)\s+([RM]\d+)\s*$/i);
      if (!match) continue;
      const [, rawName, x, y, orientation] = match;
      const base = symbolBaseName(rawName);
      const mapped = LTSPICE_SYMBOL_MAP[base];
      const kind: SymbolKind = mapped ?? 'unknown';
      const { rotation, mirror } = orientationFromLtspice(orientation);
      if (!mapped) {
        unknownNames.set(base, rawName);
        warnings.push(`未支持 LTspice 符号 "${rawName}"；导入为占位符，不参与仿真。`);
      }
      current = {
        id: `asc-${counter++}`,
        kind,
        x: Number(x),
        y: Number(y),
        rotation,
        mirror,
        name: '',
        value: '',
        unknownName: mapped ? undefined : rawName,
      };
      components.push(current);
      continue;
    }

    if (line.startsWith('SYMATTR ')) {
      if (!current) continue;
      const match = line.match(/^SYMATTR\s+(\S+)\s*(.*)$/i);
      if (!match) continue;
      const key = match[1].toLowerCase();
      const value = match[2].trim().replace(/^"(.*)"$/, '$1');
      if (key === 'instname') current.name = value;
      else if (key === 'value') {
        currentValue = value;
        current.value = value;
      } else if (key === 'value2') currentValue2 = value;
      else if (key === 'spicemodel') currentSpiceModel = value;
      else if (key === 'modelname' && current.kind === 'unknown') current.unknownName = value;
      continue;
    }

    if (line.startsWith('WIRE ')) {
      const match = line.match(/^WIRE\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)\s*$/i);
      if (match) {
        schematic.wires.push({
          id: `wire-${counter++}`,
          x1: Number(match[1]),
          y1: Number(match[2]),
          x2: Number(match[3]),
          y2: Number(match[4]),
        });
      }
      continue;
    }

    if (line.startsWith('FLAG ')) {
      const match = line.match(/^FLAG\s+(-?\d+)\s+(-?\d+)\s+(.+)$/i);
      if (match) {
        schematic.flags.push({
          id: `flag-${counter++}`,
          x: Number(match[1]),
          y: Number(match[2]),
          name: match[3].trim(),
        });
      }
      continue;
    }

    if (line.startsWith('TEXT ')) {
      const match = line.match(/^TEXT\s+(-?\d+)\s+(-?\d+)\s+\S+\s+\d+\s+(.*)$/i);
      if (!match) continue;
      const content = match[3];
      if (content.startsWith('!')) {
        const directive = content.slice(1).trim();
        if (directive) directives.push(directive);
      }
      continue;
    }
  }
  finishCurrent();

  if (unknownNames.size) {
    warnings.push(`未支持符号：${[...new Set(unknownNames.values())].join(', ')}。`);
  }
  if (!components.some((component) => component.kind !== 'unknown')) {
    warnings.push('没有发现当前编辑器支持的模拟元件。');
  }

  return {
    schematic,
    directives,
    warnings,
    title: sourceName.replace(/\.[^.]+$/, '') || 'LTspice 电路',
    sourceName,
  };
}
