import { attribute, childElements, decodeText, firstChild } from './dom';
import type { Ms14Component } from './types';

export interface Ms14CircuitData {
  components: Ms14Component[];
  nets: string[];
  bodyLines: string[];
  nodes: string[];
  warnings: string[];
  savedTransient: boolean;
  savedAc: boolean;
  defaultDirective: string;
}

interface ModelEntry {
  name: string;
  text: string;
}

const MULTIPLIERS: Record<string, number> = {
  t: 1e12,
  g: 1e9,
  meg: 1e6,
  k: 1e3,
  m: 1e-3,
  mil: 25.4e-6,
  u: 1e-6,
  n: 1e-9,
  p: 1e-12,
  f: 1e-15,
};

function parseSpiceNumber(value: string): number {
  const match = /^\s*([-+0-9.eE]+)\s*(meg|mil|[tgkmunpf])?\s*\w*\s*$/i.exec(value);
  if (!match) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) throw new Error(`无法解析数值 ${value}`);
    return parsed;
  }
  return Number(match[1]) * (MULTIPLIERS[(match[2] ?? '').toLowerCase()] ?? 1);
}

function evaluateArithmetic(source: string): number {
  const tokens = source.match(/\d*\.?\d+(?:[eE][-+]?\d+)?|[-+*/()]/g) ?? [];
  if (tokens.join('') !== source.replace(/\s+/g, '')) throw new Error('表达式无效');
  let index = 0;
  const take = () => tokens[index++];
  const factor = (): number => {
    const token = take();
    if (token === '-') return -factor();
    if (token === '+') return factor();
    if (token === '(') {
      const value = expression();
      if (take() !== ')') throw new Error('括号不匹配');
      return value;
    }
    const value = Number(token);
    if (!Number.isFinite(value)) throw new Error('数字无效');
    return value;
  };
  const term = (): number => {
    let value = factor();
    while (tokens[index] === '*' || tokens[index] === '/') {
      const operator = take();
      const right = factor();
      value = operator === '*' ? value * right : value / right;
    }
    return value;
  };
  const expression = (): number => {
    let value = term();
    while (tokens[index] === '+' || tokens[index] === '-') {
      const operator = take();
      const right = term();
      value = operator === '+' ? value + right : value - right;
    }
    return value;
  };
  const value = expression();
  if (index !== tokens.length) throw new Error('表达式尾部无效');
  return value;
}

function safeName(value: string): string {
  return value.replace(/[^A-Za-z0-9_]/g, '_');
}

function modelFromText(text: string): { name: string; text: string } {
  const start = text.search(/^\.(model|subckt)\b/im);
  if (start < 0) return { name: '', text };
  const body = text.slice(start);
  const match = /^\.(model|subckt)\s+(\S+)/im.exec(body);
  return { name: match?.[2] ?? '', text: body };
}

function expandConditionals(template: string, params: string[]): string {
  return template.replace(/%v(\d+)\?([\s\S]*?)%v:([\s\S]*?)%v;/g, (_, rawIndex: string, whenTrue: string, whenFalse: string) => {
    const value = params[Number(rawIndex)];
    return value !== undefined && !['', '0', '0.0'].includes(value) ? whenTrue : whenFalse;
  });
}

function replacePins(template: string, pins: Record<string, string>, ref: string): string {
  const names = Object.keys(pins).sort((a, b) => b.length - a.length);
  return template.replace(/%t([\w+\-]+)/g, (whole, tail: string) => {
    const hit = names.find((name) => tail.startsWith(name));
    if (!hit) return whole;
    const remainder = tail.slice(hit.length);
    const net = pins[hit];
    const node = !net || ['?', 'NC'].includes(net) ? `nc_${ref}_${hit}` : net;
    return `${node}${remainder}`;
  });
}

