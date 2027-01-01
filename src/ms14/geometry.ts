import { attribute, childElements, decodeText, firstChild, numericAttribute } from './dom';
import type { Ms14Bounds, Ms14Path, Ms14Text } from './types';

type Matrix = [number, number, number, number, number, number];

interface Geometry {
  paths: Ms14Path[];
  wires: Ms14Path[];
  pins: { x: number; y: number }[];
  labels: Ms14Text[];
  netLabels: { text: string; x: number; y: number }[];
  bounds: Ms14Bounds;
  boxes: Record<string, Ms14Bounds>;
  componentPins: Record<string, { name: string; x: number; y: number }[]>;
  componentLabels: Record<
    string,
    { name: string; value: string; nameX?: number; nameY?: number; valueX?: number; valueY?: number }
  >;
}

function xform(element: Element): Matrix {
  const get = (name: string, fallback: number) => {
    const raw = element.getAttribute(`Transformer-${name}`);
    if (raw === null || raw.trim() === '') return fallback;
    const value = Number(raw);
    return Number.isFinite(value) ? value : fallback;
  };
  return [get('M00', 1), get('M01', 0), get('M10', 0), get('M11', 1), get('M20', 0), get('M21', 0)];
}

function apply(matrix: Matrix, x: number, y: number): [number, number] {
  return [x * matrix[0] + y * matrix[2] + matrix[4], x * matrix[1] + y * matrix[3] + matrix[5]];
}

function compose(outer: Matrix, inner: Matrix): Matrix {
  return [
    inner[0] * outer[0] + inner[1] * outer[2],
    inner[0] * outer[1] + inner[1] * outer[3],
    inner[2] * outer[0] + inner[3] * outer[2],
    inner[2] * outer[1] + inner[3] * outer[3],
    inner[4] * outer[0] + inner[5] * outer[2] + outer[4],
    inner[4] * outer[1] + inner[5] * outer[3] + outer[5],
  ];
}

function roundPoint(point: [number, number]): [number, number] {
  return [Math.round(point[0] * 100) / 100, Math.round(point[1] * 100) / 100];
}

function ellipsePoints(cx: number, cy: number, rx: number, ry: number, matrix: Matrix, from: number, to: number): [number, number][] {
  const points: [number, number][] = [];
  const count = 28;
  for (let index = 0; index <= count; index += 1) {
    const angle = from + ((to - from) * index) / count;
    points.push(roundPoint(apply(matrix, cx + rx * Math.cos(angle), cy + ry * Math.sin(angle))));
  }
  return points;
}

function pointAttributes(element: Element, xName: string, yName: string, matrix: Matrix): [number, number] {
  return roundPoint(apply(matrix, numericAttribute(element, xName), numericAttribute(element, yName)));
}

function pointsFromHolder(holder: Element | null, matrix: Matrix): [number, number][] {
  if (!holder) return [];
  return childElements(holder)
    .filter((item) => item.getAttribute('X') !== null)
    .map((item) => roundPoint(apply(matrix, numericAttribute(item, 'X'), numericAttribute(item, 'Y'))));
}

function fontOf(element: Element): Pick<Ms14Text, 'size' | 'bold' | 'align'> {
  const size = Math.abs(numericAttribute(element, 'Font-Height', -13)) || 13;
  const weight = numericAttribute(element, 'Font-Weight', 400);
  return {
    size,
    bold: weight >= 600,
    align: numericAttribute(element, 'HorizontalAlign', 0),
  };
}

