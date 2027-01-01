import type { SymbolKind } from './types';

export function SymbolShape({ kind }: { kind: SymbolKind }) {
  switch (kind) {
    case 'res':
      return (
        <g>
          <path
            d="M 16 16 V 24 l -9 7 l 18 7 l -18 7 l 18 7 l -18 7 l 18 7 l -18 7 l 9 7 V 96"
            className="sch-symbol-part"
          />
        </g>
      );
    case 'cap':
      return (
        <g>
          <path d="M 16 0 V 28 M 16 36 V 64" className="sch-symbol-part" />
          <path d="M 0 28 H 32 M 0 36 H 32" className="sch-symbol-part thick" />
        </g>
      );
    case 'ind':
      return (
        <g>
          <path d="M 16 16 V 24" className="sch-symbol-part" />
          <path
            d="M 16 24 A 8 8 0 0 0 16 40 A 8 8 0 0 0 16 56 A 8 8 0 0 0 16 72 A 8 8 0 0 0 16 88"
            className="sch-symbol-part"
          />
          <path d="M 16 88 V 96" className="sch-symbol-part" />
        </g>
      );
    case 'voltage':
      return (
        <g>
          <path d="M 0 16 V 40 M 0 72 V 96" className="sch-symbol-part" />
          <circle cx="0" cy="56" r="16" className="sch-symbol-source" />
          <path d="M -6 44 H 6 M 0 38 V 50" className="sch-symbol-icon" />
          <path d="M -6 68 H 6" className="sch-symbol-icon" />
        </g>
      );
    case 'current':
      return (
        <g>
          <path d="M 0 0 V 24 M 0 56 V 80" className="sch-symbol-part" />
          <circle cx="0" cy="40" r="16" className="sch-symbol-source" />
          <path d="M 0 48 V 32 M -6 38 L 0 32 L 6 38" className="sch-symbol-icon" />
        </g>
      );
    case 'diode':
      return (
        <g>
          <path d="M 16 0 V 18 M 16 46 V 64" className="sch-symbol-part" />
          <path d="M 16 18 L 4 46 L 28 46 Z" className="sch-symbol-part sch-symbol-fill" />
          <path d="M 4 46 H 28" className="sch-symbol-part thick" />
        </g>
      );
    case 'npn':
      return (
        <g>
          <path d="M 24 28 V 68" className="sch-symbol-part thick" />
          <path d="M 0 48 H 24" className="sch-symbol-part" />
          <path d="M 64 0 V 24 L 24 40" className="sch-symbol-part" />
          <path d="M 24 56 L 64 72 V 96" className="sch-symbol-part" />
          <path d="M 38 55 L 50 60 L 39 66 Z" className="sch-symbol-fill" />
        </g>
      );
    case 'pnp':
      return (
        <g>
          <path d="M 24 28 V 68" className="sch-symbol-part thick" />
          <path d="M 0 48 H 24" className="sch-symbol-part" />
          <path d="M 64 0 V 24 L 24 40" className="sch-symbol-part" />
          <path d="M 24 56 L 64 72 V 96" className="sch-symbol-part" />
          <path d="M 50 58 L 38 63 L 50 68 Z" className="sch-symbol-fill" />
        </g>
      );
    case 'nmos':
    case 'pmos':
      return (
        <g>
          <path d="M 0 80 H 24" className="sch-symbol-part" />
          <path d="M 24 38 V 80" className="sch-symbol-part thick" />
          <path d="M 40 32 V 64" className="sch-symbol-part thick" />
          <path d="M 40 32 H 48 M 40 64 H 48" className="sch-symbol-part" />
          <path d="M 48 0 V 32 M 48 64 V 96" className="sch-symbol-part" />
          {kind === 'nmos' ? (
            <path d="M 34 52 L 46 57 L 34 62 Z" className="sch-symbol-fill" />
          ) : (
            <path d="M 46 52 L 34 57 L 46 62 Z" className="sch-symbol-fill" />
          )}
        </g>
      );
    case 'opamp':
      return (
        <g>
          <path d="M -8 40 L -8 88 L 28 64 Z" className="sch-symbol-part" />
          <path d="M -32 48 H -8 M -32 80 H -8 M 28 64 H 32" className="sch-symbol-part" />
          <path d="M -3 44 H 5 M 1 40 V 48" className="sch-symbol-icon" />
          <path d="M -3 76 H 5" className="sch-symbol-icon" />
        </g>
      );
    case 'opamp5':
      return (
        <g>
          <path d="M -8 40 L -8 88 L 28 64 Z" className="sch-symbol-part" />
          <path d="M -32 48 H -8 M -32 80 H -8 M 28 64 H 32" className="sch-symbol-part" />
          <path d="M 0 16 V 46.5 M 0 81.5 V 112" className="sch-symbol-part" />
          <path d="M -3 44 H 5 M 1 40 V 48" className="sch-symbol-icon" />
          <path d="M -3 76 H 5" className="sch-symbol-icon" />
          <path d="M -3 23 H 3 M 0 20 V 26" className="sch-symbol-icon" />
          <path d="M -3 102 H 3" className="sch-symbol-icon" />
        </g>
      );
    default:
      return (
        <g>
          <rect x="-22" y="-22" width="44" height="44" rx="5" className="sch-symbol-unknown" />
          <text x="0" y="4" textAnchor="middle" className="sch-symbol-question">?</text>
        </g>
      );
  }
}