function expandArithmetic(template: string, params: string[]): string {
  return template.replace(/<([^<>]*)>/g, (whole, body: string) => {
    if (!/^[#\w\s.*+\-/()]+$/.test(body) || !body.includes('#')) return whole;
    try {
      const expression = body.replace(/#(\d+)/g, (_, index: string) => String(parseSpiceNumber(params[Number(index)] ?? '0')));
      if (!/^[\d\s.eE+\-*/()]+$/.test(expression)) return whole;
      return String(evaluateArithmetic(expression));
    } catch {
      return whole;
    }
  });
}

function replaceTokens(template: string, component: Ms14Component, modelName: string): string {
  let line = expandConditionals(component.template, component.params);
  line = expandArithmetic(line, component.params);
  line = line.replace(/#(\d+)/g, (_, index: string) => component.params[Number(index)] ?? '0');
  line = replacePins(line, component.pins, component.ref);
  line = line.replace(/%S(\d+)/g, (_, index: string) => component.strings[Number(index)] ?? '');
  line = line.replace(/%m/g, modelName).replace(/%p/g, component.ref);
  return line;
}

function cleanupExpandedLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .filter((line) => !/^\s*\+\s*distof[12]\b/i.test(line))
    .map((line) => line.trimEnd())
    .filter((line, index, array) => line.length > 0 || (index > 0 && index < array.length - 1));
}

function savedTransientDirective(xml: string): string | null {
  const match = /ANALYSIS:list\{TSTEP:(?:string|double)\{([^}]*)\}\s*TSTOP:double\{([^}]*)\}\s*TSTART:double\{([^}]*)\}\s*TMAX:(?:string|double)\{([^}]*)\}\s*IC:string\{([^}]*)\}/.exec(xml);
  if (!match) return null;
  const stop = Number(match[2]);
  const start = Number(match[3]);
  if (!Number.isFinite(stop) || !stop || stop >= 1e20) return null;
  const step = match[1] === 'calculate' ? 1e-5 : Number(match[1]) || 1e-5;
  const max = match[4] === 'calculate' ? 1e-5 : Number(match[4]) || 1e-5;
  const uic = match[5] === 'zero_ic' ? ' uic' : '';
  return `.tran ${step} ${stop} ${Number.isFinite(start) ? start : 0} ${max}${uic}`;
}

function hasSavedAc(xml: string): boolean {
  return /ANALYSIS:list\{VARIATION:string\{\w+\}\s*NPOINTS_PER_VARIATION:double\{[^}]+\}\s*FSTART:double\{[^}]+\}\s*FSTOP:double\{[^}]+\}/.test(xml);
}

function addShuntLines(lines: string[], nodes: string[]): void {
  let index = 1;
  for (const node of nodes) {
    if (node === '0' || !node) continue;
    if (!/^[A-Za-z0-9_]+$/.test(node)) {
      // Non-standard node names are left to the original netlist.
      continue;
    }
    lines.push(`Rshunt_${index} ${node} 0 1e12`);
    index += 1;
  }
}

