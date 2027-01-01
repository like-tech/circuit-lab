export interface Waveform {
  header: string[];
  columns: number[][];
}

export function parseWrdata(csv: string): Waveform {
  const lines = csv
    .trim()
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
  if (lines.length < 2) throw new Error('仿真结果为空');

  const header = lines[0].trim().split(/\s+/);
  const columns: number[][] = Array.from({ length: header.length }, () => []);

  for (const line of lines.slice(1)) {
    const values = line.trim().split(/\s+/).map(Number);
    if (values.length !== header.length || values.some((value) => !Number.isFinite(value))) continue;
    values.forEach((value, index) => columns[index].push(value));
  }

  if (!columns[0]?.length) throw new Error('无法解析仿真波形');
  return { header, columns };
}

export function findColumn(waveform: Waveform, label: string): number {
  const wanted = label.trim().toLowerCase();
  return waveform.header.findIndex((header) => header.trim().toLowerCase() === wanted);
}

export function column(waveform: Waveform, label: string): number[] | null {
  const index = findColumn(waveform, label);
  return index >= 0 ? waveform.columns[index] : null;
}

export function isTimeWaveform(waveform: Waveform): boolean {
  const first = waveform.header[0]?.trim().toLowerCase();
  return first === 'time' || first === 't';
}

export function lastValue(values: number[]): number | null {
  return values.length ? values[values.length - 1] : null;
}

export interface WindowStats {
  average: number;
  min: number;
  max: number;
  ripple: number;
  from: number;
  to: number;
}

/** Trapezoidal average/min/max/ripple over the final part of a time waveform. */
export function windowStats(waveform: Waveform, values: number[], windowSeconds: number): WindowStats | null {
  const time = waveform.columns[0];
  if (!time?.length || time.length !== values.length) return null;
  const to = time[time.length - 1];
  const from = to - windowSeconds;
  let area = 0;
  let count = 0;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;

  for (let index = 1; index < time.length; index += 1) {
    if (time[index] < from) continue;
    const width = time[index] - time[index - 1];
    area += width * (values[index] + values[index - 1]) * 0.5;
    count += 1;
    min = Math.min(min, values[index]);
    max = Math.max(max, values[index]);
  }

  const covered = to - from;
  if (!count || covered <= 0) return null;
  const average = area / covered;
  return { average, min, max, ripple: max - min, from, to };
}

export function rangeOf(values: number[]): { min: number; max: number } {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    if (!Number.isFinite(value)) continue;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 1 };
  if (min === max) return { min: min - 1, max: max + 1 };
  return { min, max };
}

export function indexAtTime(time: number[], target: number): number {
  if (!time.length) return -1;
  let low = 0;
  let high = time.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (time[middle] <= target) low = middle;
    else high = middle;
  }
  return Math.abs(time[low] - target) <= Math.abs(time[high] - target) ? low : high;
}
