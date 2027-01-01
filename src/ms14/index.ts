import { extractCircuit } from './circuit';
import { parseDocument, type ParserConstructor } from './dom';
import { extractGeometry } from './geometry';
import type { Ms14Document } from './types';

export function parseMs14Xml(
  xmlText: string,
  sourceName: string,
  Parser?: ParserConstructor,
): Ms14Document {
  const document = parseDocument(xmlText, Parser);
  const circuit = extractCircuit(xmlText, document);
  const geometry = extractGeometry(xmlText, document);
  return {
    title: sourceName.replace(/\.[^.]+$/, '') || 'Multisim 电路',
    sourceName,
    components: circuit.components,
    nets: circuit.nets,
    bodyLines: circuit.bodyLines,
    nodes: circuit.nodes,
    warnings: circuit.warnings,
    defaultDirective: circuit.defaultDirective,
    savedTransient: circuit.savedTransient,
    savedAc: circuit.savedAc,
    paths: geometry.paths,
    wires: geometry.wires,
    pins: geometry.pins,
    labels: geometry.labels,
    netLabels: geometry.netLabels,
    bounds: geometry.bounds,
    boxes: geometry.boxes,
    componentPins: geometry.componentPins,
    componentLabels: geometry.componentLabels,
  };
}
