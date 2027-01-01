export interface ParsedNetlist {
  title: string;
  sourceName: string;
  originalText: string;
  portableText: string;
  deck: string;
  vectors: string[];
  nodes: string[];
  warnings: string[];
}

const ANALYSIS_DIRECTIVE = /^\s*\.(ac|dc|op|noise|tf|pz|sens|disto|four)\b/i;
const OUTPUT_DIRECTIVE = /^\s*\.(print|plot|probe|save|meas|measure)\b/i;
const INCLUDE_DIRECTIVE = /^\s*\.(include|lib)\b/i;

function elementNodes(line: string): string[] {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('*') || trimmed.startsWith('.') || trimmed.startsWith('+')) return [];
  const tokens = trimmed.split(/\s+/);
  const type = tokens[0]?.[0]?.toUpperCase();
  if (!type) return [];

  const pick = (indexes: number[]) => indexes.map((index) => tokens[index]).filter(Boolean);
  switch (type) {
    case 'R':
    case 'C':
    case 'L':
    case 'V':
    case 'I':
    case 'D':
    case 'B':
      return pick([1, 2]);
    case 'Q':
    case 'J':
      return pick([1, 2, 3]);
    case 'M':
    case 'E':
    case 'G':
    case 'S':
    case 'W':
    case 'T':
      return pick([1, 2, 3, 4]);
    case 'F':
    case 'H':
      return pick([1, 2]);
    case 'X': {
      let end = tokens.length;
      const paramsIndex = tokens.findIndex((token) => token.toLowerCase() === 'params:');
      if (paramsIndex > 0) end = paramsIndex;
      return tokens.slice(1, Math.max(1, end - 1));
    }
    default:
      return [];
  }
}

function normalizeNode(node: string): string | null {
  const clean = node.trim().replace(/^["']|["']$/g, '');
  if (!clean) return null;
  if (clean === '0' || clean.toLowerCase() === 'gnd' || clean.toLowerCase() === 'gnd!') return null;
  return clean;
}

/**
 * Phase-1 SPICE import: flat or hierarchical .tran decks without .control.
 * It preserves the original title line (SPICE always treats line 1 as a title)
 * and selects up to eight top-level nodes for plotting.
 */
export function parseSpiceNetlist(rawText: string, sourceName: string): ParsedNetlist {
  const text = rawText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trimEnd();
  if (!text.trim()) throw new Error('文件为空');

  const lines = text.split('\n');
  const titleLine = lines[0] ?? '';
  const title = titleLine.replace(/^\*\s*/, '').trim() || sourceName.replace(/\.[^.]+$/, '') || '外部 SPICE 网表';
  const warnings: string[] = [];
  const nodes: string[] = [];
  const seenNodes = new Set<string>();
  const kept: string[] = [];
  let inSubcircuit = 0;
  let tranArgs: string | null = null;
  let sawControl = false;

  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index];
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (/^\.control\b/i.test(trimmed)) {
      sawControl = true;
      break;
    }
    if (/^\.subckt\b/i.test(trimmed)) {
      inSubcircuit += 1;
      kept.push(line);
      continue;
    }
    if (/^\.ends\b/i.test(trimmed)) {
      inSubcircuit = Math.max(0, inSubcircuit - 1);
      kept.push(line);
      continue;
    }
    if (inSubcircuit > 0) {
      kept.push(line);
      continue;
    }
    if (/^\.end\b/i.test(trimmed)) continue;
    if (/^\.tran\b/i.test(trimmed)) {
      if (!tranArgs) {
        tranArgs = trimmed.replace(/^\.tran\s*/i, '').trim();
      }
      continue;
    }
    if (ANALYSIS_DIRECTIVE.test(trimmed) || OUTPUT_DIRECTIVE.test(trimmed)) continue;
    if (INCLUDE_DIRECTIVE.test(trimmed)) {
      warnings.push('网表包含 .include/.lib；首版不会上传外部模型文件，运行可能因找不到模型而失败。');
    }

    kept.push(line);
    if (inSubcircuit === 0) {
      for (const node of elementNodes(line)) {
        const clean = normalizeNode(node);
        if (!clean) continue;
        const key = clean.toLowerCase();
        if (seenNodes.has(key)) continue;
        seenNodes.add(key);
        nodes.push(clean);
      }
    }
  }

  if (sawControl) {
    throw new Error('首版暂不支持带 .control 控制块的网表；请只保留元件、模型和 .tran 指令。');
  }
  if (!tranArgs) {
    throw new Error('首版外部网表只支持 .tran 瞬态分析；没有找到 .tran 指令。');
  }
  if (!nodes.length) {
    throw new Error('没有从网表中找到可输出的顶层节点。');
  }

  const selected = nodes.slice(0, 8);
  if (nodes.length > selected.length) {
    warnings.push(`网表包含 ${nodes.length} 个顶层节点，首版仅输出前 ${selected.length} 个。`);
  }
  const vectors = selected.map((node) => `v(${node})`);
  const keptText = kept.join('\n');
  const portableText = `${titleLine}\n${keptText}\n.tran ${tranArgs}\n.end\n`;
  const deck = [
    titleLine,
    keptText,
    '.control',
    `tran ${tranArgs}`,
    `wrdata /work/out.csv ${vectors.join(' ')}`,
    '.endc',
    '.end',
    '',
  ].join('\n');

  return {
    title,
    sourceName,
    originalText: rawText,
    portableText,
    deck,
    vectors,
    nodes: selected,
    warnings,
  };
}
