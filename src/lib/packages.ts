import { PRESETS, type Preset } from './appliances';
import { priceOf, size, SPEC, type InverterKW } from './sizing';

export type PackageId = 'start' | 'home' | 'pro';

export interface Package {
  id: PackageId;
  inverterKW: InverterKW;
  modules: number;
  panels: number;
  /** Typical appliance set the runtime figure is quoted for. */
  preset: Preset['id'];
  installDays: 1 | 2;
  popular?: boolean;
}

export const PACKAGES: readonly Package[] = [
  { id: 'start', inverterKW: 3, modules: 1, panels: 0, preset: 'flat', installDays: 1 },
  {
    id: 'home',
    inverterKW: 6,
    modules: 2,
    panels: 0,
    preset: 'flatComfort',
    installDays: 1,
    popular: true,
  },
  { id: 'pro', inverterKW: 10, modules: 4, panels: 10, preset: 'house', installDays: 2 },
];

export interface PackageView extends Package {
  batteryKWh: number;
  surgeKW: number;
  autonomyHours: number;
  price: ReturnType<typeof priceOf>;
}

/** Runtime of a kit for the average load of its reference appliance set. */
export function describePackage(pkg: Package): PackageView {
  const preset = PRESETS.find((p) => p.id === pkg.preset);
  if (!preset) throw new Error(`Unknown preset ${pkg.preset}`);
  const oneHour = size({
    quantities: preset.quantities,
    outageHours: 1,
    outagesPerDay: 1,
    solar: false,
    season: 'winter',
  });
  const batteryKWh = Math.round(pkg.modules * SPEC.moduleKWh * 100) / 100;
  const usable = batteryKWh * SPEC.depthOfDischarge * SPEC.inverterEfficiency;
  const autonomyHours = Math.floor(usable / (oneHour.outageWh / 1000));
  return {
    ...pkg,
    batteryKWh,
    surgeKW: pkg.inverterKW * SPEC.inverterSurgeRatio,
    autonomyHours,
    price: priceOf(pkg.inverterKW, pkg.modules, pkg.panels),
  };
}

export const PACKAGE_VIEWS: readonly PackageView[] = PACKAGES.map(describePackage);
