const DIODES: Record<string, string> = {
  '1n4148': 'D(Is=2.52n Rs=0.568 N=1.752 Cjo=4p M=0.4 Bv=100 Ibv=100u Tt=20n)',
  '1n4001': 'D(Is=14.1n Rs=0.033 N=1.7 Cjo=25p M=0.3 Vj=0.7 Bv=50 Ibv=10u Tt=4u)',
  '1n4007': 'D(Is=14.1n Rs=0.033 N=1.7 Cjo=25p M=0.3 Vj=0.7 Bv=1000 Ibv=10u Tt=4u)',
  '1n5819': 'D(Is=1n Rs=0.05 N=1.2 Cjo=40p M=0.4 Bv=30 Ibv=1m Tt=10n)',
  '1n3600': 'D(Is=5.27832e-10 Rs=0.636442 N=1.57194 Eg=1.13045 Xti=4 Bv=100 Ibv=5e-6 Cjo=1.96635e-12 Vj=1.4 M=0.6 Fc=0.5 Tt=2.59685e-9 Kf=0 Af=1)',
  d: 'D(Is=2.52n Rs=0.568 N=1.752 Cjo=0 Tt=0)',
};

const BJTS: Record<string, { polarity: 'NPN' | 'PNP'; model: string }> = {
  '2n2222': {
    polarity: 'NPN',
    model: 'NPN(Is=14.34f Xti=3 Eg=1.11 Vaf=74.03 Bf=255.9 Ne=1.307 Ise=14.34f Ikf=.2847 Xtb=1.5 Br=6.092 Nc=2 Isc=0 Ikr=0 Rc=1 Cjc=7.306p Mjc=.3416 Vjc=.75 Fc=.5 Cje=22.01p Mje=.377 Vje=.75 Tr=46.91n Tf=411.1p Itf=.6 Vtf=1.7 Xtf=3 Rb=10)',
  },
  '2n3904': {
    polarity: 'NPN',
    model: 'NPN(Is=6.734f Xti=3 Eg=1.11 Vaf=74.03 Bf=416.4 Ne=1.259 Ise=6.734f Ikf=.06678 Xtb=1.5 Br=.7371 Nc=2 Isc=0 Ikr=0 Rc=1 Cjc=3.638p Mjc=.3085 Vjc=.75 Fc=.5 Cje=4.493p Mje=.2593 Vje=.75 Tr=239.5n Tf=301.2p Itf=.4 Vtf=4 Xtf=2 Rb=10)',
  },
  '2n3906': {
    polarity: 'PNP',
    model: 'PNP(Is=1.41f Xti=3 Eg=1.11 Vaf=18.7 Bf=180.7 Ne=1.5 Ise=0 Ikf=80m Xtb=1.5 Br=4.977 Nc=2 Isc=0 Ikr=0 Rc=2.5 Cjc=9.728p Mjc=.5776 Vjc=.75 Fc=.5 Cje=8.063p Mje=.3677 Vje=.75 Tr=33.42n Tf=179.3p Itf=.4 Vtf=4 Xtf=6 Rb=10)',
  },
  '2n2907': {
    polarity: 'PNP',
    model: 'PNP(Is=1.41f Xti=3 Eg=1.11 Vaf=18.7 Bf=180.7 Ne=1.5 Ise=0 Ikf=80m Xtb=1.5 Br=4.977 Nc=2 Isc=0 Ikr=0 Rc=2.5 Cjc=9.728p Mjc=.5776 Vjc=.75 Fc=.5 Cje=8.063p Mje=.3677 Vje=.75 Tr=33.42n Tf=179.3p Itf=.4 Vtf=4 Xtf=6 Rb=10)',
  },
};

