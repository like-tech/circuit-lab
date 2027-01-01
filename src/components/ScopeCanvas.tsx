import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { formatEngineeringCompact } from '../lib/units';
import {
  findColumn,
  indexAtTime,
  rangeOf,
  type Waveform,
} from '../lib/waveform';

const WIDTH = 1000;
const HEIGHT = 420;
const PLOT = { left: 66, right: 24, top: 78, bottom: 44 };

const PALETTE = ['#22d3ee', '#f59e0b', '#a78bfa', '#34d399', '#fb7185', '#60a5fa', '#facc15', '#f472b6'];

interface ScopeCanvasProps {
  waveform: Waveform | null;
  colorMap?: Record<string, string>;
  emptyText?: string;
  yRange?: { min: number; max: number } | null;
}

interface Trace {
  label: string;
  values: number[];
  color: string;
}

function niceTicks(min: number, max: number, count: number): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) return [min];
  const raw = (max - min) / Math.max(1, count);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  const step = (normalized >= 5 ? 10 : normalized >= 2 ? 5 : normalized >= 1 ? 2 : 1) * magnitude;
  const ticks: number[] = [];
  const start = Math.ceil(min / step) * step;
  for (let value = start; value <= max + step * 0.0001; value += step) ticks.push(value);
  return ticks;
}

function drawMessage(ctx: CanvasRenderingContext2D, text: string): void {
  ctx.fillStyle = '#0b1730';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = '#64748b';
  ctx.font = '16px "Segoe UI", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, WIDTH / 2, HEIGHT / 2);
}

