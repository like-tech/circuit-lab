export interface ParsedDirectives {
  analysisLine: string | null;
  otherLines: string[];
  warnings: string[];
  definedModels: Set<string>;
  definedSubcircuits: Set<string>;
}

const IGNORED_ANALYSIS = /^\.(ac|dc|op|noise|tf|pz|sens|disto|four|step)\b/i;
const IGNORED_OUTPUT = /^\.(print|plot|probe|save|meas|measure|savebias|loadbias)\b/i;
const KEPT_DIRECTIVE = /^\.(model|subckt|ends|param|func|options|option|ic|nodeset|temp|global|if|else|elseif|endif|csparam|title)\b/i;

export function parseDirectives(text: string): ParsedDirectives {
  const warnings: string[] = [];
  const otherLines: string[] = [];
  const definedModels = new Set<string>();
  const definedSubcircuits = new Set<string>();
  let analysisLine: string | null = null;
  let sawIgnoredAnalysis = false;
  let subcktDepth = 0;

  for (const rawLine of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('*') || line.startsWith(';')) continue;

    if (subcktDepth > 0) {
      if (/^\.subckt\b/i.test(line)) {
        subcktDepth += 1;
        otherLines.push(line);
        continue;
      }
      if (/^\.ends\b/i.test(line)) {
        subcktDepth = Math.max(0, subcktDepth - 1);
        otherLines.push(line);
        continue;
      }
      otherLines.push(line);
      continue;
    }

    if (line.startsWith('+')) {
      otherLines.push(line);
      continue;
    }
    if (/^\.tran\b/i.test(line)) {
      if (!analysisLine) analysisLine = line;
      continue;
    }
    if (IGNORED_ANALYSIS.test(line)) {
      sawIgnoredAnalysis = true;
      continue;
    }
    if (IGNORED_OUTPUT.test(line)) continue;
    if (/^\.(include|lib)\b/i.test(line)) {
      warnings.push(`已忽略 ${line.split(/\s+/)[0]}：纯静态站点不会上传外部模型文件。`);
      continue;
    }
    if (/^\.(control|endc)\b/i.test(line)) {
      warnings.push('已忽略 .control 控制块；仿真控制由 Circuit Lab 生成。');
      continue;
    }
    if (/^\.end\b/i.test(line)) continue;

    const modelMatch = line.match(/^\.model\s+(\S+)/i);
    if (modelMatch) definedModels.add(modelMatch[1].toLowerCase());
    const subcktMatch = line.match(/^\.subckt\s+(\S+)/i);
    if (subcktMatch) definedSubcircuits.add(subcktMatch[1].toLowerCase());

    if (KEPT_DIRECTIVE.test(line) || (line.startsWith('.') && !/^\.(control|endc|end)\b/i.test(line))) {
      otherLines.push(line);
      if (subcktMatch) subcktDepth = 1;
      continue;
    }
    if (!line.startsWith('.')) {
      warnings.push(`已忽略非指令文本：${line.slice(0, 60)}`);
    }
  }

  if (sawIgnoredAnalysis) {
    warnings.push('当前原理图仿真只运行 .tran 瞬态分析；其它分析指令已忽略。');
  }
  if (!analysisLine) {
    warnings.push('未找到 .tran 指令，仿真将使用默认的 .tran 1u 5m。');
  }
  return { analysisLine, otherLines, warnings, definedModels, definedSubcircuits };
}
