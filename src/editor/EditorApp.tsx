import { useEffect, useMemo, useRef, useState } from 'react';
import { ScopeCanvas } from '../components/ScopeCanvas';
import { SimulationClient } from '../engine/client';
import type { SimChunkMessage } from '../engine/protocol';
import { downloadText, fileStem, safeFilename } from '../lib/files';
import {
  PROJECT_FILE_EXTENSION,
  PROJECT_FILE_FORMAT,
  PROJECT_FILE_VERSION,
  parseProjectFile,
  type ProjectFile,
} from '../lib/project';
import { appUrl } from '../lib/base';
import { base64ToBytes, bytesToBase64, takeOpenHandoff } from '../lib/handoff';
import { addRecentFile } from '../lib/history';
import { formatCount, formatDuration } from '../lib/units';
import { parseWrdata, type Waveform } from '../lib/waveform';
import { convertMs14ToSchematic } from '../ms14/convert';
import { decodeMs14 } from '../ms14/decode';
import { Ms14Viewer } from '../ms14/Ms14Viewer';
import { parseMs14Xml } from '../ms14/index';
import { buildMs14Netlist } from '../ms14/netlist';
import type { Ms14Document } from '../ms14/types';
import { parseAsc } from '../schematic/asc';
import {
  COMPONENT_CATEGORIES,
  COMPONENT_PRESET_COUNT,
  type ComponentPreset,
} from '../schematic/catalog';
import { blankSchematicDocument, defaultSchematicDocument } from '../schematic/defaults';
import {
  hasModelDefinition,
  loadCustomModels,
  mergeCustomModels,
  parseModelFile,
  saveCustomModels,
  type CustomModelDefinition,
} from '../schematic/modelLibrary';
import { buildNetlist } from '../schematic/netlist';
import { normalizeRotation, pinWorld, symbolFor } from '../schematic/symbols';
import { SchematicCanvas } from '../schematic/SchematicCanvas';
import type { EditorTool, SchComponent, SchFlag, Schematic, SymbolKind, ViewBox } from '../schematic/types';

type NoticeKind = 'info' | 'success' | 'error';

interface Notice {
  kind: NoticeKind;
  text: string;
}

interface RunInfo {
  durationMs: number;
  rows: number;
  traces: number;
  nodes: string[];
}

const LAST_RUN_MESSAGE = '点击“运行”后会在这里显示波形。';
const Y_SCALE_OPTIONS = [
  { id: 'auto', label: '自动', range: null },
  { id: '1', label: '±1 V', range: { min: -1, max: 1 } },
  { id: '2', label: '±2 V', range: { min: -2, max: 2 } },
  { id: '5', label: '±5 V', range: { min: -5, max: 5 } },
  { id: '10', label: '±10 V', range: { min: -10, max: 10 } },
  { id: '24', label: '±24 V', range: { min: -24, max: 24 } },
] as const;
const SPEED_OPTIONS = [
  { value: 0, label: '最快' },
  { value: 12, label: '快' },
  { value: 45, label: '中' },
  { value: 110, label: '慢' },
];
const CHUNK_COUNT = 80;

function mergeWaveform(current: Waveform | null, chunk: SimChunkMessage): Waveform {
  if (!current || current.header.length !== chunk.header.length) {
    return { header: chunk.header, columns: chunk.columns.map((column) => [...column]) };
  }
  return {
    header: chunk.header,
    columns: chunk.columns.map((column, index) => [...(current.columns[index] ?? []), ...column]),
  };
}