export function extractCircuit(xmlText: string, document: Document): Ms14CircuitData {
  const items = new Map<string, Element>();
  for (const item of Array.from(document.getElementsByTagName('Item'))) {
    const id = item.getAttribute('CiID');
    const content = childElements(item)[0];
    if (id && content) items.set(id, content);
  }

  const componentMap = new Map<string, Ms14Component>();
  for (const [cid, element] of items) {
    if (element.nodeName !== 'CiComponent') continue;
    const paramList = element.getElementsByTagName('CiaParamList')[0] ?? null;
    const list = (name: string) => {
      if (!paramList) return [];
      const holder = firstChild(paramList, name);
      return holder ? childElements(holder).map((item) => decodeText(attribute(item, 'Value'))) : [];
    };
    const params = list('parameters');
    const strings = list('strings');
    const collStrings = Array.from(element.getElementsByTagName('CiaCollString')).map((collection) => {
      const stringsNode = firstChild(collection, 'strings');
      return stringsNode ? childElements(stringsNode).map((item) => decodeText(attribute(item, 'Value'))) : [];
    });
    const c0 = collStrings[0] ?? [];
    const templateNode = element.getElementsByTagName('CiaSpiceTmpltExprt')[0];
    componentMap.set(cid, {
      cid,
      ref: decodeText(attribute(element, 'LocalName')),
      family: c0[0] ?? '',
      part: c0[1] ?? '',
      modelName: c0[3] ?? '',
      modelRef: attribute(element, 'Model'),
      group: c0[14] ?? '',
      pins: {},
      template: templateNode ? decodeText(attribute(templateNode, 'String')) : '',
      params,
      strings,
      modelText: c0.find((value) => /\.(model|subckt)/i.test(value)) ?? '',
      spiceLines: [],
    });
  }

  const models = new Map<string, ModelEntry>();
  for (const [cid, element] of items) {
    if (element.nodeName !== 'CiModel') continue;
    const stringNode = Array.from(element.getElementsByTagName('CiaCString')).find((node) => attribute(node, 'String'));
    if (!stringNode) continue;
    models.set(cid, {
      name: decodeText(attribute(element, 'LocalName')),
      text: decodeText(attribute(stringNode, 'String')),
    });
  }

  const nodes = new Map<string, string>();
  for (const [cid, element] of items) {
    if (element.nodeName === 'CiNode') nodes.set(cid, decodeText(attribute(element, 'LocalName')));
  }

  for (const element of items.values()) {
    if (element.nodeName !== 'CiPort') continue;
    const component = componentMap.get(attribute(element, 'Component'));
    if (!component) continue;
    const nodesNode = firstChild(element, 'Nodes');
    const firstNode = nodesNode ? childElements(nodesNode)[0] : null;
    const nodeId = firstNode?.getAttribute('CiID') || '';
    component.pins[decodeText(attribute(element, 'LocalName'))] = nodes.get(nodeId) ?? 'NC';
  }

  for (const component of componentMap.values()) {
    if (component.modelText) continue;
    const model = models.get(component.modelRef);
    if (model) {
      component.modelName = model.name;
      component.modelText = model.text;
    }
  }

  const warnings: string[] = [];
  const lines: string[] = [];
  const modelLines: string[] = [];
  const modelSeen = new Set<string>();

  for (const component of componentMap.values()) {
    if (!component.template) {
      if (component.ref && component.ref !== '0' && component.family !== 'POWER_SOURCES') {
        warnings.push(`元件 ${component.ref} 没有 SPICE 模板，已跳过。`);
      }
      continue;
    }
    if (/^XSC/i.test(component.ref)) {
      lines.push(`* 已跳过示波器 ${component.ref}`);
      continue;
    }

    let modelName = component.modelName;
    let modelText = component.modelText;
    if (modelText) {
      const extracted = modelFromText(modelText);
      if (extracted.name) modelName = extracted.name;
      modelText = extracted.text;
    }
    const safeModel = safeName(modelName || `${component.ref}_model`);
    const expanded = replaceTokens(component.template, component, safeModel);
    const expandedLines = cleanupExpandedLines(expanded);
    component.spiceLines = expandedLines;
    lines.push(...expandedLines);

    if (/%(?:v|t|m|p|S)\d*/.test(expanded)) {
      warnings.push(`元件 ${component.ref} 的 SPICE 模板有未展开的占位符。`);
    }

    if (modelText) {
      const replaced = modelName ? modelText.replaceAll(modelName, safeModel) : modelText;
      if (!modelSeen.has(replaced)) {
        modelSeen.add(replaced);
        modelLines.push(replaced);
      }
    }
  }

  let body = lines.join('\n');
  body = body.replace(/!!!\s*BEGIN-INTERACT[\s\S]*?!!!\s*END-INTERACT/gi, (block) =>
    block
      .split('\n')
      .map((line) => (line.trimStart().startsWith('*') ? line : `* ${line}`))
      .join('\n'),
  );

  const bodyLines = [body.trim(), ...modelLines.map((model) => model.trim())].filter(Boolean).join('\n').split('\n');
  const allNodes = [...new Set([...nodes.values()].filter((node) => node && node !== '0'))].sort((a, b) => {
    const numericA = Number(a);
    const numericB = Number(b);
    if (Number.isFinite(numericA) && Number.isFinite(numericB)) return numericA - numericB;
    return a.localeCompare(b);
  });
  addShuntLines(bodyLines, allNodes);

  const transient = savedTransientDirective(xmlText);
  const ac = hasSavedAc(xmlText);
  if (!transient) {
    warnings.push('文件没有保存的瞬态分析设置；查看器将使用默认的 .tran 1u 5m。');
    if (ac) warnings.push('文件只保存了 AC 分析设置；Phase 3 查看器目前只运行 .tran 瞬态分析。');
  }
  if (!bodyLines.length) warnings.push('没有从 .ms14 中提取到可仿真的 SPICE 网表。');

  return {
    components: [...componentMap.values()],
    nets: [...new Set([...nodes.values()].filter(Boolean))],
    bodyLines,
    nodes: allNodes,
    warnings,
    savedTransient: Boolean(transient),
    savedAc: ac,
    defaultDirective: transient ?? '.tran 1u 5m',
  };
}
