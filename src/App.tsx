import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CIRCUITS,
  CIRCUIT_ORDER,
  buildPortableNetlist,
  buildSimulationDeck,
  circuitParams,
  defaultParams,
  readCircuitMetadata,
  type CircuitId,
  type Measurement,
} from './circuits';
import { SimulationClient } from './engine/client';
import { ScopeCanvas } from './components/ScopeCanvas';
import { CircuitSchematic } from './components/CircuitSchematic';
import { appUrl } from './lib/base';
import { takeOpenHandoff } from './lib/handoff';
import { parseSpiceNetlist, type ParsedNetlist } from './lib/spiceImport';
import { parseProjectFile, PROJECT_FILE_EXTENSION, type ProjectFile } from './lib/project';
import { downloadText, fileStem, safeFilename } from './lib/files';
import { formatCount, formatDuration } from './lib/units';
import { parseWrdata, rangeOf, type Waveform } from './lib/waveform';

type Mode = 'demo' | 'netlist';
type NoticeKind = 'info' | 'success' | 'error';

interface Notice {
  kind: NoticeKind;
  text: string;
}

interface RunTarget {
  mode: Mode;
  circuitId: CircuitId;
  params: Record<string, number>;
  netlist?: ParsedNetlist | null;
}

interface RunInfo {
  durationMs: number;
  rows: number;
  traces: number;
}

const SCOPE_COLORS = {
  'v(in)': '#60a5fa',
  'v(out)': '#fbbf24',
};

const CIR_ACCEPT = '.cir,.sp,.net,.lib,.txt,.asc,.ms14';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function genericMeasurements(waveform: Waveform): Measurement[] {
  const time = waveform.columns[0] ?? [];
  const first = waveform.columns[1];
  const traces = Math.max(0, waveform.header.length - 1);
  const range = first ? rangeOf(first) : null;
  const result: Measurement[] = [
    { label: '仿真时间点', value: formatCount(time.length) },
    { label: '输出轨迹', value: `${traces} 条` },
  ];
  if (first && range) {
    result.push({
      label: waveform.header[1] ?? '首条轨迹',
      value: `${range.min.toPrecision(4)} ~ ${range.max.toPrecision(4)} V`,
    });
  }
  return result;
}

