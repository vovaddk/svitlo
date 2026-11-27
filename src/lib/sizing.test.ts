import { describe, expect, it } from 'vitest';
import { PRESETS } from './appliances';
import {
  clampOutages,
  decodeConfig,
  encodeConfig,
  pickTier,
  size,
  type SizingInput,
} from './sizing';

const flat = PRESETS.find((p) => p.id === 'flat')!;
const base: SizingInput = {
  quantities: flat.quantities,
  outageHours: flat.outageHours,
  outagesPerDay: flat.outagesPerDay,
  solar: false,
  season: 'winter',
};

describe('size()', () => {
  it('sizes the apartment preset (worked example from the README)', () => {
    const r = size(base);
    expect(r.runningW).toBe(430);
    expect(r.peakW).toBe(880); // fridge start-up: 150 W × (4 − 1)
    expect(r.outageWh).toBe(1036);
    expect(r.inverterKW).toBe(3);
    expect(r.modules).toBe(1);
    expect(r.batteryKWh).toBe(5.12);
    expect(r.autonomyHours).toBe(16.4);
    expect(r.rechargeHours).toBe(0.7);
    expect(r.gridWindowHours).toBe(8);
    expect(r.tier).toBe('start');
    expect(r.warnings).toEqual([]);
    expect(r.price).toEqual({
      equipment: 63_000,
      install: 10_200,
      total: 73_200,
      low: 66_000,
      high: 80_500,
    });
  });

  it('orders load lines by energy, biggest first', () => {
    const ids = size(base).lines.map((l) => l.id);
    expect(ids[0]).toBe('lights');
    expect(ids.at(-1)).toBe('router');
  });

  it('returns an empty result with a warning when nothing is selected', () => {
    const r = size({ ...base, quantities: {} });
    expect(r.warnings).toEqual(['empty']);
    expect(r.modules).toBe(0);
    expect(r.price.total).toBe(0);
  });

  it('counts only the single largest start-up spike', () => {
    const one = size({ ...base, quantities: { fridge: 1 } });
    const two = size({ ...base, quantities: { fridge: 2 } });
    expect(one.peakW - one.runningW).toBe(450);
    expect(two.peakW - two.runningW).toBe(450);
  });

  it('adds modules when the bank cannot deliver the continuous power', () => {
    const r = size({
      ...base,
      outageHours: 1,
      quantities: { kettle: 1, induction: 1, microwave: 1 },
    });
    expect(r.runningW).toBe(5000);
    expect(r.requiredKWh).toBeLessThan(5.12);
    expect(r.modules).toBe(2);
    expect(r.inverterKW).toBe(8);
    expect(r.warnings).toContain('powerLimited');
    expect(r.warnings).toContain('heavyLoads');
  });

  it('flags loads beyond the largest single-phase inverter', () => {
    const fits = size({ ...base, quantities: { aircon: 10 } });
    expect(fits.inverterKW).toBe(12);
    expect(fits.warnings).not.toContain('tooBig');

    const big = size({ ...base, quantities: { aircon: 15 } });
    expect(big.inverterKW).toBe(15);
    expect(big.warnings).toContain('tooBig');
    expect(big.tier).toBe('custom');
  });

  it('warns when the grid window is too short to recharge', () => {
    const r = size({ ...base, quantities: { desktop: 4 }, outageHours: 10, outagesPerDay: 2 });
    expect(r.gridWindowHours).toBe(2);
    expect(r.modules).toBe(3);
    expect(r.rechargeHours).toBeGreaterThan(r.gridWindowHours);
    expect(r.warnings).toContain('noRecharge');
  });

  it('sizes solar for the chosen season, at least two panels', () => {
    expect(size({ ...base, solar: true, season: 'winter' }).panels).toBe(5);
    expect(size({ ...base, solar: true, season: 'year' }).panels).toBe(2);
    expect(size(base).panels).toBe(0);
  });

  it('ignores unknown appliances and clamps silly quantities', () => {
    const r = size({
      ...base,
      quantities: { router: 999, toaster: 3 } as SizingInput['quantities'],
    });
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]!.qty).toBe(20);
  });

  it('compares against a petrol generator for a month of outages', () => {
    const r = size(base);
    // 1.036 kWh × 2 outages × 30 days × 0.6 l/kWh ≈ 37 l
    expect(r.generator.litresPerMonth).toBe(37);
    expect(r.generator.uahPerMonth).toBe(37 * 62);
  });
});

describe('limits and tiers', () => {
  it('never schedules more outage hours than a day has', () => {
    expect(clampOutages(4, 12)).toBe(2);
    expect(clampOutages(3, 4)).toBe(3);
    expect(clampOutages(0, 4)).toBe(1);
  });

  it('maps hardware to a package tier', () => {
    expect(pickTier(3, 1, [])).toBe('start');
    expect(pickTier(5, 2, [])).toBe('home');
    expect(pickTier(10, 4, [])).toBe('pro');
    expect(pickTier(12, 8, [])).toBe('custom');
    expect(pickTier(3, 1, ['tooBig'])).toBe('custom');
  });
});

describe('shareable configuration', () => {
  it('round-trips through the URL', () => {
    const input: SizingInput = { ...base, solar: true, season: 'year', outageHours: 6 };
    const query = encodeConfig(input);
    expect(query).toBe('l=router.1-lights.3-phones.3-fridge.1-laptop.1&h=6&n=2&pv=y');
    expect(decodeConfig(query, base)).toEqual(input);
  });

  it('drops unknown ids and invalid quantities', () => {
    const decoded = decodeConfig('l=router.2-hack.5-fridge.0-tv.1.5-kettle.x&h=99&n=9', base);
    expect(decoded.quantities).toEqual({ router: 2 });
    expect(decoded.outageHours).toBe(24);
    expect(decoded.outagesPerDay).toBe(1);
  });

  it('falls back when the query has no configuration', () => {
    expect(decodeConfig('utm_source=x', base)).toBe(base);
  });
});

describe('packages', async () => {
  const { PACKAGE_VIEWS } = await import('./packages');

  it('quotes runtime and price from the same model as the calculator', () => {
    const [start, home, pro] = PACKAGE_VIEWS;
    expect(start!.price.total).toBe(73_200);
    expect(start!.autonomyHours).toBe(16);
    expect(home!.batteryKWh).toBe(10.24);
    expect(pro!.surgeKW).toBe(20);
    // Bigger kits cost more.
    expect(start!.price.total).toBeLessThan(home!.price.total);
    expect(home!.price.total).toBeLessThan(pro!.price.total);
  });
});
