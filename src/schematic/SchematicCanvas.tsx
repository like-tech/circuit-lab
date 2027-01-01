import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { closestPointOnSegment, distance } from '../lib/geometry';
import type { Point } from '../lib/geometry';
import { componentBounds, pinWorld, symbolFor } from './symbols';
import { SymbolShape } from './SymbolShape';
import type { EditorTool, SchComponent, Schematic, SymbolKind, ViewBox } from './types';

interface SchematicCanvasProps {
  schematic: Schematic;
  selectedComponentIds: string[];
  selectedWireIds: string[];
  selectedFlagIds: string[];
  tool: EditorTool;
  placingKind: SymbolKind | null;
  view: ViewBox;
  fitToken: number;
  onViewChange: (view: ViewBox) => void;
  onSelect: (componentIds: string[], wireIds: string[], flagIds: string[], additive: boolean) => void;
  onBeginChange: () => void;
  onMoveComponents: (updates: { id: string; x: number; y: number }[]) => void;
  onPlace: (kind: SymbolKind, x: number, y: number) => void;
  onAddWires: (segments: { x1: number; y1: number; x2: number; y2: number }[]) => void;
  onAddFlag: (name: string, x: number, y: number) => void;
}

interface DragState {
  pointerId: number;
  startWorld: Point;
  original: { id: string; x: number; y: number }[];
  moved: boolean;
}

interface PanState {
  pointerId: number;
  startX: number;
  startY: number;
  startView: ViewBox;
  unitsPerPixelX: number;
  unitsPerPixelY: number;
}

function snapToGrid(value: number, step = 10): number {
  return Math.round(value / step) * step;
}

function wireSegments(start: Point, end: Point): { x1: number; y1: number; x2: number; y2: number }[] {
  if (Math.abs(start.x - end.x) < 0.01 || Math.abs(start.y - end.y) < 0.01) {
    return [{ x1: start.x, y1: start.y, x2: end.x, y2: end.y }];
  }
  return [
    { x1: start.x, y1: start.y, x2: end.x, y2: start.y },
    { x1: end.x, y1: start.y, x2: end.x, y2: end.y },
  ];
}

function shortValue(value: string): string {
  return value.length > 28 ? `${value.slice(0, 26)}…` : value;
}

