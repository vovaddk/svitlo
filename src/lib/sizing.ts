import { APPLIANCE_BY_ID, type ApplianceId, type Quantities } from './appliances';

/** Engineering constants. Kept in one place so the README can quote them. */
export const SPEC = {
  /** Usable share of a LiFePO4 battery's nameplate capacity. */
  depthOfDischarge: 0.9,
  /** Inverter DC→AC efficiency at typical household loads. */
  inverterEfficiency: 0.92,
  /** Extra capacity for cell ageing and cold-weather losses. */
  reserveFactor: 1.1,
  /** Run the inverter at no more than 80% of its continuous rating. */
  continuousHeadroom: 1.25,
  /** Hybrid inverters tolerate ~2× their rating for a few seconds. */
  inverterSurgeRatio: 2,
  /** One 51.2 V 100 Ah LiFePO4 module. */
  moduleKWh: 5.12,
  /** Recommended continuous discharge per module (0.5C). */
  moduleMaxKW: 2.56,
  /** Grid charging power as a share of the inverter rating. */
  chargeRatio: 0.6,
  chargeEfficiency: 0.95,
  panelKWp: 0.45,
  /** Average daily yield per installed kWp in central Ukraine. */
  solarYield: { winter: 1.1, year: 3.2 },
  /** Petrol use of a small portable generator at partial load. */
  generatorLitresPerKWh: 0.6,
  fuelPriceUah: 62,
  inverterSizesKW: [3, 5, 6, 8, 10, 12, 15] as const,
  maxModules: 16,
} as const;

/** Illustrative installer price list, UAH. Not a quote. */
export const PRICES = {
  inverter: { 3: 21_000, 5: 32_000, 6: 38_000, 8: 52_000, 10: 64_000, 12: 79_000, 15: 98_000 },
  module: 42_000,
  panel: 5_600,
  solarMountPerPanel: 1_400,
  installBase: 9_000,
  installPerModule: 1_200,
} as const satisfies { inverter: Record<(typeof SPEC.inverterSizesKW)[number], number> } & Record<
  string,
  unknown
>;

export type Season = keyof typeof SPEC.solarYield;

export interface SizingInput {
  quantities: Quantities;
  /** Length of one outage, hours. */
  outageHours: number;
  /** How many outages a day the schedule has. */
  outagesPerDay: number;
  solar: boolean;
  season: Season;
}

export interface LoadLine {
  id: ApplianceId;
  qty: number;
  runningW: number;
  energyWh: number;
}

export type Warning = 'empty' | 'tooBig' | 'noRecharge' | 'powerLimited' | 'heavyLoads';

export type Tier = 'start' | 'home' | 'pro' | 'custom';

export interface SizingResult {
  lines: LoadLine[];
  /** Everything switched on at once, W. */
  runningW: number;
  /** Running load plus the largest single start-up spike, W. */
  peakW: number;
  /** Energy drawn during one outage, Wh (AC side). */
  outageWh: number;
  /** Nameplate battery capacity required, kWh. */
  requiredKWh: number;
  inverterKW: InverterKW | 0;
  modules: number;
  batteryKWh: number;
  /** Hours the installed battery lasts at the average outage load. */
  autonomyHours: number;
  /** Hours of grid time needed to refill the battery after one outage. */
  rechargeHours: number;
  /** Grid time between two outages, hours. */
  gridWindowHours: number;
  panels: number;
  solarKWp: number;
  price: { equipment: number; install: number; total: number; low: number; high: number };
  generator: { litresPerMonth: number; uahPerMonth: number };
  tier: Tier;
  warnings: Warning[];
}

const round = (value: number, digits = 1): number => {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
};

export function clampHours(hours: number): number {
  if (!Number.isFinite(hours)) return 4;
  return Math.min(24, Math.max(1, Math.round(hours)));
}

export function clampOutages(count: number, hours: number): number {
  if (!Number.isFinite(count)) return 1;
  const maxByDay = Math.max(1, Math.floor(24 / clampHours(hours)));
  return Math.min(maxByDay, 4, Math.max(1, Math.round(count)));
}