export default function App() {
  const [mode, setMode] = useState<Mode>('demo');
  const [circuitId, setCircuitId] = useState<CircuitId>('rc');
  const [params, setParams] = useState<Record<string, number>>(() => defaultParams(CIRCUITS.rc));
  const [netlist, setNetlist] = useState<ParsedNetlist | null>(null);
  const [waveform, setWaveform] = useState<Waveform | null>(null);
  const [measurements, setMeasurements] = useState<Measurement[]>([]);
  const [runInfo, setRunInfo] = useState<RunInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [logText, setLogText] = useState('尚无运行日志。');
  const [offlineReady, setOfflineReady] = useState(false);

  const clientRef = useRef<SimulationClient | null>(null);
  const runSequence = useRef(0);
  const noticeTimer = useRef<number | null>(null);
  const projectInput = useRef<HTMLInputElement>(null);
  const spiceInput = useRef<HTMLInputElement>(null);

  const currentCircuit = CIRCUITS[circuitId];
  const isDemo = mode === 'demo';
  const currentNetlist = netlist?.portableText ?? '';
  const displayNetlist = isDemo ? buildPortableNetlist(currentCircuit, params) : currentNetlist;
  const runLabel = busy ? '仿真中…' : '运行';

  const showNotice = useCallback((kind: NoticeKind, text: string) => {
    setNotice({ kind, text });
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 5200);
  }, []);

  const beginPendingRun = useCallback(() => {
    // Invalidate any in-flight result before clearing the old waveform.
    runSequence.current += 1;
    setBusy(true);
    setError(null);
    setWaveform(null);
    setMeasurements([]);
    setRunInfo(null);
  }, []);

  const executeRun = useCallback(async (target: RunTarget) => {
    const client = clientRef.current;
    if (!client) return;
    const sequence = ++runSequence.current;
    setBusy(true);
    setError(null);
    try {
      const deck = target.mode === 'demo'
        ? buildSimulationDeck(CIRCUITS[target.circuitId], target.params)
        : target.netlist?.deck;
      if (!deck) throw new Error('没有可执行的网表。');
      const result = await client.run(deck);
      if (sequence !== runSequence.current) return;
      const wave = parseWrdata(result.csv);
      setWaveform(wave);
      setMeasurements(
        target.mode === 'demo'
          ? CIRCUITS[target.circuitId].measurements(target.params, wave)
          : genericMeasurements(wave),
      );
      setRunInfo({
        durationMs: result.durationMs,
        rows: wave.columns[0]?.length ?? 0,
        traces: Math.max(0, wave.header.length - 1),
      });
      setLogText([result.stdout.trim(), result.stderr.trim()].filter(Boolean).join('\n') || '仿真完成，无引擎日志。');
    } catch (caught) {
      if (sequence !== runSequence.current) return;
      const message = errorMessage(caught);
      setError(message);
      setWaveform(null);
      setMeasurements([]);
      setRunInfo(null);
      setLogText(message);
    } finally {
      if (sequence === runSequence.current) setBusy(false);
    }
  }, []);

  useEffect(() => {
    const client = new SimulationClient();
    clientRef.current = client;
    return () => {
      runSequence.current += 1;
      client.terminate();
      clientRef.current = null;
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (mode === 'demo') {
        void executeRun({ mode, circuitId, params });
      } else if (netlist) {
        void executeRun({ mode, circuitId, params, netlist });
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [circuitId, executeRun, mode, netlist, params]);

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
    const handoff = takeOpenHandoff();
    if (handoff?.kind === 'cir') {
      window.history.replaceState({}, '', window.location.pathname);
      void handleSpiceFile(new File([handoff.text], handoff.name));
    }
  }, []);

  function handleCircuitSelect(id: CircuitId) {
    beginPendingRun();
    setMode('demo');
    setCircuitId(id);
    setParams(defaultParams(CIRCUITS[id]));
    setNetlist(null);
  }

  function handleParamChange(key: string, rawValue: number) {
    if (!Number.isFinite(rawValue)) return;
    const spec = currentCircuit.params.find((item) => item.key === key);
    if (!spec) return;
    const value = Math.min(spec.max, Math.max(spec.min, rawValue));
    setParams((previous) => ({ ...previous, [key]: value }));
  }

  function handleRun() {
    if (mode === 'demo') {
      void executeRun({ mode, circuitId, params });
    } else if (netlist) {
      void executeRun({ mode, circuitId, params, netlist });
    }
  }

  function handleSaveProject() {
    const savedAt = new Date().toISOString();
    const project: ProjectFile = isDemo
      ? {
          format: 'circuit-lab-project',
          version: 1,
          mode: 'demo',
          circuitId,
          params,
          savedAt,
        }
      : {
          format: 'circuit-lab-project',
          version: 1,
          mode: 'netlist',
          netlist: {
            text: netlist?.originalText ?? '',
            sourceName: netlist?.sourceName ?? 'netlist.cir',
          },
          savedAt,
        };
    const stem = isDemo ? circuitId : safeFilename(fileStem(netlist?.sourceName ?? 'netlist'));
    downloadText(`${stem}${PROJECT_FILE_EXTENSION}`, `${JSON.stringify(project, null, 2)}\n`, 'application/json');
    showNotice('success', '工程已保存为 .cjsim 文件。');
  }

  async function handleProjectFile(file: File) {
    try {
      const project = parseProjectFile(await file.text());
      if (project.mode === 'demo') {
        const circuit = CIRCUITS[project.circuitId];
        beginPendingRun();
        setMode('demo');
        setCircuitId(project.circuitId);
        setParams(circuitParams(circuit, project.params));
        setNetlist(null);
      } else if (project.mode === 'netlist') {
        const imported = parseSpiceNetlist(project.netlist.text, project.netlist.sourceName);
        beginPendingRun();
        setMode('netlist');
        setNetlist(imported);
      } else {
        showNotice('info', '这是原理图编辑器工程，请在“原理图编辑器”中打开。');
        return;
      }
      showNotice('success', `已打开工程：${file.name}`);
    } catch (caught) {
      showNotice('error', errorMessage(caught));
    }
  }

  async function handleSpiceFile(file: File) {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.asc')) {
      showNotice('info', 'LTspice .asc 请在“原理图编辑器”中导入；实验台只处理 .cir / .sp 网表。');
      return;
    }
    if (lower.endsWith('.ms14')) {
      showNotice('info', 'Multisim .ms14 尚未接入；请先在 Multisim 中导出 SPICE 网表，或等待后续 .ms14 导入。');
      return;
    }
    try {
      const text = await file.text();
      const metadata = readCircuitMetadata(text);
      if (metadata) {
        const circuit = CIRCUITS[metadata.circuitId];
        beginPendingRun();
        setMode('demo');
        setCircuitId(metadata.circuitId);
        setParams(circuitParams(circuit, metadata.params));
        setNetlist(null);
        showNotice('success', `已从 Circuit Lab 元数据恢复电路：${circuit.name}`);
        return;
      }
      const imported = parseSpiceNetlist(text, file.name);
      beginPendingRun();
      setMode('netlist');
      setNetlist(imported);
      showNotice('success', `已导入 SPICE 网表：${file.name}`);
    } catch (caught) {
      showNotice('error', errorMessage(caught));
    }
  }

  function handleExportSpice() {
    const name = isDemo ? `${circuitId}.cir` : safeFilename(netlist?.sourceName || 'imported.cir');
    downloadText(name, displayNetlist, 'text/plain;charset=utf-8');
    showNotice('success', `已导出 ${name}`);
  }

  async function handleCopyNetlist() {
    try {
      await navigator.clipboard.writeText(displayNetlist);
      showNotice('success', 'SPICE 网表已复制。');
    } catch {
      showNotice('error', '复制失败；请手动选中网表文本。');
    }
  }

  function openProjectPicker() {
    projectInput.current?.click();
  }

  function openSpicePicker() {
    spiceInput.current?.click();
  }

  const statusText = busy
    ? '仿真中…'
    : error
      ? '运行错误'
      : waveform
        ? '就绪'
        : '等待运行';

  const runSummary = busy
    ? 'ngspice 正在 Worker 中计算…'
    : runInfo
      ? `最近运行 ${formatDuration(runInfo.durationMs)} · ${formatCount(runInfo.rows)} 个时间点 · ${runInfo.traces} 条轨迹`
      : '尚无运行结果';

  const modeTitle = useMemo(() => (isDemo ? currentCircuit.name : netlist?.title || '外部 SPICE 网表'), [currentCircuit.name, isDemo, netlist?.title]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <img className="brand-mark" src={appUrl('icon.svg')} alt="" />
          <div>
            <div className="brand-title">Circuit Lab</div>
            <div className="brand-subtitle">电路实验台 <span className="phase-chip">Phase 3</span></div>
          </div>
        </div>

        <div className="topbar-actions">
          <button className="btn primary" type="button" onClick={handleRun} disabled={busy}>
            <span className="btn-icon">▶</span>
            {runLabel}
          </button>
          <button className="btn" type="button" onClick={handleSaveProject}>保存工程</button>
          <button className="btn" type="button" onClick={openProjectPicker}>打开工程</button>
          <button className="btn" type="button" onClick={openSpicePicker}>导入 SPICE</button>
          <button className="btn" type="button" onClick={handleExportSpice}>导出 .cir</button>
          <a className="btn" href={appUrl('')}>← 首页</a>
          <a className="btn" href={appUrl('schematic.html')}>原理图编辑器</a>
          <div
            className="local-badge"
            title={offlineReady ? '仿真在浏览器本地 Worker 中运行；资源已缓存，可离线使用' : '仿真在浏览器本地 Worker 中运行，不上传数据'}
          >
            <span className={`status-dot ${busy ? 'busy' : ''}`} />
            {offlineReady ? '本地运行 · 离线就绪' : '本地运行'}
          </div>
        </div>
      </header>

      {error ? (
        <div className="alert error" role="alert">
          <strong>仿真失败</strong>
          <span>{error}</span>
        </div>
      ) : null}

      {notice ? (
        <div className={`toast ${notice.kind}`} role="status">
          {notice.text}
        </div>
      ) : null}

      <main className="layout">
        <aside className="left-column">
          <section className="panel">
            <div className="panel-heading">
              <div>
                <div className="eyebrow">CIRCUIT LIBRARY</div>
                <h2>电路库</h2>
              </div>
              <span className="panel-count">{CIRCUIT_ORDER.length}</span>
            </div>
            <div className="circuit-list">
              {CIRCUIT_ORDER.map((id) => {
                const circuit = CIRCUITS[id];
                const active = mode === 'demo' && circuitId === id;
                return (
                  <button
                    key={id}
                    type="button"
                    className={`circuit-card ${active ? 'active' : ''}`}
                    onClick={() => handleCircuitSelect(id)}
                  >
                    <span className="circuit-card-icon" aria-hidden="true">{id === 'rc' ? '∿' : '▷'}</span>
                    <span className="circuit-card-text">
                      <span className="circuit-card-title">{circuit.name}</span>
                      <span className="circuit-card-meta">{circuit.badge} · 瞬态</span>
                    </span>
                  </button>
                );
              })}
            </div>
            {netlist ? (
              <div className="netlist-source">
                <span className="netlist-source-dot" />
                <span>外部网表：{netlist.sourceName}</span>
              </div>
            ) : null}
          </section>

          {isDemo ? (
            <section className="panel">
              <div className="panel-heading">
                <div>
                  <div className="eyebrow">PARAMETERS</div>
                  <h2>参数</h2>
                </div>
                <span className="panel-count">{currentCircuit.params.length}</span>
              </div>
              <div className="param-list">
                {currentCircuit.params.map((spec) => (
                  <label className="param-row" key={spec.key}>
                    <span className="param-label-row">
                      <span>{spec.label}</span>
                      <span className="param-unit">{spec.unit}</span>
                    </span>
                    <span className="param-control-row">
                      <input
                        className="range"
                        type="range"
                        min={spec.min}
                        max={spec.max}
                        step={spec.step}
                        value={params[spec.key]}
                        onChange={(event) => handleParamChange(spec.key, event.target.valueAsNumber)}
                        aria-label={spec.label}
                      />
                      <input
                        className="number"
                        type="number"
                        min={spec.min}
                        max={spec.max}
                        step={spec.step}
                        value={params[spec.key]}
                        onChange={(event) => handleParamChange(spec.key, event.target.valueAsNumber)}
                        aria-label={`${spec.label} 数值`}
                      />
                    </span>
                    {spec.hint ? <span className="param-hint">{spec.hint}</span> : null}
                  </label>
                ))}
              </div>
              <div className="analysis-pill">
                <span className="pulse-dot" />
                {currentCircuit.analysisLabel}
              </div>
              <p className="panel-note">
                修改参数后会在片刻后自动重跑；也可以点击顶部“运行”。
              </p>
            </section>
          ) : (
            <section className="panel">
              <div className="panel-heading">
                <div>
                  <div className="eyebrow">IMPORTED NETLIST</div>
                  <h2>外部网表</h2>
                </div>
              </div>
              <p className="panel-note">
                当前以 SPICE 网表模式运行。当前只接受 <code>.tran</code> 瞬态网表；第一行按 SPICE 规则视为标题。
              </p>
              {netlist?.warnings.length ? (
                <div className="warning-list">
                  {netlist.warnings.map((warning) => (
                    <p key={warning}>{warning}</p>
                  ))}
                </div>
              ) : null}
              <div className="analysis-pill">
                <span className="pulse-dot" />
                外部网表 · {netlist?.nodes.length ?? 0} 个节点
              </div>
            </section>
          )}

          <section className="panel phase-note">
            <div className="eyebrow">ROADMAP</div>
            <p>
              原理图编辑器和 LTspice <code>.asc</code> 导入已在 Phase 2 接入；Multisim <code>.ms14</code> 只读查看器已在 Phase 3 接入。可编辑 <code>.ms14</code> 转换、AC/Bode 界面和 1,000–3,000 器件库仍待后续阶段。
            </p>
          </section>
        </aside>

        <section className="center-column">
          <section className="panel schematic-panel">
            <div className="panel-heading">
              <div>
                <div className="eyebrow">SCHEMATIC</div>
                <h2>{modeTitle}</h2>
              </div>
              <span className="soft-badge">{isDemo ? currentCircuit.badge : 'SPICE 网表'}</span>
            </div>
            {isDemo ? (
              <div className="schematic-wrap">
                <CircuitSchematic circuitId={circuitId} params={params} />
              </div>
            ) : (
              <div className="external-card">
                <div className="external-card-icon">SPICE</div>
                <div>
                  <strong>{netlist?.sourceName ?? '外部网表'}</strong>
                  <p>{netlist?.title ?? '等待导入'}</p>
                  <span>已选择 {netlist?.vectors.length ?? 0} 个输出变量</span>
                </div>
              </div>
            )}
          </section>

          <section className="panel scope-panel">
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
            <div className={`scope-wrap ${busy ? 'is-busy' : ''}`}>
              <ScopeCanvas waveform={waveform} colorMap={SCOPE_COLORS} />
              {busy ? (
                <div className="scope-overlay">
                  <span className="spinner" />
                  <span>ngspice 正在计算…</span>
                </div>
              ) : null}
            </div>
            <p className="scope-help">在波形区域移动鼠标可查看时间与电压读数。</p>
          </section>
        </section>

        <aside className="right-column">
          <section className="panel">
            <div className="panel-heading">
              <div>
                <div className="eyebrow">MEASUREMENTS</div>
                <h2>测量</h2>
              </div>
            </div>
            {measurements.length ? (
              <div className="measurement-list">
                {measurements.map((measurement) => (
                  <div className="measurement" key={measurement.label}>
                    <span className="measurement-label">{measurement.label}</span>
                    <strong>{measurement.value}</strong>
                    {measurement.hint ? <span className="measurement-hint">{measurement.hint}</span> : null}
                  </div>
                ))}
              </div>
            ) : (
              <p className="empty-text">{busy ? '正在等待仿真结果…' : '运行后会显示电压、时间常数、纹波等测量值。'}</p>
            )}
          </section>

          <section className="panel netlist-panel">
            <div className="panel-heading">
              <div>
                <div className="eyebrow">SPICE NETLIST</div>
                <h2>当前网表</h2>
              </div>
              <button className="btn tiny" type="button" onClick={handleCopyNetlist}>复制</button>
            </div>
            <pre className="netlist-pre">{displayNetlist}</pre>
            <div className="netlist-foot">
              <span>导出格式：SPICE / LTspice 兼容</span>
              <span>UTF-8</span>
            </div>
          </section>

          <section className="panel log-panel">
            <details>
              <summary>引擎日志 <span className="summary-hint">ngspice 输出</span></summary>
              <pre className="log-pre">{logText}</pre>
            </details>
          </section>
        </aside>
      </main>

      <footer className="footer">
        <span>Circuit Lab Phase 3 · 所有计算在浏览器本地完成</span>
        <span>ngspice WASM · React + Vite · PWA 离线</span>
      </footer>

      <input
        ref={projectInput}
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
        ref={spiceInput}
        type="file"
        accept={CIR_ACCEPT}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void handleSpiceFile(file);
        }}
      />
    </div>
  );
}