export function SchematicCanvas({
  schematic,
  selectedComponentIds,
  selectedWireIds,
  selectedFlagIds,
  tool,
  placingKind,
  view,
  fitToken,
  onViewChange,
  onSelect,
  onBeginChange,
  onMoveComponents,
  onPlace,
  onAddWires,
  onAddFlag,
}: SchematicCanvasProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [pan, setPan] = useState<PanState | null>(null);
  const [wireStart, setWireStart] = useState<Point | null>(null);
  const [hover, setHover] = useState<Point | null>(null);

  function clientToWorld(clientX: number, clientY: number): Point {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const point = svg.createSVGPoint();
    point.x = clientX;
    point.y = clientY;
    const transformed = point.matrixTransform(ctm.inverse());
    return { x: transformed.x, y: transformed.y };
  }

  function findSnap(raw: Point): Point | null {
    const width = wrapRef.current?.clientWidth || 1000;
    const radius = Math.max(0.8, (10 / width) * view.width);
    let best: Point | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;

    const consider = (candidate: Point) => {
      const current = distance(raw, candidate);
      if (current <= radius && current < bestDistance) {
        best = candidate;
        bestDistance = current;
      }
    };

    for (const component of schematic.components) {
      const symbol = symbolFor(component.kind);
      for (const pin of symbol.pins) consider(pinWorld(component, pin));
    }
    for (const wire of schematic.wires) {
      consider({ x: wire.x1, y: wire.y1 });
      consider({ x: wire.x2, y: wire.y2 });
      consider(closestPointOnSegment(raw, wire.x1, wire.y1, wire.x2, wire.y2));
    }
    for (const flag of schematic.flags) consider({ x: flag.x, y: flag.y });
    return best;
  }

  function fitView() {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    let x0 = Number.POSITIVE_INFINITY;
    let y0 = Number.POSITIVE_INFINITY;
    let x1 = Number.NEGATIVE_INFINITY;
    let y1 = Number.NEGATIVE_INFINITY;
    const expand = (x: number, y: number) => {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    };
    for (const component of schematic.components) {
      const bounds = componentBounds(component);
      expand(bounds.x0, bounds.y0);
      expand(bounds.x1, bounds.y1);
    }
    for (const wire of schematic.wires) {
      expand(wire.x1, wire.y1);
      expand(wire.x2, wire.y2);
    }
    for (const flag of schematic.flags) expand(flag.x, flag.y);
    if (!Number.isFinite(x0) || !Number.isFinite(y0)) {
      onViewChange({ x: -500, y: -300, width: 1000, height: 600 });
      return;
    }
    const padding = 90;
    const contentWidth = Math.max(200, x1 - x0 + padding * 2);
    const contentHeight = Math.max(150, y1 - y0 + padding * 2);
    const aspect = rect.width / rect.height;
    let width = contentWidth;
    let height = contentHeight;
    if (width / height < aspect) width = height * aspect;
    else height = width / aspect;
    onViewChange({
      x: (x0 + x1) / 2 - width / 2,
      y: (y0 + y1) / 2 - height / 2,
      width,
      height,
    });
  }

  useEffect(() => {
    const timer = window.requestAnimationFrame(() => fitView());
    return () => window.cancelAnimationFrame(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitToken]);

  useEffect(() => {
    setWireStart(null);
    setHover(null);
  }, [tool, placingKind]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const point = clientToWorld(event.clientX, event.clientY);
      const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
      const width = view.width / factor;
      const height = view.height / factor;
      onViewChange({
        x: point.x - ((point.x - view.x) / factor),
        y: point.y - ((point.y - view.y) / factor),
        width,
        height,
      });
    };
    svg.addEventListener('wheel', handleWheel, { passive: false });
    return () => svg.removeEventListener('wheel', handleWheel);
  }, [onViewChange, view]);

  function startPan(event: ReactPointerEvent<SVGRectElement>) {
    const svg = svgRef.current;
    if (!svg) return;
    const ctm = svg.getScreenCTM();
    if (!ctm) return;
    svg.setPointerCapture(event.pointerId);
    setPan({
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startView: view,
      unitsPerPixelX: 1 / ctm.a,
      unitsPerPixelY: 1 / ctm.d,
    });
  }

  function handleWirePoint(point: Point) {
    if (!wireStart) {
      setWireStart(point);
      return;
    }
    if (distance(wireStart, point) < 0.01) {
      setWireStart(null);
      return;
    }
    onAddWires(wireSegments(wireStart, point));
    setWireStart(null);
  }

  function handleBackgroundPointerDown(event: ReactPointerEvent<SVGRectElement>) {
    if (event.button === 1) {
      event.preventDefault();
      startPan(event);
      return;
    }
    if (event.button !== 0) return;
    const world = clientToWorld(event.clientX, event.clientY);

    if (tool === 'pan') {
      startPan(event);
      return;
    }
    if (tool === 'select') {
      onSelect([], [], [], false);
      setWireStart(null);
      return;
    }
    if (tool === 'place' && placingKind) {
      onPlace(placingKind, snapToGrid(world.x), snapToGrid(world.y));
      return;
    }
    if (tool === 'ground') {
      const point = findSnap(world) ?? { x: snapToGrid(world.x), y: snapToGrid(world.y) };
      onAddFlag('0', point.x, point.y);
      return;
    }
    if (tool === 'label') {
      const point = findSnap(world) ?? { x: snapToGrid(world.x), y: snapToGrid(world.y) };
      const name = window.prompt('网络标签名称（地请使用 GND 工具）', 'out');
      if (name && name.trim()) onAddFlag(name.trim(), point.x, point.y);
      return;
    }
    if (tool === 'wire') {
      const point = findSnap(world) ?? { x: snapToGrid(world.x), y: snapToGrid(world.y) };
      handleWirePoint(point);
    }
  }

  function handleComponentPointerDown(event: ReactPointerEvent<SVGRectElement>, component: SchComponent) {
    if (tool !== 'select' || event.button !== 0) return;
    event.stopPropagation();
    if (event.shiftKey) {
      onSelect([component.id], [], [], true);
      return;
    }
    const alreadySelected = selectedComponentIds.includes(component.id);
    const dragIds = alreadySelected ? selectedComponentIds : [component.id];
    onSelect(dragIds, [], [], false);
    const svg = svgRef.current;
    if (!svg) return;
    svg.setPointerCapture(event.pointerId);
    setDrag({
      pointerId: event.pointerId,
      startWorld: clientToWorld(event.clientX, event.clientY),
      original: dragIds
        .map((id) => schematic.components.find((candidate) => candidate.id === id))
        .filter((candidate): candidate is SchComponent => Boolean(candidate))
        .map((candidate) => ({ id: candidate.id, x: candidate.x, y: candidate.y })),
      moved: false,
    });
  }

  function handlePinPointerDown(event: ReactPointerEvent<SVGCircleElement>, point: Point) {
    if (tool !== 'wire' || event.button !== 0) return;
    event.stopPropagation();
    handleWirePoint(point);
  }

  function handleWirePointerDown(event: ReactPointerEvent<SVGLineElement>, wireId: string) {
    if (tool !== 'select' || event.button !== 0) return;
    event.stopPropagation();
    onSelect([], [wireId], [], event.shiftKey);
  }

  function handleFlagPointerDown(event: ReactPointerEvent<SVGElement>, flagId: string) {
    if (tool !== 'select' || event.button !== 0) return;
    event.stopPropagation();
    onSelect([], [], [flagId], event.shiftKey);
  }

  function handlePointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (drag && drag.pointerId === event.pointerId) {
      const world = clientToWorld(event.clientX, event.clientY);
      const dx = world.x - drag.startWorld.x;
      const dy = world.y - drag.startWorld.y;
      const moved = drag.moved || Math.hypot(dx, dy) > 1.2;
      if (!moved) return;
      if (!drag.moved) {
        onBeginChange();
        setDrag({ ...drag, moved: true });
      }
      onMoveComponents(
        drag.original.map((component) => ({
          id: component.id,
          x: snapToGrid(component.x + dx, 5),
          y: snapToGrid(component.y + dy, 5),
        })),
      );
      return;
    }
    if (pan && pan.pointerId === event.pointerId) {
      onViewChange({
        ...pan.startView,
        x: pan.startView.x - (event.clientX - pan.startX) * pan.unitsPerPixelX,
        y: pan.startView.y - (event.clientY - pan.startY) * pan.unitsPerPixelY,
      });
      return;
    }
    if (tool === 'wire') {
      setHover(clientToWorld(event.clientX, event.clientY));
    }
  }

  function handlePointerUp(event: ReactPointerEvent<SVGSVGElement>) {
    if (drag && drag.pointerId === event.pointerId) setDrag(null);
    if (pan && pan.pointerId === event.pointerId) setPan(null);
    try {
      svgRef.current?.releasePointerCapture(event.pointerId);
    } catch {
      // Pointer capture may already be released by the browser.
    }
  }

  const viewBox = `${view.x} ${view.y} ${view.width} ${view.height}`;
  const gridStep = view.width > 2500 ? 50 : 20;
  const previewSegments = wireStart && hover ? wireSegments(wireStart, hover) : [];

  return (
    <div
      ref={wrapRef}
      className={`sch-canvas-wrap ${tool === 'wire' ? 'is-wiring' : ''} ${tool === 'pan' ? 'is-panning' : ''}`}
    >
      <svg
        ref={svgRef}
        className="sch-canvas"
        viewBox={viewBox}
        preserveAspectRatio="xMidYMid meet"
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <defs>
          <pattern id="sch-grid-minor" width={gridStep} height={gridStep} patternUnits="userSpaceOnUse">
            <path d={`M ${gridStep} 0 H 0 V ${gridStep}`} className="sch-grid-line" />
          </pattern>
          <pattern id="sch-grid-major" width={gridStep * 5} height={gridStep * 5} patternUnits="userSpaceOnUse">
            <rect width={gridStep * 5} height={gridStep * 5} fill="url(#sch-grid-minor)" />
            <path d={`M ${gridStep * 5} 0 H 0 V ${gridStep * 5}`} className="sch-grid-line major" />
          </pattern>
        </defs>

        <rect
          x={view.x}
          y={view.y}
          width={view.width}
          height={view.height}
          fill="var(--canvas-bg, #071224)"
          onPointerDown={handleBackgroundPointerDown}
        />
        <rect
          x={view.x}
          y={view.y}
          width={view.width}
          height={view.height}
          fill="url(#sch-grid-major)"
          pointerEvents="none"
        />

        {schematic.wires.map((wire) => {
          const selected = selectedWireIds.includes(wire.id);
          return (
            <g key={wire.id}>
              {tool === 'select' ? (
                <line
                  x1={wire.x1}
                  y1={wire.y1}
                  x2={wire.x2}
                  y2={wire.y2}
                  className="sch-wire-hit"
                  onPointerDown={(event) => handleWirePointerDown(event, wire.id)}
                />
              ) : null}
              <line
                x1={wire.x1}
                y1={wire.y1}
                x2={wire.x2}
                y2={wire.y2}
                className={`sch-wire ${selected ? 'selected' : ''}`}
                pointerEvents="none"
              />
            </g>
          );
        })}

        {schematic.components.map((component) => {
          const selected = selectedComponentIds.includes(component.id);
          const symbol = symbolFor(component.kind);
          const bounds = componentBounds(component);
          const scale = component.scale && component.scale > 0 ? component.scale : 1;
          return (
            <g key={component.id}>
              {selected ? (
                <rect
                  x={bounds.x0 - 7}
                  y={bounds.y0 - 7}
                  width={bounds.x1 - bounds.x0 + 14}
                  height={bounds.y1 - bounds.y0 + 14}
                  rx="7"
                  className="sch-selection-box"
                  pointerEvents="none"
                />
              ) : null}
              <g
                transform={`translate(${component.x} ${component.y}) scale(${component.mirror ? -scale : scale} ${scale}) rotate(${component.rotation})`}
                pointerEvents="none"
              >
                <SymbolShape kind={component.kind} />
              </g>
              <text
                x={component.x + (component.labelOffset?.name?.[0] ?? symbol.nameOffset[0] * scale)}
                y={component.y + (component.labelOffset?.name?.[1] ?? symbol.nameOffset[1] * scale)}
                className="sch-component-name"
              >
                {component.name}
              </text>
              <text
                x={component.x + (component.labelOffset?.value?.[0] ?? symbol.valueOffset[0] * scale)}
                y={component.y + (component.labelOffset?.value?.[1] ?? symbol.valueOffset[1] * scale)}
                className="sch-component-value"
              >
                {shortValue(component.displayValue ?? component.value)}
              </text>
              {component.kind === 'unknown' ? (
                <text x={component.x} y={component.y + 38} textAnchor="middle" className="sch-unknown-label">
                  {component.unknownName ?? 'unknown'}
                </text>
              ) : null}
              {tool === 'select' ? (
                <rect
                  x={bounds.x0 - 2}
                  y={bounds.y0 - 2}
                  width={bounds.x1 - bounds.x0 + 4}
                  height={bounds.y1 - bounds.y0 + 4}
                  fill="transparent"
                  pointerEvents="all"
                  onPointerDown={(event) => handleComponentPointerDown(event, component)}
                />
              ) : null}
            </g>
          );
        })}

        {schematic.components.flatMap((component) => {
          const symbol = symbolFor(component.kind);
          if (!symbol.pins.length) return [];
          return symbol.pins.map((pin) => {
            const world = pinWorld(component, pin);
            return (
              <circle
                key={`${component.id}:${pin.id}`}
                cx={world.x}
                cy={world.y}
                r={tool === 'wire' ? 4 : 2.4}
                className={`sch-pin ${tool === 'wire' ? 'active' : ''}`}
                pointerEvents={tool === 'wire' ? 'all' : 'none'}
                onPointerDown={(event) => handlePinPointerDown(event, world)}
              >
                <title>{`${component.name} · ${pin.name}`}</title>
              </circle>
            );
          });
        })}

        {schematic.flags.map((flag) => {
          const isGround = flag.name.trim().toLowerCase() === '0';
          const selected = selectedFlagIds.includes(flag.id);
          return isGround ? (
            <g
              key={flag.id}
              transform={`translate(${flag.x} ${flag.y})`}
              className={`sch-flag-ground ${selected ? 'selected' : ''}`}
            >
              <path d="M 0 0 V 10 M -11 10 H 11 M -7 15 H 7 M -3 20 H 3" pointerEvents="none" />
              {tool === 'select' ? (
                <rect
                  x="-14"
                  y="4"
                  width="28"
                  height="22"
                  fill="transparent"
                  onPointerDown={(event) => handleFlagPointerDown(event, flag.id)}
                  style={{ cursor: 'pointer' }}
                />
              ) : null}
            </g>
          ) : (
            <g key={flag.id} className={`sch-flag-label-group ${selected ? 'selected' : ''}`}>
              <circle cx={flag.x} cy={flag.y} r="3" className="sch-flag-node" pointerEvents="none" />
              <text
                x={flag.x + 8}
                y={flag.y - 7}
                className="sch-flag-label"
                pointerEvents={tool === 'select' ? 'all' : 'none'}
                onPointerDown={(event) => handleFlagPointerDown(event, flag.id)}
                style={{ cursor: tool === 'select' ? 'pointer' : 'default' }}
              >
                {flag.name}
              </text>
            </g>
          );
        })}

        {previewSegments.map((segment, index) => (
          <line
            key={`wire-preview-${index}`}
            x1={segment.x1}
            y1={segment.y1}
            x2={segment.x2}
            y2={segment.y2}
            className="sch-wire-preview"
            pointerEvents="none"
          />
        ))}
        {wireStart ? <circle cx={wireStart.x} cy={wireStart.y} r="5" className="sch-wire-start" pointerEvents="none" /> : null}
      </svg>
    </div>
  );
}