function addPrimitive(
  element: Element,
  className: string,
  matrix: Matrix,
  paths: Ms14Path[],
  labels: Ms14Text[],
): void {
  if (className === 'CODLineComp') {
    paths.push({
      points: [pointAttributes(element, 'pt0X', 'pt0Y', matrix), pointAttributes(element, 'pt1X', 'pt1Y', matrix)],
      closed: false,
      filled: false,
    });
    return;
  }
  if (className === 'CODMultiLineComp') {
    const points = pointsFromHolder(firstChild(element, 'Points'), matrix);
    if (points.length > 1) paths.push({ points, closed: false, filled: false });
    return;
  }
  if (className === 'CODPolygonComp') {
    const points = pointsFromHolder(firstChild(element, 'Points'), matrix);
    if (points.length > 2) {
      paths.push({ points, closed: true, filled: element.getAttribute('Brush-Style') === '0' });
    }
    return;
  }
  if (className === 'CODRectComp') {
    const x0 = numericAttribute(element, 'pt0X');
    const y0 = numericAttribute(element, 'pt0Y');
    const x1 = numericAttribute(element, 'pt1X');
    const y1 = numericAttribute(element, 'pt1Y');
    const corners = [
      roundPoint(apply(matrix, x0, y0)),
      roundPoint(apply(matrix, x1, y0)),
      roundPoint(apply(matrix, x1, y1)),
      roundPoint(apply(matrix, x0, y1)),
    ];
    paths.push({
      points: corners,
      closed: true,
      filled: element.getAttribute('Brush-Style') === '0',
    });
    return;
  }
  if (className === 'CODEllipseComp') {
    const points = ellipsePoints(
      numericAttribute(element, 'CenterX'),
      numericAttribute(element, 'CenterY'),
      numericAttribute(element, 'Radius1', 1),
      numericAttribute(element, 'Radius2', 1),
      matrix,
      0,
      Math.PI * 2,
    );
    paths.push({
      points,
      closed: true,
      filled: element.getAttribute('Brush-Style') === '0',
    });
    return;
  }
  if (className === 'CIITArcComp') {
    const cx = numericAttribute(element, 'CenterX');
    const cy = numericAttribute(element, 'CenterY');
    const rx = numericAttribute(element, 'Radius1', 1) || 1;
    const ry = numericAttribute(element, 'Radius2', 1) || 1;
    const angle = (x: number, y: number) => Math.atan2((y - cy) / ry, (x - cx) / rx);
    const start = angle(numericAttribute(element, 'StartX'), numericAttribute(element, 'StartY'));
    const end = angle(numericAttribute(element, 'EndX'), numericAttribute(element, 'EndY'));
    const middle = angle(numericAttribute(element, 'MiddleX'), numericAttribute(element, 'MiddleY'));
    const normalize = (value: number) => ((value % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const counterClockwise = normalize(middle - start) <= normalize(end - start);
    const target = counterClockwise ? start + normalize(end - start) : start - normalize(start - end);
    paths.push({
      points: ellipsePoints(cx, cy, rx, ry, matrix, start, target),
      closed: false,
      filled: false,
    });
    return;
  }
  if (className === 'CODTextComp' || className === 'CIITVariableSymText') {
    const text = decodeText(attribute(element, 'Output')).replace(/\s+/g, ' ').trim();
    if (!text) return;
    const [x, y] = apply(matrix, 0, 0);
    labels.push({
      text,
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
      kind: 'text',
      ...fontOf(element),
    });
  }
}

function walkObjects(
  container: Element,
  matrix: Matrix,
  paths: Ms14Path[],
  labels: Ms14Text[],
): void {
  for (const item of childElements(container)) {
    for (const element of childElements(item)) {
      const className = element.getAttribute('Class') || element.nodeName;
      const hidden = element.getAttribute('Hidden') === '1';
      const local = xform(element);
      const combined = compose(matrix, local);

      if (!hidden) {
        if (className === 'CIITSymTextCompName' || className === 'CIITSymTextCompValue') {
          const text = decodeText(attribute(element, 'Output')).replace(/\s+/g, ' ').trim();
          if (text) {
            const [x, y] = apply(combined, 0, 0);
            labels.push({
              text,
              x: Math.round(x * 100) / 100,
              y: Math.round(y * 100) / 100,
              kind: className.endsWith('Name') ? 'name' : 'value',
              ...fontOf(element),
            });
          }
        } else if (className !== 'CIITPinConnectorComp' && className !== 'CIITSymbolBorderRect' && className !== 'CIITPinSymTextCompNumber') {
          addPrimitive(element, className, combined, paths, labels);
        }
      }

      const objects = firstChild(element, 'Objects');
      if (objects && !hidden) walkObjects(objects, combined, paths, labels);
    }
  }
}

function symbolElements(document: Document): Element[] {
  return Array.from(document.getElementsByTagName('*')).filter(
    (element) => /^CIIT\w*SymbolComp$/.test(element.nodeName) && Boolean(element.getAttribute('CiComponent')),
  );
}

export function extractGeometry(xmlText: string, document: Document): Geometry {
  const paths: Ms14Path[] = [];
  const labels: Ms14Text[] = [];
  const wires: Ms14Path[] = [];
  const pins: { x: number; y: number }[] = [];
  const netLabels: { text: string; x: number; y: number }[] = [];

  const nodeNames = new Map<string, string>();
  for (const item of Array.from(document.getElementsByTagName('Item'))) {
    const content = childElements(item)[0];
    if (!content || content.nodeName !== 'CiNode') continue;
    nodeNames.set(item.getAttribute('CiID') || '', decodeText(attribute(content, 'LocalName')));
  }

  const wireById = new Map<string, { points: [number, number][]; net: string | null }>();
  for (const element of Array.from(document.getElementsByTagName('CIITLinkComp'))) {
    const points = pointsFromHolder(firstChild(element, 'Points'), [1, 0, 0, 1, 0, 0]);
    if (points.length < 2) continue;
    const wire = {
      points,
      net: nodeNames.get(attribute(element, 'Node')) ?? null,
    };
    wires.push({ points, closed: false, filled: false });
    const parentId = element.parentNode && (element.parentNode as Element).getAttribute?.('ID');
    if (parentId) wireById.set(parentId, wire);
  }

  const seenPins = new Set<string>();
  for (const element of Array.from(document.getElementsByTagName('CODPinComp'))) {
    if (element.getAttribute('CenterX') === null) continue;
    const x = numericAttribute(element, 'CenterX');
    const y = numericAttribute(element, 'CenterY');
    const key = `${x},${y}`;
    if (!seenPins.has(key)) {
      seenPins.add(key);
      pins.push({ x, y });
    }
  }

  const boxes: Record<string, Ms14Bounds> = {};
  const componentPins: Record<string, { name: string; x: number; y: number }[]> = {};
  const componentLabels: Record<
    string,
    { name: string; value: string; nameX?: number; nameY?: number; valueX?: number; valueY?: number }
  > = {};
  for (const symbol of symbolElements(document)) {
    const matrix = xform(symbol);
    const localPaths: Ms14Path[] = [];
    const localLabels: Ms14Text[] = [];
    const objects = firstChild(symbol, 'Objects');
    if (objects) walkObjects(objects, matrix, localPaths, localLabels);
    const layers = Array.from(symbol.getElementsByTagName('CIITAnimationLayerComp'));
    if (layers.length) {
      const current = Math.max(0, Math.min(layers.length - 1, Number(symbol.getAttribute('CurIndex')) || 0));
      const layer = layers[current];
      const layerObjects = firstChild(layer, 'Objects');
      if (layerObjects) walkObjects(layerObjects, compose(matrix, xform(layer)), localPaths, localLabels);
    }
    paths.push(...localPaths);
    labels.push(...localLabels);

    let bx0 = Number.POSITIVE_INFINITY;
    let by0 = Number.POSITIVE_INFINITY;
    let bx1 = Number.NEGATIVE_INFINITY;
    let by1 = Number.NEGATIVE_INFINITY;
    for (const path of localPaths) {
      for (const [x, y] of path.points) {
        bx0 = Math.min(bx0, x);
        by0 = Math.min(by0, y);
        bx1 = Math.max(bx1, x);
        by1 = Math.max(by1, y);
      }
    }
    for (const label of localLabels) {
      bx0 = Math.min(bx0, label.x);
      by0 = Math.min(by0, label.y);
      bx1 = Math.max(bx1, label.x);
      by1 = Math.max(by1, label.y);
    }
    const componentId = symbol.getAttribute('CiComponent');
    if (componentId && Number.isFinite(bx0)) boxes[componentId] = { x0: bx0, y0: by0, x1: bx1, y1: by1 };
    if (componentId) {
      const nameLabel = localLabels.find((label) => label.kind === 'name');
      const valueLabel = localLabels.find((label) => label.kind === 'value');
      componentLabels[componentId] = {
        name: nameLabel?.text ?? '',
        value: valueLabel?.text ?? '',
        ...(nameLabel ? { nameX: nameLabel.x, nameY: nameLabel.y } : {}),
        ...(valueLabel ? { valueX: valueLabel.x, valueY: valueLabel.y } : {}),
      };
      const pins: { name: string; x: number; y: number }[] = [];
      for (const pinSymbol of Array.from(symbol.getElementsByTagName('CIITPinSymbolComp'))) {
        const connector = pinSymbol.getElementsByTagName('CIITPinConnectorComp')[0];
        if (!connector) continue;
        const pinMatrix = compose(matrix, xform(pinSymbol));
        const world = apply(compose(pinMatrix, xform(connector)), numericAttribute(connector, 'ptCenterX'), numericAttribute(connector, 'ptCenterY'));
        const name = decodeText(pinSymbol.getAttribute('PinName')) || decodeText(pinSymbol.getAttribute('PinNumber'));
        pins.push({ name, x: Math.round(world[0] * 100) / 100, y: Math.round(world[1] * 100) / 100 });
      }
      componentPins[componentId] = pins;
    }
  }

  for (const element of Array.from(document.getElementsByTagName('CODNodeTextComp'))) {
    if (element.getAttribute('Hidden') === '1') continue;
    const links = firstChild(element, 'Links');
    if (!links) continue;
    let wire: { points: [number, number][]; net: string | null } | undefined;
    for (const item of childElements(links)) {
      wire = wireById.get(item.getAttribute('ID') || '');
      if (wire) break;
    }
    if (!wire?.net) continue;
    const [x, y] = apply(xform(element), 0, 0);
    netLabels.push({ text: wire.net, x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 });
  }

  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  const grow = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  for (const path of [...paths, ...wires]) for (const [x, y] of path.points) grow(x, y);
  for (const pin of pins) grow(pin.x, pin.y);
  for (const label of labels) grow(label.x, label.y);
  for (const label of netLabels) grow(label.x, label.y);

  return {
    paths,
    wires,
    pins,
    labels,
    netLabels,
    bounds: Number.isFinite(x0)
      ? { x0, y0, x1, y1 }
      : { x0: 0, y0: 0, x1: 100, y1: 100 },
    boxes,
    componentPins,
    componentLabels,
  };
}
