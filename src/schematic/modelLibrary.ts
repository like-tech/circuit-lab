import type { SymbolKind } from './types';

export interface CustomModelDefinition {
  id: string;
  name: string;
  kind: SymbolKind;
  pinCount: number;
  definition: string;
  sourceName: string;
  importedAt: number;
}

export interface ParsedModelFile {
  models: CustomModelDefinition[];
  warnings: string[];
}

const STORAGE_KEY = 'circuit-lab:custom-models-v1';

function modelKind(type: string): SymbolKind | null {
  switch (type.trim().toUpperCase()) {
    case 'D':
      return 'diode';
    case 'NPN':
      return 'npn';
    case 'PNP':
      return 'pnp';
    case 'NMOS':
      return 'nmos';
    case 'PMOS':
      return 'pmos';
    default:
      return null;
  }
}

function subcktPinCount(header: string): number {
  const tokens = header.replace(/^\.subckt\s+/i, '').trim().split(/\s+/);
  let count = 0;
  for (const token of tokens.slice(1)) {
    const lower = token.toLowerCase();
    if (lower === 'params:' || lower === 'param:' || token.includes('=')) break;
    count += 1;
  }
  return count;
}

export function parseModelFile(text: string, sourceName: string): ParsedModelFile {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const models: CustomModelDefinition[] = [];
  const warnings: string[] = [];
  const importedAt = Date.now();
  let counter = 0;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (!line || line.startsWith('*') || line.startsWith(';')) continue;

    if (/^\.model\b/i.test(line)) {
      const header = /^\.model\s+(\S+)\s+([A-Za-z]+)/i.exec(line);
      if (!header) continue;
      const block = [line];
      let next = index + 1;
      while (next < lines.length && lines[next].trim().startsWith('+')) {
        block.push(lines[next].trim());
        next += 1;
      }
      index = next - 1;
      const kind = modelKind(header[2]);
      if (!kind) {
        warnings.push(`已忽略 ${header[1]}：${header[2]} 类型暂不支持在编辑器中使用。`);
        continue;
      }
      const name = header[1];
      models.push({
        id: `model:${name.toLowerCase()}`,
        name,
        kind,
        pinCount: 0,
        definition: block.join('\n'),
        sourceName,
        importedAt: importedAt + counter,
      });
      counter += 1;
      continue;
    }

    if (/^\.subckt\b/i.test(line)) {
      const header = /^\.subckt\s+(\S+)/i.exec(line);
      if (!header) continue;
      const block: string[] = [];
      let next = index;
      while (next < lines.length) {
        const current = lines[next].trim();
        block.push(current);
        next += 1;
        if (/^\.ends\b/i.test(current)) break;
      }
      index = next - 1;
      const name = header[1];
      const pins = subcktPinCount(line);
      if (pins !== 3 && pins !== 5) {
        warnings.push(`已忽略子电路 ${name}：当前编辑器支持 3 脚或 5 脚子电路，文件里是 ${pins} 脚。`);
        continue;
      }
      models.push({
        id: `subckt:${name.toLowerCase()}`,
        name,
        kind: pins === 5 ? 'opamp5' : 'opamp',
        pinCount: pins,
        definition: block.join('\n'),
        sourceName,
        importedAt: importedAt + counter,
      });
      counter += 1;
    }
  }

  return { models, warnings };
}

export function loadCustomModels(): CustomModelDefinition[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is CustomModelDefinition => {
      if (!item || typeof item !== 'object') return false;
      const model = item as Partial<CustomModelDefinition>;
      return (
        typeof model.id === 'string' &&
        typeof model.name === 'string' &&
        typeof model.definition === 'string' &&
        (model.pinCount === 3 || model.pinCount === 5 || model.pinCount === 0)
      );
    });
  } catch {
    return [];
  }
}

export function saveCustomModels(models: CustomModelDefinition[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(models));
  } catch {
    // Storage may be unavailable; the current session still works.
  }
}

export function mergeCustomModels(
  existing: CustomModelDefinition[],
  incoming: CustomModelDefinition[],
): CustomModelDefinition[] {
  const merged = new Map(existing.map((model) => [model.id, model]));
  for (const model of incoming) merged.set(model.id, model);
  return [...merged.values()];
}

export function hasModelDefinition(directives: string, name: string): boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^\\s*\\.(?:model|subckt)\\s+${escaped}\\b`, 'im').test(directives);
}
