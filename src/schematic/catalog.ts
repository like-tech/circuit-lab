import type { SymbolKind } from './types';

export interface ComponentPreset {
  id: string;
  label: string;
  kind: SymbolKind;
  value: string;
  definition?: string;
}

export interface ComponentCategory {
  id: string;
  label: string;
  presets: ComponentPreset[];
}

function preset(category: string, label: string, kind: SymbolKind, value: string): ComponentPreset {
  return { id: `${category}-${label}-${value}`.replace(/\s+/g, '-').toLowerCase(), label, kind, value };
}

export const COMPONENT_CATEGORIES: ComponentCategory[] = [
  {
    id: 'resistor',
    label: '电阻',
    presets: [
      preset('resistor', '1 Ω', 'res', '1'),
      preset('resistor', '10 Ω', 'res', '10'),
      preset('resistor', '100 Ω', 'res', '100'),
      preset('resistor', '1 kΩ', 'res', '1k'),
      preset('resistor', '10 kΩ', 'res', '10k'),
      preset('resistor', '100 kΩ', 'res', '100k'),
      preset('resistor', '1 MΩ', 'res', '1meg'),
    ],
  },
  {
    id: 'capacitor',
    label: '电容',
    presets: [
      preset('capacitor', '10 pF', 'cap', '10p'),
      preset('capacitor', '100 pF', 'cap', '100p'),
      preset('capacitor', '1 nF', 'cap', '1n'),
      preset('capacitor', '10 nF', 'cap', '10n'),
      preset('capacitor', '100 nF', 'cap', '100n'),
      preset('capacitor', '1 µF', 'cap', '1u'),
      preset('capacitor', '10 µF', 'cap', '10u'),
      preset('capacitor', '100 µF', 'cap', '100u'),
    ],
  },
  {
    id: 'inductor',
    label: '电感',
    presets: [
      preset('inductor', '10 µH', 'ind', '10u'),
      preset('inductor', '100 µH', 'ind', '100u'),
      preset('inductor', '1 mH', 'ind', '1m'),
      preset('inductor', '10 mH', 'ind', '10m'),
      preset('inductor', '100 mH', 'ind', '100m'),
    ],
  },
  {
    id: 'source',
    label: '电源与信号源',
    presets: [
      preset('source', '1 V 直流', 'voltage', 'DC 1'),
      preset('source', '5 V 直流', 'voltage', 'DC 5'),
      preset('source', '12 V 直流', 'voltage', 'DC 12'),
      preset('source', '1 V / 1 kHz 正弦', 'voltage', 'SIN(0 1 1k)'),
      preset('source', '0–5 V 方波', 'voltage', 'PULSE(0 5 0 1n 1n 1m 2m)'),
      preset('source', '1 mA 直流', 'current', 'DC 1m'),
      preset('source', '10 mA 直流', 'current', 'DC 10m'),
    ],
  },
  {
    id: 'diode',
    label: '二极管',
    presets: [
      preset('diode', '1N4148', 'diode', '1N4148'),
      preset('diode', '1N4001', 'diode', '1N4001'),
      preset('diode', '1N4007', 'diode', '1N4007'),
      preset('diode', '1N5819 肖特基', 'diode', '1N5819'),
      preset('diode', '1N3600', 'diode', '1N3600'),
    ],
  },
  {
    id: 'bjt',
    label: '双极型晶体管',
    presets: [
      preset('bjt', '2N2222 NPN', 'npn', '2N2222'),
      preset('bjt', '2N3904 NPN', 'npn', '2N3904'),
      preset('bjt', '2N3906 PNP', 'pnp', '2N3906'),
      preset('bjt', '2N2907 PNP', 'pnp', '2N2907'),
    ],
  },
  {
    id: 'mosfet',
    label: '场效应管',
    presets: [
      preset('mosfet', '2N7002 NMOS', 'nmos', '2N7002'),
      preset('mosfet', 'BS170 NMOS', 'nmos', 'BS170'),
      preset('mosfet', 'IRF540N NMOS', 'nmos', 'IRF540N'),
      preset('mosfet', 'AO3401 PMOS', 'pmos', 'AO3401'),
      preset('mosfet', 'IRF9540 PMOS', 'pmos', 'IRF9540'),
    ],
  },
  {
    id: 'opamp',
    label: '运算放大器',
    presets: [
      preset('opamp', '三脚通用运放', 'opamp', 'OPAMP'),
      preset('opamp', 'LM741 (三脚)', 'opamp', 'LM741'),
      preset('opamp', 'TL081 (三脚)', 'opamp', 'TL081'),
      preset('opamp', '五脚通用运放', 'opamp5', 'OPAMP5'),
      preset('opamp', 'LM741 (五脚)', 'opamp5', 'LM741_5'),
      preset('opamp', 'TL081 (五脚)', 'opamp5', 'TL081_5'),
    ],
  },
];

export const COMPONENT_PRESET_COUNT = COMPONENT_CATEGORIES.reduce((sum, category) => sum + category.presets.length, 0);
