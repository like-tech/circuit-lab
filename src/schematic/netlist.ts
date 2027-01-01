import { extractNets } from './connectivity';
import { parseDirectives } from './directives';
import { bjtModel, diodeModel, mosModel, opamp5Subcircuit, opampSubcircuit } from './models';
import { symbolFor } from './symbols';
import type { NetlistBuild, SchComponent, Schematic } from './types';

function keepName(component: SchComponent, prefix: string): string {
  const name = component.name.trim();
  if (!name) return prefix;
  return name.toUpperCase().startsWith(prefix.toUpperCase()) ? name : `${prefix}${name}`;
}

function displayValue(component: SchComponent): string {
  const value = component.value.trim();
  return value || symbolFor(component.kind).defaultValue;
}

interface ModelState {
  models: string[];
  add(name: string, definition: string, warning?: string): void;
  has(name: string): boolean;
  warnings: string[];
  used: string[];
}

function makeModelState(definedModels: Set<string>, definedSubcircuits: Set<string>): ModelState {
  const models: string[] = [];
  const warnings: string[] = [];
  const used: string[] = [];
  const added = new Set<string>();

  function has(name: string): boolean {
    const key = name.toLowerCase();
    return definedModels.has(key) || definedSubcircuits.has(key) || added.has(key);
  }

  function add(name: string, definition: string, warning?: string): void {
    if (has(name)) return;
    added.add(name.toLowerCase());
    models.push(definition);
    used.push(name);
    if (warning) warnings.push(warning);
  }

  return { models, add, has, warnings, used };
}

export function buildNetlist(schematic: Schematic, directiveText: string): NetlistBuild {
  const extraction = extractNets(schematic);
  const directives = parseDirectives(directiveText);
  const warnings = [...extraction.warnings, ...directives.warnings];
  const state = makeModelState(directives.definedModels, directives.definedSubcircuits);
  const componentLines: string[] = [];
  const names = new Map<string, number>();

  // Avoid duplicate reference designators, which would make SPICE ambiguous.
  for (const component of schematic.components) {
    const key = component.name.trim().toLowerCase();
    if (!key) continue;
    names.set(key, (names.get(key) ?? 0) + 1);
  }
  for (const [name, count] of names.entries()) {
    if (count > 1) warnings.push(`元件位号 "${name}" 重复 ${count} 次。`);
  }

  for (const component of schematic.components) {
    const symbol = symbolFor(component.kind);
    if (component.kind === 'unknown') {
      warnings.push(`未支持元件 ${component.unknownName ?? component.name} 未进入仿真网表。`);
      continue;
    }
    const nets = symbol.netlistPins.map((pinId) => extraction.pinNets.get(`${component.id}:${pinId}`) ?? '0');
    if (nets.some((net) => !net)) {
      warnings.push(`元件 ${component.name} 存在未连接引脚。`);
    }
    switch (component.kind) {
      case 'res':
      case 'cap':
      case 'ind': {
        const prefix = component.kind === 'res' ? 'R' : component.kind === 'cap' ? 'C' : 'L';
        componentLines.push(`${keepName(component, prefix)} ${nets[0]} ${nets[1]} ${displayValue(component)}`);
        break;
      }
      case 'voltage':
        componentLines.push(`${keepName(component, 'V')} ${nets[0]} ${nets[1]} ${component.value.trim() || '0'}`);
        break;
      case 'current':
        componentLines.push(`${keepName(component, 'I')} ${nets[0]} ${nets[1]} ${component.value.trim() || '0'}`);
        break;
      case 'diode': {
        const model = displayValue(component);
        if (!state.has(model)) {
          const choice = diodeModel(model);
          state.add(model, choice.definition, choice.warning);
        }
        componentLines.push(`${keepName(component, 'D')} ${nets[0]} ${nets[1]} ${model}`);
        break;
      }
      case 'npn':
      case 'pnp': {
        const polarity = component.kind === 'npn' ? 'NPN' : 'PNP';
        const model = displayValue(component) || polarity;
        if (!state.has(model)) {
          const choice = bjtModel(model, polarity);
          state.add(model, choice.definition, choice.warning);
        }
        componentLines.push(`${keepName(component, 'Q')} ${nets[0]} ${nets[1]} ${nets[2]} ${model}`);
        break;
      }
      case 'nmos':
      case 'pmos': {
        const polarity = component.kind === 'nmos' ? 'NMOS' : 'PMOS';
        const model = displayValue(component) || polarity;
        if (!state.has(model)) {
          const choice = mosModel(model, polarity);
          state.add(model, choice.definition, choice.warning);
        }
        componentLines.push(`${keepName(component, 'M')} ${nets[0]} ${nets[1]} ${nets[2]} ${nets[2]} ${model}`);
        break;
      }
      case 'opamp': {
        const model = displayValue(component) || 'OPAMP';
        if (!state.has(model)) {
          state.add(model, opampSubcircuit(model), `运算放大器模型 "${model}" 未找到，使用通用宏模型。`);
        }
        componentLines.push(`${keepName(component, 'X')} ${nets[0]} ${nets[1]} ${nets[2]} ${model}`);
        break;
      }
      case 'opamp5': {
        const model = displayValue(component) || 'OPAMP5';
        if (!state.has(model)) {
          state.add(model, opamp5Subcircuit(model), `五脚运放模型 "${model}" 未找到，使用通用宏模型。`);
        }
        componentLines.push(`${keepName(component, 'X')} ${nets[0]} ${nets[1]} ${nets[2]} ${nets[3]} ${nets[4]} ${model}`);
        break;
      }
      default:
        break;
    }
  }

  if (!componentLines.length) {
    warnings.push('没有可进入仿真的元件。');
  }
  if (![...extraction.pinNets.values()].some((net) => net === '0')) {
    warnings.push('未检测到地网络（0）；SPICE 可能无法求解。');
  }

  const analysisLine = directives.analysisLine ?? '.tran 1u 5m';
  const nodeLimit = 8;
  const allNodes = extraction.nodes;
  const nodes = allNodes.slice(0, nodeLimit);
  if (allNodes.length > nodeLimit) {
    warnings.push(`当前只绘制前 ${nodeLimit} 个节点；电路还有 ${allNodes.length - nodeLimit} 个节点。`);
  }

  const lines = [
    '* Circuit Lab schematic',
    ...componentLines,
    ...state.models,
    ...directives.otherLines,
    analysisLine,
  ];
  const netlist = [...lines, '.end', ''].join('\n');
  const deck = [
    ...lines,
    '.control',
    'run',
    `wrdata /work/out.csv ${nodes.map((node) => `v(${node})`).join(' ')}`,
    '.endc',
    '.end',
    '',
  ].join('\n');

  return {
    netlist,
    deck,
    nodes,
    warnings: [...warnings, ...state.warnings],
    usedModels: state.used,
  };
}