export function size(input: SizingInput): SizingResult {
  const hours = clampHours(input.outageHours);
  const perDay = clampOutages(input.outagesPerDay, hours);

  const lines: LoadLine[] = [];
  let runningW = 0;
  let maxSurgeExtraW = 0;
  let outageWh = 0;
  let heavy = 0;

  for (const [id, rawQty] of Object.entries(input.quantities)) {
    const appliance = APPLIANCE_BY_ID.get(id);
    const qty = Math.max(0, Math.min(20, Math.floor(rawQty ?? 0)));
    if (!appliance || qty === 0) continue;

    const lineRunning = appliance.watts * qty;
    const lineEnergy = lineRunning * appliance.duty * hours;
    runningW += lineRunning;
    outageWh += lineEnergy;
    // Motors rarely start in the same second, so only the biggest spike counts.
    maxSurgeExtraW = Math.max(maxSurgeExtraW, appliance.watts * (appliance.surge - 1));
    if (appliance.watts >= 1000) heavy += qty;
    lines.push({
      id: appliance.id as ApplianceId,
      qty,
      runningW: lineRunning,
      energyWh: lineEnergy,
    });
  }

  lines.sort((a, b) => b.energyWh - a.energyWh);
  const peakW = runningW + maxSurgeExtraW;
  const warnings: Warning[] = [];

  if (lines.length === 0) {
    return emptyResult(hours, perDay);
  }

  // Inverter: continuous rating with headroom, and its surge rating must absorb the spike.
  const neededKW = Math.max(
    (runningW * SPEC.continuousHeadroom) / 1000,
    peakW / 1000 / SPEC.inverterSurgeRatio,
  );
  const fitting = SPEC.inverterSizesKW.find((kw) => kw >= neededKW);
  const inverterKW: InverterKW = fitting ?? 15;
  if (fitting === undefined) warnings.push('tooBig');
  if (heavy >= 2) warnings.push('heavyLoads');

  // Battery: energy for one outage, converted to nameplate capacity.
  const requiredKWh =
    (outageWh / 1000 / SPEC.inverterEfficiency / SPEC.depthOfDischarge) * SPEC.reserveFactor;
  let modules = Math.max(1, Math.ceil(requiredKWh / SPEC.moduleKWh - 1e-9));

  // A small bank can't deliver a big continuous load even if it stores enough energy.
  const byPower = Math.ceil(runningW / 1000 / SPEC.moduleMaxKW - 1e-9);
  if (byPower > modules) {
    modules = byPower;
    warnings.push('powerLimited');
  }
  if (modules > SPEC.maxModules) {
    modules = SPEC.maxModules;
    if (!warnings.includes('tooBig')) warnings.push('tooBig');
  }

  const batteryKWh = round(modules * SPEC.moduleKWh, 2);
  const usableKWh = batteryKWh * SPEC.depthOfDischarge;
  const avgLoadKW = outageWh / 1000 / hours;
  const autonomyHours = round((usableKWh * SPEC.inverterEfficiency) / avgLoadKW, 1);

  const chargeKW = Math.min(inverterKW * SPEC.chargeRatio, modules * SPEC.moduleMaxKW);
  const refillKWh = outageWh / 1000 / SPEC.inverterEfficiency;
  const rechargeHours = round(refillKWh / (chargeKW * SPEC.chargeEfficiency), 1);
  const gridWindowHours = round((24 - hours * perDay) / perDay, 1);
  if (rechargeHours > gridWindowHours) warnings.push('noRecharge');

  // Solar: cover the energy of all outages in a day for the chosen season.
  const dailyKWh = (outageWh / 1000) * perDay;
  const panels = input.solar
    ? Math.max(2, Math.ceil(dailyKWh / SPEC.solarYield[input.season] / SPEC.panelKWp - 1e-9))
    : 0;
  const solarKWp = round(panels * SPEC.panelKWp, 2);

  const price = priceOf(inverterKW, modules, panels);

  const litresPerMonth = Math.round(dailyKWh * 30 * SPEC.generatorLitresPerKWh);

  return {
    lines,
    runningW,
    peakW,
    outageWh: Math.round(outageWh),
    requiredKWh: round(requiredKWh, 2),
    inverterKW,
    modules,
    batteryKWh,
    autonomyHours,
    rechargeHours,
    gridWindowHours,
    panels,
    solarKWp,
    price,
    generator: { litresPerMonth, uahPerMonth: litresPerMonth * SPEC.fuelPriceUah },
    tier: pickTier(inverterKW, modules, warnings),
    warnings,
  };
}