function drawScope(
  ctx: CanvasRenderingContext2D,
  traces: Trace[],
  time: number[],
  hoverTime: number | null,
  yRange: { min: number; max: number } | null,
): void {
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = '#081226';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const plotLeft = PLOT.left;
  const plotRight = WIDTH - PLOT.right;
  const plotTop = PLOT.top;
  const plotBottom = HEIGHT - PLOT.bottom;
  const plotWidth = plotRight - plotLeft;
  const plotHeight = plotBottom - plotTop;

  if (!traces.length || time.length < 2) {
    drawMessage(ctx, '没有可显示的波形');
    return;
  }

  const xMin = time[0];
  const xMax = time[time.length - 1];
  const autoRange = rangeOf(traces.flatMap((trace) => trace.values));
  const ySpanValue = autoRange.max - autoRange.min;
  const yMin = yRange ? yRange.min : autoRange.min - ySpanValue * 0.06;
  const yMax = yRange ? yRange.max : autoRange.max + ySpanValue * 0.18;
  const xSpan = Math.max(xMax - xMin, Number.EPSILON);
  const ySpan = Math.max(yMax - yMin, Number.EPSILON);
  const xScale = (value: number) => plotLeft + ((value - xMin) / xSpan) * plotWidth;
  const yScale = (value: number) => plotBottom - ((value - yMin) / ySpan) * plotHeight;

  // Plot background and grid.
  ctx.fillStyle = '#060f20';
  ctx.fillRect(plotLeft, plotTop, plotWidth, plotHeight);

  ctx.save();
  ctx.font = '12px "Segoe UI", "Microsoft YaHei", sans-serif';
  ctx.textBaseline = 'middle';
  const xTicks = niceTicks(xMin, xMax, 6);
  const yTicks = niceTicks(yMin, yMax, 5);

  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 5]);
  for (const tick of xTicks) {
    const x = xScale(tick);
    ctx.beginPath();
    ctx.moveTo(x, plotTop);
    ctx.lineTo(x, plotBottom);
    ctx.stroke();
  }
  for (const tick of yTicks) {
    const y = yScale(tick);
    ctx.beginPath();
    ctx.moveTo(plotLeft, y);
    ctx.lineTo(plotRight, y);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Axes.
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(plotLeft, plotTop);
  ctx.lineTo(plotLeft, plotBottom);
  ctx.lineTo(plotRight, plotBottom);
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'center';
  for (const tick of xTicks) {
    ctx.fillText(`${formatEngineeringCompact(tick, 3)}s`, xScale(tick), plotBottom + 20);
  }
  ctx.textAlign = 'right';
  for (const tick of yTicks) {
    ctx.fillText(`${formatEngineeringCompact(tick, 3)}V`, plotLeft - 10, yScale(tick));
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748b';
  ctx.font = '12px "Segoe UI", "Microsoft YaHei", sans-serif';
  ctx.fillText('时间', plotLeft + plotWidth / 2, HEIGHT - 10);

  // Traces, clipped to the plot rectangle.
  ctx.save();
  ctx.beginPath();
  ctx.rect(plotLeft, plotTop, plotWidth, plotHeight);
  ctx.clip();
  for (const trace of traces) {
    ctx.beginPath();
    ctx.strokeStyle = trace.color;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const step = Math.max(1, Math.ceil(time.length / 18000));
    for (let index = 0; index < time.length; index += step) {
      const value = trace.values[index];
      if (!Number.isFinite(value)) continue;
      const x = xScale(time[index]);
      const y = yScale(value);
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();

  // Legend in two columns, above the plot.
  ctx.font = '12px "Segoe UI", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const legendRows = Math.ceil(traces.length / 2);
  traces.forEach((trace, index) => {
    const columnIndex = Math.floor(index / legendRows);
    const rowIndex = index % legendRows;
    const x = plotLeft + columnIndex * (plotWidth / 2);
    const y = 14 + rowIndex * 16;
    ctx.strokeStyle = trace.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 22, y);
    ctx.stroke();
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(trace.label, x + 30, y);
  });

  if (hoverTime === null) return;
  const hoverIndex = indexAtTime(time, hoverTime);
  if (hoverIndex < 0) return;
  const cursorX = xScale(time[hoverIndex]);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(cursorX, plotTop);
  ctx.lineTo(cursorX, plotBottom);
  ctx.stroke();
  ctx.setLineDash([]);

  for (const trace of traces) {
    const value = trace.values[hoverIndex];
    if (!Number.isFinite(value)) continue;
    ctx.beginPath();
    ctx.arc(cursorX, yScale(value), 4, 0, Math.PI * 2);
    ctx.fillStyle = trace.color;
    ctx.fill();
    ctx.strokeStyle = '#081226';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  const boxWidth = 184;
  const boxHeight = 30 + traces.length * 17;
  const onLeft = cursorX > plotLeft + plotWidth * 0.62;
  const boxX = onLeft ? cursorX - boxWidth - 12 : cursorX + 12;
  const boxY = plotTop + 10;
  ctx.fillStyle = 'rgba(8, 18, 38, 0.96)';
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxWidth, boxHeight, 8);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '12px "Segoe UI", "Microsoft YaHei", sans-serif';
  ctx.fillText(`t = ${formatEngineeringCompact(time[hoverIndex], 4)}s`, boxX + 12, boxY + 16);
  ctx.fillStyle = '#94a3b8';
  traces.forEach((trace, index) => {
    const y = boxY + 36 + index * 17;
    ctx.fillStyle = trace.color;
    ctx.fillText('●', boxX + 12, y);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(`${trace.label}  ${formatEngineeringCompact(trace.values[hoverIndex], 4)}V`, boxX + 27, y);
  });
}

export function ScopeCanvas({ waveform, colorMap, emptyText = '点击“运行”开始仿真', yRange = null }: ScopeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hoverTime, setHoverTime] = useState<number | null>(null);

  const time = useMemo(() => (waveform ? findColumn(waveform, 'time') >= 0 ? waveform.columns[findColumn(waveform, 'time')] : null : null), [waveform]);
  const traces = useMemo<Trace[]>(() => {
    if (!waveform) return [];
    return waveform.header
      .map((header, index) => ({ header, index }))
      .filter(({ index }) => index > 0)
      .map(({ header, index }, traceIndex) => ({
        label: header,
        values: waveform.columns[index],
        color: colorMap?.[header.toLowerCase()] ?? PALETTE[traceIndex % PALETTE.length],
      }));
  }, [waveform, colorMap]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = WIDTH * dpr;
    canvas.height = HEIGHT * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!waveform || !time) {
      drawMessage(ctx, emptyText);
      return;
    }
    drawScope(ctx, traces, time, hoverTime, yRange);
  }, [emptyText, hoverTime, time, traces, waveform, yRange]);

  function handleMouseMove(event: MouseEvent<HTMLCanvasElement>) {
    const canvas = event.currentTarget;
    if (!time) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * WIDTH;
    const y = ((event.clientY - rect.top) / rect.height) * HEIGHT;
    const plotWidth = WIDTH - PLOT.right - PLOT.left;
    const plotHeight = HEIGHT - PLOT.bottom - PLOT.top;
    if (x < PLOT.left || x > WIDTH - PLOT.right || y < PLOT.top || y > HEIGHT - PLOT.bottom) {
      setHoverTime(null);
      return;
    }
    const ratio = (x - PLOT.left) / plotWidth;
    setHoverTime(time[0] + ratio * (time[time.length - 1] - time[0]));
  }

  return (
    <canvas
      ref={canvasRef}
      className="scope-canvas"
      role="img"
      aria-label="仿真波形示波器"
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setHoverTime(null)}
    />
  );
}