const NMOS_GENERIC = 'NMOS(Level=1 Vto=2 Kp=2m Lambda=0.01 Cgs=5p Cgd=5p)';
const PMOS_GENERIC = 'PMOS(Level=1 Vto=-2 Kp=1m Lambda=0.01 Cgs=5p Cgd=5p)';
const MOSFETS: Record<string, string> = {
  '2n7002': 'NMOS(Level=1 Vto=2.1 Kp=0.2 Lambda=0.01 Cgs=50p Cgd=5p)',
  bs170: 'NMOS(Level=1 Vto=2 Kp=0.1 Lambda=0.01 Cgs=25p Cgd=5p)',
  'irf540n': 'NMOS(Level=1 Vto=4 Kp=20 Lambda=0.005 Cgs=1n Cgd=50p)',
  'ao3401': 'PMOS(Level=1 Vto=-0.7 Kp=0.3 Lambda=0.01 Cgs=500p Cgd=50p)',
  'irf9540': 'PMOS(Level=1 Vto=-4 Kp=10 Lambda=0.005 Cgs=1n Cgd=50p)',
};

export interface ModelChoice {
  definition: string;
  warning?: string;
}

export function diodeModel(name: string): ModelChoice {
  const key = name.trim().toLowerCase();
  if (DIODES[key]) return { definition: `.model ${name} ${DIODES[key]}` };
  return {
    definition: `.model ${name} D(Is=2.52n Rs=0.568 N=1.752 Cjo=0 Tt=0)`,
    warning: `二极管模型 "${name}" 未找到，使用通用二极管模型。`,
  };
}

export function bjtModel(name: string, polarity: 'NPN' | 'PNP'): ModelChoice {
  const key = name.trim().toLowerCase();
  if (BJTS[key]) return { definition: `.model ${name} ${BJTS[key].model}` };
  if (key === polarity.toLowerCase()) {
    return {
      definition: `.model ${name} ${polarity}(Is=14.34f Bf=200 Vaf=75 Rb=10 Rc=1 Cje=22p Cjc=7p Tf=400p)`,
    };
  }
  if (key === 'npn' && polarity === 'PNP') {
    return {
      definition: `.model ${name} PNP(Is=1.41f Bf=180 Vaf=18.7 Rb=10 Rc=2.5 Cje=8p Cjc=9p Tf=180p)`,
      warning: `模型 "${name}" 的极性为 NPN，但元件是 PNP。`,
    };
  }
  if (key === 'pnp' && polarity === 'NPN') {
    return {
      definition: `.model ${name} NPN(Is=14.34f Bf=256 Vaf=74.03 Rb=10 Rc=1 Cje=22p Cjc=7p Tf=411p)`,
      warning: `模型 "${name}" 的极性为 PNP，但元件是 NPN。`,
    };
  }
  return {
    definition: polarity === 'NPN'
      ? `.model ${name} NPN(Is=14.34f Bf=256 Vaf=74.03 Rb=10 Rc=1 Cje=22p Cjc=7p Tf=411p)`
      : `.model ${name} PNP(Is=1.41f Bf=180 Vaf=18.7 Rb=10 Rc=2.5 Cje=8p Cjc=9p Tf=180p)`,
    warning: `三极管模型 "${name}" 未找到，使用通用 ${polarity} 模型。`,
  };
}

export function mosModel(name: string, polarity: 'NMOS' | 'PMOS'): ModelChoice {
  const key = name.trim().toLowerCase();
  if (MOSFETS[key]) return { definition: `.model ${name} ${MOSFETS[key]}` };
  if (key === polarity.toLowerCase()) {
    return { definition: `.model ${name} ${polarity === 'NMOS' ? NMOS_GENERIC : PMOS_GENERIC}` };
  }
  return {
    definition: `.model ${name} ${polarity === 'NMOS' ? NMOS_GENERIC : PMOS_GENERIC}`,
    warning: `MOSFET 模型 "${name}" 未找到，按 ${polarity} 通用模型处理。`,
  };
}

export function opampSubcircuit(name = 'OPAMP'): string {
  return `.subckt ${name} invin noninvin out
Rin noninvin invin 1Meg
E1 n1 0 noninvin invin 100k
R1 n1 n2 1k
C1 n2 0 15.9n
E2 out 0 n2 0 1
.ends`;
}

export function opamp5Subcircuit(name = 'OPAMP5'): string {
  return `.subckt ${name} noninvin invin vpos vneg out
Rin noninvin invin 1Meg
E1 n1 0 noninvin invin 100k
R1 n1 n2 1k
C1 n2 0 15.9n
E2 out 0 n2 0 1
.ends`;
}