export type InverterKW = (typeof SPEC.inverterSizesKW)[number];

/** Turnkey price of a kit, with a ±10% range rounded to 500 UAH. */
export function priceOf(
  inverterKW: InverterKW,
  modules: number,
  panels: number,
): SizingResult['price'] {
  const equipment = PRICES.inverter[inverterKW] + modules * PRICES.module + panels * PRICES.panel;
  const install =
    PRICES.installBase + modules * PRICES.installPerModule + panels * PRICES.solarMountPerPanel;
  const total = equipment + install;
  return {
    equipment,
    install,
    total,
    low: roundTo(total * 0.9, 500),
    high: roundTo(total * 1.1, 500),
  };
}

function roundTo(value: number, step: number): number {
  return Math.round(value / step) * step;
}

export function pickTier(inverterKW: number, modules: number, warnings: readonly Warning[]): Tier {
  if (warnings.includes('tooBig')) return 'custom';
  if (inverterKW <= 3 && modules <= 1) return 'start';
  if (inverterKW <= 6 && modules <= 2) return 'home';
  if (inverterKW <= 12 && modules <= 6) return 'pro';
  return 'custom';
}

function emptyResult(hours: number, perDay: number): SizingResult {
  return {
    lines: [],
    runningW: 0,
    peakW: 0,
    outageWh: 0,
    requiredKWh: 0,
    inverterKW: 0,
    modules: 0,
    batteryKWh: 0,
    autonomyHours: 0,
    rechargeHours: 0,
    gridWindowHours: round((24 - hours * perDay) / perDay, 1),
    panels: 0,
    solarKWp: 0,
    price: { equipment: 0, install: 0, total: 0, low: 0, high: 0 },
    generator: { litresPerMonth: 0, uahPerMonth: 0 },
    tier: 'start',
    warnings: ['empty'],
  };
}

/* ---------- URL state: a configuration you can share or send with a lead ---------- */

const ID_KEYS = Object.freeze(Array.from(APPLIANCE_BY_ID.keys()));

export function encodeConfig(input: SizingInput): string {
  const params = new URLSearchParams();
  const items = ID_KEYS.flatMap((id) => {
    const qty = input.quantities[id as ApplianceId] ?? 0;
    return qty > 0 ? [`${id}.${qty}`] : [];
  });
  if (items.length) params.set('l', items.join('-'));
  params.set('h', String(clampHours(input.outageHours)));
  params.set('n', String(clampOutages(input.outagesPerDay, input.outageHours)));
  if (input.solar) params.set('pv', input.season === 'winter' ? 'w' : 'y');
  return params.toString();
}

export function decodeConfig(query: string, fallback: SizingInput): SizingInput {
  const params = new URLSearchParams(query);
  if (![...params.keys()].some((k) => ['l', 'h', 'n', 'pv'].includes(k))) return fallback;

  const quantities: Quantities = {};
  for (const token of (params.get('l') ?? '').split('-')) {
    const parts = token.split('.');
    if (parts.length !== 2) continue;
    const [id = '', qty = ''] = parts;
    const n = Number(qty);
    if (APPLIANCE_BY_ID.has(id) && /^\d+$/.test(qty) && n > 0 && n <= 20) {
      quantities[id as ApplianceId] = n;
    }
  }
  const hours = clampHours(Number(params.get('h') ?? fallback.outageHours));
  const pv = params.get('pv');
  return {
    quantities,
    outageHours: hours,
    outagesPerDay: clampOutages(Number(params.get('n') ?? fallback.outagesPerDay), hours),
    solar: pv === 'w' || pv === 'y',
    season: pv === 'y' ? 'year' : 'winter',
  };
}
