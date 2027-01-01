import { parseAsc } from './asc';
import type { Schematic } from './types';

const DEFAULT_ASC = `Version 4
SHEET 1 880 680
WIRE -1000 16 -896 16
WIRE -816 16 -784 16
WIRE -784 16 -784 80
FLAG -1000 16 in
FLAG -784 80 out
FLAG -1000 96 0
FLAG -784 144 0
SYMBOL voltage -1000 0 R0
SYMATTR InstName V1
SYMATTR Value PULSE(0 5 0 1n 1n 5m 10m)
SYMBOL res -800 0 R90
SYMATTR InstName R1
SYMATTR Value 1k
SYMBOL cap -800 80 R0
SYMATTR InstName C1
SYMATTR Value 1u
TEXT -1000 200 Left 2 !.tran 1u 5m
`;

export function defaultSchematicDocument(): { schematic: Schematic; directives: string } {
  const imported = parseAsc(DEFAULT_ASC, 'rc-example.asc');
  return {
    schematic: imported.schematic,
    directives: imported.directives.join('\n'),
  };
}

export function blankSchematicDocument(): { schematic: Schematic; directives: string } {
  return {
    schematic: { components: [], wires: [], flags: [] },
    directives: '.tran 1u 5m',
  };
}
