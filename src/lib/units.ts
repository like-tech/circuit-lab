const PREFIXES = [
  { factor: 1e9, suffix: 'G' },
  { factor: 1e6, suffix: 'Meg' },
  { factor: 1e3, suffix: 'k' },
  { factor: 1, suffix: '' },
  { factor: 1e-3, suffix: 'm' },
  { factor: 1e-6, suffix: 'µ' },
  { factor: 1e-9, suffix: 'n' },
  { factor: 1e-12, suffix: 'p' },
];

function trimNumber(value: number, digits: number): string {
  const text = value.toPrecision(digits);
  if (!text.includes('.')) return text;
  return text.replace(/(\.\d*?)0+(e[+-]?\d+)?$/i, '$1$2').replace(/\.(e[+-]?\d+)$/i, '$1').replace(/\.$/, '');
}

/** Format a value in engineering notation, without a unit. */
export function formatEngineering(value: number, digits = 4): string {
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return '0';
  const absolute = Math.abs(value);
  const prefix = PREFIXES.find((item) => absolute >= item.factor) ?? PREFIXES[PREFIXES.length - 1];
  const scaled = value / prefix.factor;
  return `${trimNumber(scaled, digits)} ${prefix.suffix}`.trim();
}

export function formatEngineeringCompact(value: number, digits = 3): string {
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return '0';
  const absolute = Math.abs(value);
  const prefix = PREFIXES.find((item) => absolute >= item.factor) ?? PREFIXES[PREFIXES.length - 1];
  return `${trimNumber(value / prefix.factor, digits)}${prefix.suffix}`;
}

export function formatWithUnit(value: number, unit: string, digits = 4): string {
  return `${formatEngineering(value, digits)} ${unit}`.trim();
}

export function formatTime(seconds: number): string {
  return formatWithUnit(seconds, 's');
}

/** A SPICE-compatible value using common engineering suffixes. */
export function spiceValue(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0';
  const absolute = Math.abs(value);
  const prefix = PREFIXES.find((item) => absolute >= item.factor * 0.999999);
  if (!prefix) return value.toExponential(6);
  return `${trimNumber(value / prefix.factor, 7)}${prefix.suffix}`;
}

export function formatCount(value: number): string {
  return new Intl.NumberFormat('zh-CN').format(value);
}

export function formatDuration(milliseconds: number): string {
  if (milliseconds < 1000) return `${Math.round(milliseconds)} ms`;
  return `${(milliseconds / 1000).toFixed(2)} s`;
}
