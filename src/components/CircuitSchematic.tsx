import type { CircuitId } from '../circuits';
import { formatEngineeringCompact } from '../lib/units';

interface CircuitSchematicProps {
  circuitId: CircuitId;
  params: Record<string, number>;
}

function Ground({ x, y }: { x: number; y: number }) {
  return (
    <g className="schematic-ground">
      <path d={`M ${x - 16} ${y} H ${x + 16}`} />
      <path d={`M ${x - 10} ${y + 6} H ${x + 10}`} />
      <path d={`M ${x - 5} ${y + 12} H ${x + 5}`} />
    </g>
  );
}

function Source({ mode, value }: { mode: 'pulse' | 'sine'; value: string }) {
  return (
    <g>
      <circle cx="70" cy="120" r="22" className="schematic-source-circle" />
      {mode === 'pulse' ? (
        <path d="M 56 122 h 6 v -10 h 8 v 20 h 8 v -10 h 6" className="schematic-source-icon" />
      ) : (
        <path d="M 56 120 q 7 -12 14 0 t 14 0" className="schematic-source-icon" />
      )}
      <text x="34" y="108" className="schematic-value">{value}</text>
      <text x="34" y="146" className="schematic-ref">V1</text>
    </g>
  );
}

function RCResistor({ value }: { value: string }) {
  return (
    <g>
      <path d="M 160 80 l 10 -11 l 10 22 l 10 -22 l 10 22 l 10 -22 l 10 22 l 10 -22 l 10 11" className="schematic-part" />
      <text x="195" y="54" textAnchor="middle" className="schematic-ref">R1</text>
      <text x="195" y="114" textAnchor="middle" className="schematic-value">{value}</text>
    </g>
  );
}

function VerticalResistor({ x, y1, y2, value }: { x: number; y1: number; y2: number; value: string }) {
  const middle = (y1 + y2) / 2;
  const lead = Math.max(5, (y2 - y1 - 70) / 2);
  const start = y1 + lead;
  const end = y2 - lead;
  const segment = (end - start) / 7;
  let path = `M ${x} ${y1} V ${start}`;
  for (let index = 0; index < 7; index += 1) {
    const dx = index % 2 === 0 ? -11 : 11;
    path += ` l ${dx} ${segment}`;
  }
  path += ` V ${y2}`;
  return (
    <g>
      <path d={path} className="schematic-part" />
      <text x={x + 32} y={middle - 2} className="schematic-ref">R1</text>
      <text x={x + 32} y={middle + 18} className="schematic-value">{value}</text>
    </g>
  );
}

function VerticalCapacitor({ x, y1, y2, value }: { x: number; y1: number; y2: number; value: string }) {
  const middle = (y1 + y2) / 2;
  return (
    <g>
      <path d={`M ${x} ${y1} V ${middle - 8}`} className="schematic-wire" />
      <path d={`M ${x - 22} ${middle - 8} H ${x + 22}`} className="schematic-part thick" />
      <path d={`M ${x - 22} ${middle + 8} H ${x + 22}`} className="schematic-part thick" />
      <path d={`M ${x} ${middle + 8} V ${y2}`} className="schematic-wire" />
      <text x={x + 32} y={middle - 2} className="schematic-ref">C1</text>
      <text x={x + 32} y={middle + 18} className="schematic-value">{value}</text>
    </g>
  );
}

function RCSchematic({ params }: { params: Record<string, number> }) {
  return (
    <svg viewBox="0 0 620 240" className="schematic" role="img" aria-label="RC 低通滤波器原理图">
      <path d="M 70 98 V 80 H 160" className="schematic-wire" />
      <path d="M 240 80 H 400" className="schematic-wire" />
      <path d="M 70 142 V 160 H 400" className="schematic-wire" />
      <Source mode="pulse" value={`${formatEngineeringCompact(params.amplitude, 3)}V`} />
      <RCResistor value={`${formatEngineeringCompact(params.resistance, 3)}Ω`} />
      <VerticalCapacitor
        x={400}
        y1={80}
        y2={160}
        value={`${formatEngineeringCompact(params.capacitance * 1e-6, 3)}F`}
      />
      <Ground x={70} y={166} />
      <Ground x={400} y={166} />
      <text x="130" y="70" className="schematic-node">in</text>
      <text x="332" y="70" className="schematic-node">out</text>
      <circle cx="70" cy="80" r="4" className="schematic-junction" />
      <circle cx="400" cy="80" r="4" className="schematic-junction" />
    </svg>
  );
}

function DiodeSchematic({ params }: { params: Record<string, number> }) {
  return (
    <svg viewBox="0 0 620 240" className="schematic" role="img" aria-label="二极管半波整流原理图">
      <path d="M 70 98 V 80 H 160" className="schematic-wire" />
      <path d="M 160 80 H 176" className="schematic-wire" />
      <path d="M 220 80 H 360" className="schematic-wire" />
      <path d="M 360 80 H 460" className="schematic-wire" />
      <path d="M 70 142 V 170 H 460" className="schematic-wire" />
      <Source mode="sine" value={`${formatEngineeringCompact(params.amplitude, 3)}V`} />
      <path d="M 176 64 L 220 80 L 176 96 Z" className="schematic-part diode-fill" />
      <path d="M 220 62 V 98" className="schematic-part thick" />
      <VerticalResistor x={360} y1={80} y2={170} value={`${formatEngineeringCompact(params.resistance, 3)}Ω`} />
      <VerticalCapacitor
        x={460}
        y1={80}
        y2={170}
        value={`${formatEngineeringCompact(params.capacitance * 1e-9, 3)}F`}
      />
      <Ground x={70} y={176} />
      <Ground x={460} y={176} />
      <text x="238" y="54" className="schematic-ref">D1</text>
      <text x="238" y="108" className="schematic-node">out</text>
      <text x="130" y="70" className="schematic-node">in</text>
      <circle cx="360" cy="80" r="4" className="schematic-junction" />
      <circle cx="460" cy="80" r="4" className="schematic-junction" />
      <text x="376" y="208" className="schematic-value">
        f = {formatEngineeringCompact(params.frequency, 3)}Hz
      </text>
    </svg>
  );
}

export function CircuitSchematic({ circuitId, params }: CircuitSchematicProps) {
  return circuitId === 'rc' ? <RCSchematic params={params} /> : <DiodeSchematic params={params} />;
}
