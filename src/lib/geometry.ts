export interface Point {
  x: number;
  y: number;
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function pointsClose(a: Point, b: Point, tolerance = 0.75): boolean {
  return distance(a, b) <= tolerance;
}

export function closestPointOnSegment(
  point: Point,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): Point {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return { x: x1, y: y1 };
  const t = Math.max(0, Math.min(1, ((point.x - x1) * dx + (point.y - y1) * dy) / lengthSquared));
  return { x: x1 + t * dx, y: y1 + t * dy };
}

export function pointOnSegment(point: Point, x1: number, y1: number, x2: number, y2: number, tolerance = 0.75): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return distance(point, { x: x1, y: y1 }) <= tolerance;
  let t = ((point.x - x1) * dx + (point.y - y1) * dy) / lengthSquared;
  t = Math.max(0, Math.min(1, t));
  const closest = { x: x1 + t * dx, y: y1 + t * dy };
  return distance(point, closest) <= tolerance;
}

export function segmentIntersection(
  a: Point,
  b: Point,
  c: Point,
  d: Point,
): Point | null {
  const denominator = (a.x - b.x) * (c.y - d.y) - (a.y - b.y) * (c.x - d.x);
  if (Math.abs(denominator) < 1e-9) return null;
  const t = ((a.x - c.x) * (c.y - d.y) - (a.y - c.y) * (c.x - d.x)) / denominator;
  const u = -((a.x - b.x) * (a.y - c.y) - (a.y - b.y) * (a.x - c.x)) / denominator;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
}
