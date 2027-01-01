import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { Ms14Document } from './types';

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Ms14ViewerProps {
  document: Ms14Document | null;
  fitToken: number;
}

function fitRect(document: Ms14Document): Rect {
  const bounds = document.bounds;
  const width = Math.max(1, bounds.x1 - bounds.x0);
  const height = Math.max(1, bounds.y1 - bounds.y0);
  const padding = Math.max(width, height) * 0.08 + 8;
  return {
    x: bounds.x0 - padding,
    y: bounds.y0 - padding,
    width: width + padding * 2,
    height: height + padding * 2,
  };
}

function pointString(points: [number, number][]): string {
  return points.map(([x, y]) => `${x},${y}`).join(' ');
}

function anchorFor(align: number): 'start' | 'middle' | 'end' {
  if (align === 1) return 'middle';
  if (align === 2) return 'end';
  return 'start';
}

export function Ms14Viewer({ document, fitToken }: Ms14ViewerProps) {
  const [view, setView] = useState<Rect | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{ x: number; y: number; view: Rect } | null>(null);

  useEffect(() => {
    if (!document) {
      setView(null);
      return;
    }
    setView(fitRect(document));
  }, [document, fitToken]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !document) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = svg.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      setView((current) => {
        if (!current) return current;
        const pointerX = current.x + ((event.clientX - rect.left) / rect.width) * current.width;
        const pointerY = current.y + ((event.clientY - rect.top) / rect.height) * current.height;
        const factor = event.deltaY > 0 ? 1.14 : 1 / 1.14;
        return {
          x: pointerX - (pointerX - current.x) * factor,
          y: pointerY - (pointerY - current.y) * factor,
          width: current.width * factor,
          height: current.height * factor,
        };
      });
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [document]);

  function onPointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    if (!view) return;
    svgRef.current?.setPointerCapture(event.pointerId);
    dragRef.current = { x: event.clientX, y: event.clientY, view };
  }

  function onPointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    const drag = dragRef.current;
    const svg = svgRef.current;
    if (!drag || !svg) return;
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const scale = drag.view.width / rect.width;
    setView({
      ...drag.view,
      x: drag.view.x - (event.clientX - drag.x) * scale,
      y: drag.view.y - (event.clientY - drag.y) * scale,
    });
  }

  function onPointerUp(event: ReactPointerEvent<SVGSVGElement>) {
    dragRef.current = null;
    svgRef.current?.releasePointerCapture(event.pointerId);
  }

  if (!document || !view) {
    return (
      <div className="ms14-viewer ms14-viewer-empty">
        <div>
          <div className="ms14-empty-title">打开一个 Multisim .ms14 文件</div>
          <div className="ms14-empty-hint">原理图会按文件里的原始图形只读显示；不会修改原文件。</div>
        </div>
      </div>
    );
  }

  return (
    <div className="ms14-viewer">
      <svg
        ref={svgRef}
        className="ms14-svg"
        viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
        role="img"
        aria-label={`${document.title} 的只读 Multisim 原理图`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <rect x={view.x} y={view.y} width={view.width} height={view.height} fill="transparent" />
        <g fill="none" stroke="var(--ms14-ink, #dbeafe)" strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
          {document.paths.map((path, index) =>
            path.closed ? (
              <polygon
                key={`p-${index}`}
                points={pointString(path.points)}
                fill={path.filled ? 'var(--ms14-fill, rgba(226, 232, 240, 0.18))' : 'none'}
                vectorEffect="non-scaling-stroke"
              />
            ) : (
              <polyline
                key={`p-${index}`}
                points={pointString(path.points)}
                vectorEffect="non-scaling-stroke"
              />
            ),
          )}
        </g>
        <g fill="none" stroke="var(--ms14-wire, #6ea8d8)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
          {document.wires.map((wire, index) => (
            <polyline key={`w-${index}`} points={pointString(wire.points)} vectorEffect="non-scaling-stroke" />
          ))}
        </g>
        <g fill="var(--ms14-pin, #22d3ee)" stroke="var(--ms14-pin-stroke, #081226)" strokeWidth="0.35">
          {document.pins.map((pin, index) => (
            <circle key={`pin-${index}`} cx={pin.x} cy={pin.y} r="1.3" />
          ))}
        </g>
        <g fontFamily="Arial, 'Microsoft YaHei', sans-serif" pointerEvents="none">
          {document.labels.map((label, index) => (
            <text
              key={`label-${index}`}
              x={label.x}
              y={label.y}
              fill={label.kind === 'value' ? 'var(--ms14-value, #cbd5e1)' : 'var(--ms14-label, #f8fafc)'}
              fontSize={label.size}
              fontWeight={label.bold ? 700 : 400}
              textAnchor={anchorFor(label.align)}
              dominantBaseline="hanging"
            >
              {label.text}
            </text>
          ))}
          {document.netLabels.map((label, index) => (
            <text
              key={`net-${index}`}
              x={label.x}
              y={label.y}
              fill="var(--ms14-net, #67e8f9)"
              fontSize="10"
              fontFamily="'Cascadia Code', Consolas, monospace"
              dominantBaseline="hanging"
            >
              {label.text}
            </text>
          ))}
        </g>
      </svg>
      <div className="ms14-viewer-hint">滚轮缩放 · 拖拽平移</div>
    </div>
  );
}
