import { parseDirectives } from '../schematic/directives';
import type { NetlistBuild } from '../schematic/types';
import type { Ms14Document } from './types';

export function buildMs14Netlist(document: Ms14Document, directiveText: string): NetlistBuild {
  const directives = parseDirectives(directiveText);
  const warnings = [...document.warnings, ...directives.warnings];
  const nodeLimit = 8;
  const nodes = document.nodes.slice(0, nodeLimit);
  if (document.nodes.length > nodeLimit) {
    warnings.push(`当前只绘制前 ${nodeLimit} 个节点；电路还有 ${document.nodes.length - nodeLimit} 个节点。`);
  }
  if (!document.bodyLines.length) warnings.push('没有可仿真的 SPICE 网表。');

  const analysisLine = directives.analysisLine ?? '.tran 1u 5m';
  const lines = [
    `* Circuit Lab MS14 import: ${document.title}`,
    ...document.bodyLines,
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
    warnings: [...new Set(warnings)],
    usedModels: [],
  };
}