function nextId(prefix: string): string {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${random}`;
}

function toggleId(current: string[], ids: string[]): string[] {
  const next = [...current];
  for (const id of ids) {
    const index = next.indexOf(id);
    if (index >= 0) next.splice(index, 1);
    else next.push(id);
  }
  return next;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function componentTypeLabel(component: SchComponent): string {
  return component.kind === 'unknown' ? '未支持元件' : symbolFor(component.kind).label;
}

function syncAttachedFlags(previous: Schematic, components: SchComponent[]): SchFlag[] {
  return previous.flags.map((flag) => {
    if (!flag.attach) return flag;
    const component = components.find((candidate) => candidate.id === flag.attach?.componentId);
    if (!component) return flag;
    const pin = symbolFor(component.kind).pins.find((candidate) => candidate.id === flag.attach?.pinId);
    if (!pin) return flag;
    const world = pinWorld(component, pin);
    return { ...flag, x: world.x, y: world.y };
  });
}

export default function EditorApp() {
  const initial = useMemo(() => defaultSchematicDocument(), []);
  const [schematic, setSchematic] = useState<Schematic>(initial.schematic);
  const [history, setHistory] = useState<Schematic[]>([]);
  const [future, setFuture] = useState<Schematic[]>([]);
  const [directives, setDirectives] = useState(initial.directives);
  const [sourceName, setSourceName] = useState('rc-example.asc');
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const [mode, setMode] = useState<'schematic' | 'ms14'>('schematic');
  const [ms14Document, setMs14Document] = useState<Ms14Document | null>(null);
  const [ms14Directive, setMs14Directive] = useState('.tran 1u 5m');
  const [ms14SourceName, setMs14SourceName] = useState('');
  const [tool, setTool] = useState<EditorTool>('select');
  const [placingKind, setPlacingKind] = useState<SymbolKind | null>(null);
  const [placingPreset, setPlacingPreset] = useState<ComponentPreset | null>(null);
  const [catalogFilter, setCatalogFilter] = useState('');
  const [customModels, setCustomModels] = useState<CustomModelDefinition[]>(() => loadCustomModels());
  const [selectedComponents, setSelectedComponents] = useState<string[]>([]);
  const [selectedWires, setSelectedWires] = useState<string[]>([]);
  const [selectedFlags, setSelectedFlags] = useState<string[]>([]);
  const [view, setView] = useState<ViewBox>({ x: -1300, y: -200, width: 1100, height: 650 });
  const [fitToken, setFitToken] = useState(0);
  const [waveform, setWaveform] = useState<Waveform | null>(null);
  const [runInfo, setRunInfo] = useState<RunInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [speedMs, setSpeedMs] = useState(12);
  const [yScale, setYScale] = useState('auto');
  const [simError, setSimError] = useState<string | null>(null);
  const [logText, setLogText] = useState('尚无运行日志。');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [offlineReady, setOfflineReady] = useState(false);

  const clientRef = useRef<SimulationClient | null>(null);
  const incrementalRunRef = useRef<number | null>(null);
  const runSequence = useRef(0);
  const stateVersion = useRef(0);
  const noticeTimer = useRef<number | null>(null);
  const ascFileInput = useRef<HTMLInputElement>(null);
  const projectFileInput = useRef<HTMLInputElement>(null);
  const modelFileInput = useRef<HTMLInputElement>(null);
  const ms14FileInput = useRef<HTMLInputElement>(null);
  const openFileInput = useRef<HTMLInputElement>(null);
  const keyHandlerRef = useRef<(event: KeyboardEvent) => void>(() => undefined);

  const catalogCategories = useMemo(() => {
    const query = catalogFilter.trim().toLowerCase();
    const customCategory = customModels.length
      ? {
          id: 'custom',
          label: '自定义模型',
          presets: customModels.map((model) => ({
            id: `custom:${model.id}`,
            label: model.name,
            kind: model.kind,
            value: model.name,
            definition: model.definition,
          })),
        }
      : null;
    const categories = customCategory ? [...COMPONENT_CATEGORIES, customCategory] : COMPONENT_CATEGORIES;
    return categories
      .map((category) => ({
        ...category,
        presets: category.presets.filter((preset) =>
          !query || `${category.label} ${preset.label} ${preset.value} ${preset.kind}`.toLowerCase().includes(query),
        ),
      }))
      .filter((category) => category.presets.length > 0);
  }, [catalogFilter, customModels]);
  const netlistBuild = useMemo(() => buildNetlist(schematic, directives), [schematic, directives]);
  const ms14Build = useMemo(
    () => (ms14Document ? buildMs14Netlist(ms14Document, ms14Directive) : null),
    [ms14Document, ms14Directive],
  );
  const warnings = useMemo(
    () => [...new Set([...importWarnings, ...netlistBuild.warnings])],
    [importWarnings, netlistBuild.warnings],
  );
  const previewMode = mode === 'ms14' && ms14Document !== null;
  const activeNetlist = previewMode ? ms14Build : netlistBuild;
  const activeWarnings = previewMode ? ms14Build?.warnings ?? [] : warnings;
  const activeSourceName = previewMode ? ms14SourceName || 'ms14 原图' : sourceName;
  const yRange = Y_SCALE_OPTIONS.find((option) => option.id === yScale)?.range ?? null;
  const selectedComponent = selectedComponents.length === 1
    ? schematic.components.find((component) => component.id === selectedComponents[0]) ?? null
    : null;
  const hasSelected = selectedComponents.length > 0 || selectedWires.length > 0 || selectedFlags.length > 0;
  const statusText = busy ? (paused ? '已暂停' : '仿真中…') : simError ? '运行错误' : waveform ? '就绪' : '等待运行';
  const runSummary = busy
    ? paused
      ? '已暂停 · 可查看当前波形'
      : '正在逐步计算波形…'
    : runInfo
      ? `最近运行 ${formatDuration(runInfo.durationMs)} · ${formatCount(runInfo.rows)} 个时间点 · ${runInfo.traces} 条轨迹`
      : LAST_RUN_MESSAGE;

  const showNotice = (kind: NoticeKind, text: string) => {
    setNotice({ kind, text });
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 5200);
  };

  useEffect(() => {
    const client = new SimulationClient();
    clientRef.current = client;
    return () => {
      runSequence.current += 1;
      client.terminate();
      clientRef.current = null;
    };
  }, []);

  useEffect(() => () => {
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
  }, []);

  useEffect(() => {
    if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
    let cancelled = false;
    void navigator.serviceWorker.ready.then(() => {
      if (!cancelled) setOfflineReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    stateVersion.current += 1;
    setWaveform(null);
    setRunInfo(null);
    setSimError(null);
  }, [schematic, directives, ms14Document, ms14Directive, mode]);

  useEffect(() => {
    const handoff = takeOpenHandoff();
    if (!handoff) return;
    window.history.replaceState({}, '', window.location.pathname);
    if (handoff.kind === 'new') {
      const blank = blankSchematicDocument();
      setSchematic(blank.schematic);
      setDirectives(blank.directives);
      setSourceName('未命名.asc');
      setMode('schematic');
      setMs14Document(null);
      setHistory([]);
      setFuture([]);
      setSelectedComponents([]);
      setSelectedWires([]);
      setSelectedFlags([]);
      setTool('select');
      setPlacingKind(null);
      setPlacingPreset(null);
      setFitToken((token) => token + 1);
      showNotice('info', '已新建空白原理图。');
      return;
    }
    if (handoff.kind === 'project') {
      void handleProjectFile(new File([handoff.text], handoff.name));
      return;
    }
    if (handoff.kind === 'asc') {
      void handleAscFile(new File([handoff.text], handoff.name));
      return;
    }
    if (handoff.kind === 'ms14') {
      void handleMs14File(new File([base64ToBytes(handoff.base64)], handoff.name));
    }
  }, []);

  function beginChange() {
    setHistory((previous) => [...previous, schematic]);
    setFuture([]);
  }

  function commit(next: Schematic) {
    beginChange();
    setSchematic(next);
  }

  function nextName(prefix: string): string {
    const used = new Set(schematic.components.map((component) => component.name.trim().toLowerCase()));
    let index = 1;
    let candidate = `${prefix}${index}`;
    while (used.has(candidate.toLowerCase())) {
      index += 1;
      candidate = `${prefix}${index}`;
    }
    return candidate;
  }

  function handleSelect(componentIds: string[], wireIds: string[], flagIds: string[], additive: boolean) {
    if (!additive) {
      setSelectedComponents(componentIds);
      setSelectedWires(wireIds);
      setSelectedFlags(flagIds);
      return;
    }
    setSelectedComponents((previous) => toggleId(previous, componentIds));
    setSelectedWires((previous) => toggleId(previous, wireIds));
    setSelectedFlags((previous) => toggleId(previous, flagIds));
  }

  function handlePlace(kind: SymbolKind, x: number, y: number) {
    const symbol = symbolFor(kind);
    const component: SchComponent = {
      id: nextId('c'),
      kind,
      x,
      y,
      rotation: 0,
      mirror: false,
      name: nextName(symbol.prefix),
      value: placingPreset?.kind === kind ? placingPreset.value : symbol.defaultValue,
    };
    commit({ ...schematic, components: [...schematic.components, component] });
    if (placingPreset?.definition && placingPreset.value) {
      const definition = placingPreset.definition;
      const modelName = placingPreset.value;
      setDirectives((previous) =>
        hasModelDefinition(previous, modelName) ? previous : previous.trim() ? `${previous.trim()}\n${definition}` : definition,
      );
    }
    setSelectedComponents([component.id]);
    setSelectedWires([]);
    setSelectedFlags([]);
  }

  function handleMoveComponents(updates: { id: string; x: number; y: number }[]) {
    const byId = new Map(updates.map((update) => [update.id, update]));
    setSchematic((previous) => {
      const components = previous.components.map((component) => {
        const update = byId.get(component.id);
        return update ? { ...component, x: update.x, y: update.y } : component;
      });
      return { ...previous, components, flags: syncAttachedFlags(previous, components) };
    });
  }

  function handleAddWires(segments: { x1: number; y1: number; x2: number; y2: number }[]) {
    const wires = segments
      .filter((segment) => Math.abs(segment.x1 - segment.x2) > 0.01 || Math.abs(segment.y1 - segment.y2) > 0.01)
      .map((segment) => ({ id: nextId('w'), ...segment }));
    if (!wires.length) return;
    commit({ ...schematic, wires: [...schematic.wires, ...wires] });
  }

  function handleAddFlag(name: string, x: number, y: number) {
    const duplicate = schematic.flags.some(
      (flag) => flag.name.toLowerCase() === name.toLowerCase() && Math.abs(flag.x - x) < 0.1 && Math.abs(flag.y - y) < 0.1,
    );
    if (duplicate) return;
    commit({ ...schematic, flags: [...schematic.flags, { id: nextId('f'), x, y, name }] });
  }

  function handleTool(next: EditorTool) {
    setTool(next);
    setPlacingKind(null);
    setPlacingPreset(null);
  }

  function handleRotate() {
    if (!selectedComponents.length) return;
    const ids = new Set(selectedComponents);
    const components = schematic.components.map((component) =>
      ids.has(component.id) ? { ...component, rotation: normalizeRotation(component.rotation + 90) } : component,
    );
    commit({ ...schematic, components, flags: syncAttachedFlags(schematic, components) });
    showNotice('info', '已旋转。手绘导线不会自动跟随；附着的网络标签会跟随。');
  }

  function handleMirror() {
    if (!selectedComponents.length) return;
    const ids = new Set(selectedComponents);
    const components = schematic.components.map((component) =>
      ids.has(component.id) ? { ...component, mirror: !component.mirror } : component,
    );
    commit({ ...schematic, components, flags: syncAttachedFlags(schematic, components) });
    showNotice('info', '已镜像。手绘导线不会自动跟随；附着的网络标签会跟随。');
  }

  function handleDelete() {
    if (!hasSelected) return;
    const componentIds = new Set(selectedComponents);
    const wireIds = new Set(selectedWires);
    const flagIds = new Set(selectedFlags);
    commit({
      ...schematic,
      components: schematic.components.filter((component) => !componentIds.has(component.id)),
      wires: schematic.wires.filter((wire) => !wireIds.has(wire.id)),
      flags: schematic.flags.filter(
        (flag) => !flagIds.has(flag.id) && !(flag.attach && componentIds.has(flag.attach.componentId)),
      ),
    });
    setSelectedComponents([]);
    setSelectedWires([]);
    setSelectedFlags([]);
  }

  function handleUndo() {
    if (!history.length) return;
    const previous = history[history.length - 1];
    setHistory(history.slice(0, -1));
    setFuture([schematic, ...future]);
    setSchematic(previous);
    setSelectedComponents([]);
    setSelectedWires([]);
    setSelectedFlags([]);
  }

  function handleRedo() {
    if (!future.length) return;
    const next = future[0];
    setFuture(future.slice(1));
    setHistory([...history, schematic]);
    setSchematic(next);
    setSelectedComponents([]);
    setSelectedWires([]);
    setSelectedFlags([]);
  }

  function updateSelectedComponent(field: 'name' | 'value', value: string) {
    if (!selectedComponent) return;
    beginChange();
    setSchematic({
      ...schematic,
      components: schematic.components.map((component) =>
        component.id === selectedComponent.id ? { ...component, [field]: value } : component,
      ),
    });
  }

  async function handleRun() {
    const client = clientRef.current;
    if (!client) return;
    if (!activeNetlist) return;
    if (!activeNetlist.nodes.length) {
      setSimError('当前原理图没有可输出的节点；请先放置并连接元件。');
      return;
    }
    const sequence = ++runSequence.current;
    const version = stateVersion.current;
    setBusy(true);
    setPaused(false);
    setSimError(null);
    setWaveform(null);
    setRunInfo(null);
    let receivedChunk = false;
    const run = client.runIncremental(
      activeNetlist.netlist,
      activeNetlist.nodes,
      CHUNK_COUNT,
      (chunk) => {
        if (sequence !== runSequence.current || version !== stateVersion.current) return;
        receivedChunk = true;
        setWaveform((previous) => mergeWaveform(previous, chunk));
        setRunInfo({
          durationMs: chunk.elapsedMs,
          rows: chunk.rows,
          traces: Math.max(0, chunk.header.length - 1),
          nodes: activeNetlist.nodes,
        });
      },
      speedMs,
    );
    incrementalRunRef.current = run.id;
    try {
      const result = await run.promise;
      if (sequence !== runSequence.current || version !== stateVersion.current) return;
      if (!receivedChunk && result.csv) {
        const wave = parseWrdata(result.csv);
        setWaveform(wave);
        setRunInfo({
          durationMs: result.durationMs,
          rows: wave.columns[0]?.length ?? 0,
          traces: Math.max(0, wave.header.length - 1),
          nodes: activeNetlist.nodes,
        });
      } else {
        setRunInfo((previous) => (previous ? { ...previous, durationMs: result.durationMs } : previous));
      }
      setLogText([result.stdout.trim(), result.stderr.trim()].filter(Boolean).join('\n') || '仿真完成，无引擎日志。');
    } catch (caught) {
      if (sequence !== runSequence.current || version !== stateVersion.current) return;
      const message = errorMessage(caught);
      if (message.includes('仿真已停止')) {
        showNotice('info', '已停止逐步仿真，当前波形保留。');
      } else {
        setSimError(message);
      }
      setLogText(message);
    } finally {
      if (incrementalRunRef.current === run.id) incrementalRunRef.current = null;
      client.clearIncrementalControl(run.id);
      if (sequence === runSequence.current) {
        setBusy(false);
        setPaused(false);
      }
    }
  }

  function handleTogglePause() {
    const id = incrementalRunRef.current;
    const client = clientRef.current;
    if (id === null || !client || !busy) return;
    const next = !paused;
    setPaused(next);
    client.setIncrementalControl(id, { paused: next, delayMs: speedMs });
  }

  function handleStopRun() {
    const id = incrementalRunRef.current;
    const client = clientRef.current;
    if (id === null || !client) return;
    client.setIncrementalControl(id, { cancelled: true });
  }

  function handleSpeedChange(value: number) {
    setSpeedMs(value);
    const id = incrementalRunRef.current;
    const client = clientRef.current;
    if (id !== null && client) client.setIncrementalControl(id, { paused, delayMs: value });
  }

  async function handleModelFile(file: File) {
    try {
      const parsed = parseModelFile(await file.text(), file.name);
      if (!parsed.models.length) {
        showNotice('error', `没有从 ${file.name} 中识别到可用的 .model / .subckt 定义。`);
        return;
      }
      const merged = mergeCustomModels(customModels, parsed.models);
      setCustomModels(merged);
      saveCustomModels(merged);
      setImportWarnings(parsed.warnings);
      showNotice(
        parsed.warnings.length ? 'info' : 'success',
        `已从 ${file.name} 导入 ${parsed.models.length} 个自定义模型${parsed.warnings.length ? `，另有 ${parsed.warnings.length} 条提示` : ''}。`,
      );
    } catch (caught) {
      showNotice('error', errorMessage(caught));
    }
  }

  async function handleOpenFile(file: File) {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.ms14') || lower.endsWith('.ms13') || lower.endsWith('.ms12')) {
      await handleMs14File(file);
      return;
    }
    if (lower.endsWith('.asc')) {
      await handleAscFile(file);
      return;
    }
    if (lower.endsWith('.cjsim') || lower.endsWith('.json')) {
      await handleProjectFile(file);
      return;
    }
    showNotice('info', '请选择 .ms14 / .ms13 / .ms12、.asc 或 .cjsim 文件。');
  }

  async function handleMs14File(file: File) {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const xml = decodeMs14(bytes);
      const document = parseMs14Xml(xml, file.name);
      addRecentFile({ name: file.name, kind: 'ms14', payload: bytesToBase64(bytes) });
      setMs14Document(document);
      setMs14Directive(document.defaultDirective);
      setMs14SourceName(file.name);
      setSourceName(file.name);
      setMode('ms14');
      setImportWarnings([]);
      setSelectedComponents([]);
      setSelectedWires([]);
      setSelectedFlags([]);
      setTool('select');
      setPlacingKind(null);
      setPlacingPreset(null);
      setFitToken((token) => token + 1);
      showNotice('success', `已打开 ${file.name}；原始原理图预览就绪。`);
    } catch (caught) {
      showNotice('error', errorMessage(caught));
    }
  }

  function handleConvertMs14() {
    if (!ms14Document) return;
    const conversion = convertMs14ToSchematic(ms14Document, ms14Directive);
    if (!conversion.schematic.components.length) {
      showNotice('error', '当前 .ms14 中没有可转换为编辑器元件的电路。');
      return;
    }
    if (conversion.incomplete) {
      const proceed = window.confirm(
        '该 .ms14 含当前编辑器未支持的元件。转换后会保留占位符或跳过仪器，电路将不完整；完整仿真请继续使用原图预览。是否仍然转换？',
      );
      if (!proceed) return;
    }
    setSchematic(conversion.schematic);
    setDirectives(conversion.directives);
    setImportWarnings(conversion.warnings);
    setMode('schematic');
    setSourceName(ms14SourceName || sourceName);
    setHistory([]);
    setFuture([]);
    setSelectedComponents([]);
    setSelectedWires([]);
    setSelectedFlags([]);
    setTool('select');
    setPlacingKind(null);
    setPlacingPreset(null);
    setFitToken((token) => token + 1);
    showNotice('info', '已从 .ms14 转换为可编辑原理图；已保留原始导线并对齐元件引脚。');
  }

  function handleShowMs14Preview() {
    if (!ms14Document) return;
    setMode('ms14');
    setSelectedComponents([]);
    setSelectedWires([]);
    setSelectedFlags([]);
    setTool('select');
    setPlacingKind(null);
    setPlacingPreset(null);
    setFitToken((token) => token + 1);
  }

  async function handleProjectFile(file: File) {
    try {
      const text = await file.text();
      const project = parseProjectFile(text);
      if (project.mode !== 'schematic') {
        showNotice('info', '这是实验台工程；请在“电路实验台”中打开。');
        return;
      }
      beginChange();
      setSchematic(project.schematic);
      setDirectives(project.directives || '.tran 1u 5m');
      setSourceName(project.sourceName || file.name);
      addRecentFile({ name: file.name, kind: 'project', payload: text });
      setMode('schematic');
      setMs14Document(null);
      setImportWarnings([]);
      setSelectedComponents([]);
      setSelectedWires([]);
      setSelectedFlags([]);
      setTool('select');
      setPlacingKind(null);
      setPlacingPreset(null);
      setFitToken((token) => token + 1);
      showNotice('success', `已打开原理图工程：${file.name}`);
    } catch (caught) {
      showNotice('error', errorMessage(caught));
    }
  }

  function handleSaveProject() {
    if (previewMode) {
      showNotice('info', '原图预览不保存为工程；请先转为可编辑。');
      return;
    }
    const project: ProjectFile = {
      format: PROJECT_FILE_FORMAT,
      version: PROJECT_FILE_VERSION,
      mode: 'schematic',
      schematic,
      directives,
      sourceName,
      savedAt: new Date().toISOString(),
    };
    const name = `${safeFilename(fileStem(sourceName || 'schematic'))}${PROJECT_FILE_EXTENSION}`;
    const text = `${JSON.stringify(project, null, 2)}\n`;
    downloadText(name, text, 'application/json');
    addRecentFile({ name, kind: 'project', payload: text });
    showNotice('success', `已保存 ${name}`);
  }

  async function handleAscFile(file: File) {
    try {
      const text = await file.text();
      const imported = parseAsc(text, file.name);
      addRecentFile({ name: file.name, kind: 'asc', payload: text });
      beginChange();
      setSchematic(imported.schematic);
      setDirectives(imported.directives.length ? imported.directives.join('\n') : '.tran 1u 5m');
      setSourceName(file.name);
      setMode('schematic');
      setMs14Document(null);
      setImportWarnings(imported.warnings);
      setSelectedComponents([]);
      setSelectedWires([]);
      setSelectedFlags([]);
      setTool('select');
      setPlacingKind(null);
      setPlacingPreset(null);
      setFitToken((token) => token + 1);
      showNotice(
        imported.warnings.length ? 'info' : 'success',
        `已导入 ${file.name}：${imported.schematic.components.length} 个元件，${imported.schematic.wires.length} 条导线。`,
      );
    } catch (caught) {
      showNotice('error', errorMessage(caught));
    }
  }

  function handleExportNetlist() {
    if (!activeNetlist) return;
    const name = `${safeFilename(fileStem(activeSourceName || 'schematic'))}.cir`;
    downloadText(name, activeNetlist.netlist, 'text/plain;charset=utf-8');
    showNotice('success', `已导出 ${name}`);
  }

  async function handleCopyNetlist() {
    if (!activeNetlist) return;
    try {
      await navigator.clipboard.writeText(activeNetlist.netlist);
      showNotice('success', 'SPICE 网表已复制。');
    } catch {
      showNotice('error', '复制失败；请手动选中网表文本。');
    }
  }

  keyHandlerRef.current = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea, select')) return;
    if (event.key === 'Escape') {
      setTool('select');
      setPlacingKind(null);
      setPlacingPreset(null);
      return;
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      handleDelete();
      return;
    }
    if (event.key.toLowerCase() === 'r') {
      event.preventDefault();
      handleRotate();
      return;
    }
    if (event.key.toLowerCase() === 'm') {
      event.preventDefault();
      handleMirror();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) handleRedo();
      else handleUndo();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      handleRedo();
    }
  };

  useEffect(() => {
    const listener = (event: KeyboardEvent) => keyHandlerRef.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const running = busy;
  const viewHint = tool === 'select'
    ? '选择/拖拽元件；点击导线可选中；空白处取消选择'
    : tool === 'wire'
      ? '从引脚或导线开始，点击目标点结束并自动生成直角连线'
      : tool === 'place' && placingKind
        ? `点击画布放置 ${symbolFor(placingKind).label}；可连续放置`
        : tool === 'ground'
          ? '点击引脚或导线端点放置地（0）'
          : tool === 'label'
            ? '点击引脚或导线端点放置网络标签'
            : '拖动平移；滚轮缩放';

  return (
    <div className="app-shell editor-shell">
      <header className="topbar">
        <div className="brand">
          <img className="brand-mark" src={appUrl('icon.svg')} alt="" />
          <div>
            <div className="brand-title">Circuit Lab</div>
            <div className="brand-subtitle">原理图编辑器</div>
          </div>
        </div>
        <div className="topbar-actions">
          <button className="btn" type="button" onClick={() => openFileInput.current?.click()}>打开</button>
          <button className="btn" type="button" onClick={handleSaveProject} disabled={previewMode}>保存工程</button>
          <button className="btn" type="button" onClick={handleExportNetlist} disabled={!activeNetlist}>导出 .cir</button>
          {previewMode ? (
            <button className="btn" type="button" onClick={handleConvertMs14}>转为可编辑</button>
          ) : ms14Document ? (
            <button className="btn" type="button" onClick={handleShowMs14Preview}>查看原图</button>
          ) : null}
          <a className="btn" href={appUrl('')}>← 首页</a>
          <div
            className="local-badge"
            title={offlineReady ? '编辑器资源已缓存，可离线使用' : '所有编辑和仿真都在浏览器本地完成'}
          >
            <span className={`status-dot ${busy ? 'busy' : ''}`} />
            {offlineReady ? '本地运行 · 离线就绪' : '本地运行'}
          </div>
        </div>
      </header>

      {simError ? (
        <div className="alert error" role="alert">
          <strong>仿真失败</strong>
          <span>{simError}</span>
        </div>
      ) : null}
      {notice ? <div className={`toast ${notice.kind}`} role="status">{notice.text}</div> : null}

      <div className="panel editor-toolbar">
        {previewMode ? (
          <span className="readonly-badge">原图预览</span>
        ) : (
          <>
            <div className="toolbar-group">
              <button className={`tool-btn ${tool === 'select' ? 'active' : ''}`} type="button" onClick={() => handleTool('select')}>选择</button>
              <button className={`tool-btn ${tool === 'wire' ? 'active' : ''}`} type="button" onClick={() => handleTool('wire')}>导线</button>
              <button className={`tool-btn ${tool === 'pan' ? 'active' : ''}`} type="button" onClick={() => handleTool('pan')}>平移</button>
            </div>
            <span className="toolbar-divider" />
            <div className="toolbar-group">
              <button className="tool-btn" type="button" onClick={handleRotate} disabled={!selectedComponents.length}>旋转</button>
              <button className="tool-btn" type="button" onClick={handleMirror} disabled={!selectedComponents.length}>镜像</button>
              <button className="tool-btn danger" type="button" onClick={handleDelete} disabled={!hasSelected}>删除</button>
              <button className="tool-btn" type="button" onClick={handleUndo} disabled={!history.length}>撤销</button>
              <button className="tool-btn" type="button" onClick={handleRedo} disabled={!future.length}>重做</button>
            </div>
          </>
        )}
        <span className="toolbar-spacer" />
        <div className="toolbar-group">
          <button className="tool-btn" type="button" onClick={() => setFitToken((token) => token + 1)}>适应</button>
          <span className={`status-pill ${running ? 'busy' : ''}`}>{statusText}</span>
          <button className="btn primary" type="button" onClick={handleRun} disabled={busy}>
            <span className="btn-icon">▶</span>
            {busy ? '仿真中…' : '运行'}
          </button>
        </div>
      </div>

      <main className={`editor-layout ${previewMode ? 'preview-layout' : ''}`}>
        <aside className="panel editor-palette">
          <div className="panel-heading">
            <div>
              <div className="eyebrow">COMPONENTS</div>
              <h2>元件</h2>
            </div>
            <span className="panel-count">{COMPONENT_PRESET_COUNT + customModels.length + 2}</span>
          </div>
          <button
            className="btn catalog-import-button"
            type="button"
            onClick={() => modelFileInput.current?.click()}
          >
            ＋ 导入 .lib / .sub
          </button>
          <input
            className="catalog-search"
            value={catalogFilter}
            onChange={(event) => setCatalogFilter(event.target.value)}
            placeholder="搜索器件：1k、1N4148、NPN…"
            aria-label="搜索器件"
            spellCheck={false}
          />
          <div className="catalog-categories">
            {catalogCategories.map((category) => (
              <section key={category.id} className="catalog-category">
                <div className="catalog-category-header">
                  <span>{category.label}</span>
                  <span>{category.presets.length}</span>
                </div>
                <div className="catalog-list">
                  {category.presets.map((preset) => {
                    const symbol = symbolFor(preset.kind);
                    const active =
                      tool === 'place' && placingKind === preset.kind && placingPreset?.id === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        title={`${preset.label} · ${preset.value}`}
                        className={`catalog-item ${active ? 'active' : ''}`}
                        onClick={() => {
                          setTool('place');
                          setPlacingKind(preset.kind);
                          setPlacingPreset(preset);
                        }}
                      >
                        <span className="catalog-kind">{symbol.shortLabel}</span>
                        <span className="catalog-name">{preset.label}</span>
                        <span className="catalog-value">{preset.value}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
            {!catalogCategories.length ? <p className="catalog-empty">没有匹配的器件。</p> : null}
          </div>
          <div className="catalog-tools">
            <button
              type="button"
              className={`palette-item ${tool === 'ground' ? 'active' : ''}`}
              onClick={() => handleTool('ground')}
            >
              <span className="palette-symbol">⏚</span>
              <span>GND</span>
            </button>
            <button
              type="button"
              className={`palette-item ${tool === 'label' ? 'active' : ''}`}
              onClick={() => handleTool('label')}
            >
              <span className="palette-symbol">tag</span>
              <span>网络标签</span>
            </button>
          </div>
          <p className="palette-hint">选中元件后可拖拽、旋转、镜像或删除。导线工具从引脚或导线点击开始。</p>
        </aside>

        <section className="editor-center">
          <section className="panel editor-canvas-panel">
            <div className="panel-heading">
              <div>
                <div className="eyebrow">{previewMode ? 'MULTISIM ORIGINAL' : 'SCHEMATIC EDITOR'}</div>
                <h2>{activeSourceName}</h2>
              </div>
              <div className="editor-canvas-meta">
                <span className="soft-badge">{previewMode ? ms14Document.components.length : schematic.components.length} 元件</span>
                <span className="soft-badge">{previewMode ? ms14Document.wires.length : schematic.wires.length} 导线</span>
              </div>
            </div>
            {previewMode && ms14Document ? (
              <Ms14Viewer document={ms14Document} fitToken={fitToken} />
            ) : (
              <SchematicCanvas
                schematic={schematic}
                selectedComponentIds={selectedComponents}
                selectedWireIds={selectedWires}
                selectedFlagIds={selectedFlags}
                tool={tool}
                placingKind={placingKind}
                view={view}
                fitToken={fitToken}
                onViewChange={setView}
                onSelect={handleSelect}
                onBeginChange={beginChange}
                onMoveComponents={handleMoveComponents}
                onPlace={handlePlace}
                onAddWires={handleAddWires}
                onAddFlag={handleAddFlag}
              />
            )}
            <div className="palette-hint editor-canvas-hint">
              {previewMode ? '原图预览 · 滚轮缩放 / 拖拽平移 · 可转为可编辑' : viewHint}
            </div>
          </section>

          <section className="panel editor-scope-panel">
            <div className="panel-heading scope-heading">
              <div>
                <div className="eyebrow">OSCILLOSCOPE</div>
                <h2>示波器 · 瞬态响应</h2>
              </div>
              <div className="scope-status">
                <span className={`status-pill ${busy ? 'busy' : ''}`}>{statusText}</span>
                <span className="scope-run-summary">{runSummary}</span>
              </div>
            </div>
            <div className="scope-controls">
              <span className="scope-mode">X-T</span>
              <button className="scope-control-button" type="button" onClick={handleTogglePause} disabled={!busy}>
                {paused ? '继续' : '暂停'}
              </button>
              <button className="scope-control-button" type="button" onClick={handleStopRun} disabled={!busy}>
                停止
              </button>
              <label className="scope-control-label">
                速度
                <select
                  value={speedMs}
                  onChange={(event) => handleSpeedChange(Number(event.target.value))}
                  aria-label="仿真速度"
                >
                  {SPEED_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="scope-control-label">
                纵轴
                <select
                  value={yScale}
                  onChange={(event) => setYScale(event.target.value)}
                  aria-label="纵坐标尺度"
                >
                  {Y_SCALE_OPTIONS.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <ScopeCanvas waveform={waveform} yRange={yRange} emptyText="点击“运行”查看瞬态波形" />
            {runInfo ? (
              <div className="editor-node-list">
                {runInfo.nodes.map((node) => (
                  <span key={node} className="node-chip">{node}</span>
                ))}
              </div>
            ) : null}
          </section>
        </section>

        <aside className="editor-side">
          <section className="panel">
            <div className="panel-heading">
              <div>
                <div className="eyebrow">INSPECTOR</div>
                <h2>{previewMode ? '原图信息' : '选中对象'}</h2>
              </div>
            </div>
            {previewMode && ms14Document ? (
              <div className="inspector">
                <div className="inspector-type">Multisim 原图</div>
                <p className="panel-note">这是 .ms14 的原始图形；可直接运行原网表，或点击顶部“转为可编辑”进入编辑器。</p>
                <p className="panel-note">
                  {ms14Document.components.length} 个元件 · {ms14Document.wires.length} 条导线 · {ms14Document.nodes.length} 个节点
                </p>
              </div>
            ) : selectedComponent ? (
              <div className="inspector">
                <div className="inspector-type">{componentTypeLabel(selectedComponent)}</div>
                <label className="inspector-field">
                  <span>位号</span>
                  <input
                    value={selectedComponent.name}
                    onChange={(event) => updateSelectedComponent('name', event.target.value)}
                    spellCheck={false}
                  />
                </label>
                <label className="inspector-field">
                  <span>数值 / 模型</span>
                  <input
                    value={selectedComponent.value}
                    onChange={(event) => updateSelectedComponent('value', event.target.value)}
                    spellCheck={false}
                  />
                </label>
                <p className="panel-note">位号和数值会直接进入 SPICE 网表。电压源可填 PULSE(...)、SIN(...) 或数值。</p>
              </div>
            ) : selectedComponents.length > 1 ? (
              <p className="empty-text">已选中 {selectedComponents.length} 个元件。可批量旋转、镜像或删除。</p>
            ) : selectedWires.length || selectedFlags.length ? (
              <p className="empty-text">
                已选中 {selectedWires.length} 条导线、{selectedFlags.length} 个网络标签。按 Delete 删除。
              </p>
            ) : (
              <p className="empty-text">点击画布中的元件、导线或网络标签查看和编辑属性。</p>
            )}
          </section>

          <section className="panel">
            <div className="panel-heading">
              <div>
                <div className="eyebrow">SPICE DIRECTIVES</div>
                <h2>{previewMode ? '原图分析指令' : '分析 / 模型指令'}</h2>
              </div>
            </div>
            <textarea
              className="directive-editor"
              value={previewMode ? ms14Directive : directives}
              onChange={(event) =>
                previewMode ? setMs14Directive(event.target.value) : setDirectives(event.target.value)
              }
              rows={6}
              spellCheck={false}
              aria-label="SPICE 分析或模型指令"
            />
            <p className="panel-note">
              {previewMode
                ? '原图预览只运行 .tran 瞬态分析；模型定义来自 .ms14 文件。'
                : '当前原理图仿真只运行 .tran 瞬态分析；.model、.param 等指令会保留。'}
            </p>
          </section>

          <section className="panel">
            <div className="panel-heading">
              <div>
                <div className="eyebrow">SPICE NETLIST</div>
                <h2>当前网表</h2>
              </div>
              <button className="btn tiny" type="button" onClick={handleCopyNetlist} disabled={!activeNetlist}>复制</button>
            </div>
            <pre className="netlist-pre">{activeNetlist?.netlist ?? '没有可用网表。'}</pre>
            <div className="netlist-foot">
              <span>{activeNetlist?.nodes.length ?? 0} 个节点</span>
              <span>{previewMode ? 'MS14' : 'Schematic'}</span>
            </div>
          </section>

          <section className="panel">
            <div className="panel-heading">
              <div>
                <div className="eyebrow">WARNINGS & LOG</div>
                <h2>提示与日志</h2>
              </div>
            </div>
            {activeWarnings.length ? (
              <div className="warning-list">
                {activeWarnings.map((warning) => <p key={warning}>{warning}</p>)}
              </div>
            ) : (
              <p className="empty-text">当前没有导入或网表警告。</p>
            )}
            <details className="editor-log">
              <summary>引擎日志 <span className="summary-hint">ngspice 输出</span></summary>
              <pre className="log-pre">{logText}</pre>
            </details>
          </section>
        </aside>
      </main>

      <footer className="footer">
        <span>Circuit Lab · 原理图编辑器</span>
        <span>ngspice WASM · React + Vite · PWA</span>
      </footer>

      <input
        ref={openFileInput}
        type="file"
        accept=".ms14,.ms13,.ms12,.asc,.cjsim,.json"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void handleOpenFile(file);
        }}
      />
      <input
        ref={projectFileInput}
        type="file"
        accept={`${PROJECT_FILE_EXTENSION},application/json`}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void handleProjectFile(file);
        }}
      />
      <input
        ref={ascFileInput}
        type="file"
        accept=".asc"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void handleAscFile(file);
        }}
      />
      <input
        ref={ms14FileInput}
        type="file"
        accept=".ms14,.ms13,.ms12"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void handleMs14File(file);
        }}
      />
      <input
        ref={modelFileInput}
        type="file"
        accept=".lib,.sub,.mod,.txt,.cir"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void handleModelFile(file);
        }}
      />
    </div>
  );
}
