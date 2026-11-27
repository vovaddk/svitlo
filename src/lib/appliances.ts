/**
 * Appliance catalogue used by the sizing calculator.
 *
 * - `watts`: typical running power.
 * - `surge`: start-up multiplier (compressors and pumps draw 3–4× for a moment).
 * - `duty`: share of the outage the appliance actually draws power
 *   (a fridge compressor cycles ~40% of the time, a kettle runs a few minutes).
 */
export type ApplianceGroup = 'essentials' | 'kitchen' | 'heating' | 'work' | 'comfort' | 'business';

export interface Appliance {
  id: string;
  group: ApplianceGroup;
  watts: number;
  surge: number;
  duty: number;
}

export const APPLIANCES = [
  { id: 'router', group: 'essentials', watts: 20, surge: 1, duty: 1 },
  { id: 'lights', group: 'essentials', watts: 40, surge: 1, duty: 0.8 },
  { id: 'phones', group: 'essentials', watts: 25, surge: 1, duty: 0.5 },
  { id: 'fridge', group: 'kitchen', watts: 150, surge: 4, duty: 0.4 },
  { id: 'freezer', group: 'kitchen', watts: 120, surge: 4, duty: 0.4 },
  { id: 'microwave', group: 'kitchen', watts: 1200, surge: 1.2, duty: 0.05 },
  { id: 'kettle', group: 'kitchen', watts: 2000, surge: 1, duty: 0.04 },
  { id: 'induction', group: 'kitchen', watts: 1800, surge: 1, duty: 0.15 },
  { id: 'gasBoiler', group: 'heating', watts: 120, surge: 2, duty: 0.7 },
  { id: 'circPump', group: 'heating', watts: 60, surge: 3, duty: 1 },
  { id: 'wellPump', group: 'heating', watts: 900, surge: 3, duty: 0.08 },
  { id: 'laptop', group: 'work', watts: 65, surge: 1, duty: 0.7 },
  { id: 'desktop', group: 'work', watts: 250, surge: 1.5, duty: 0.8 },
  { id: 'tv', group: 'comfort', watts: 120, surge: 1, duty: 0.5 },
  { id: 'washer', group: 'comfort', watts: 500, surge: 2, duty: 0.15 },
  { id: 'aircon', group: 'comfort', watts: 900, surge: 3, duty: 0.5 },
  { id: 'cctv', group: 'business', watts: 30, surge: 1, duty: 1 },
  { id: 'pos', group: 'business', watts: 60, surge: 1, duty: 1 },
  { id: 'coffee', group: 'business', watts: 1400, surge: 1, duty: 0.1 },
] as const satisfies readonly Appliance[];

export type ApplianceId = (typeof APPLIANCES)[number]['id'];

export const APPLIANCE_BY_ID: ReadonlyMap<string, Appliance> = new Map(
  APPLIANCES.map((a) => [a.id, a]),
);

export const GROUP_ORDER: readonly ApplianceGroup[] = [
  'essentials',
  'heating',
  'kitchen',
  'work',
  'comfort',
  'business',
];

export type Quantities = Partial<Record<ApplianceId, number>>;

export interface Preset {
  id: 'flat' | 'flatComfort' | 'house' | 'office' | 'cafe';
  quantities: Quantities;
  outageHours: number;
  outagesPerDay: number;
}

export const PRESETS: readonly Preset[] = [
  {
    id: 'flat',
    quantities: { router: 1, lights: 3, phones: 3, fridge: 1, laptop: 1 },
    outageHours: 4,
    outagesPerDay: 2,
  },
  {
    id: 'flatComfort',
    quantities: {
      router: 1,
      lights: 4,
      phones: 3,
      fridge: 1,
      laptop: 2,
      tv: 1,
      microwave: 1,
      kettle: 1,
    },
    outageHours: 6,
    outagesPerDay: 2,
  },
  {
    id: 'house',
    quantities: {
      router: 1,
      lights: 6,
      phones: 4,
      fridge: 1,
      freezer: 1,
      gasBoiler: 1,
      circPump: 1,
      wellPump: 1,
      tv: 1,
      microwave: 1,
    },
    outageHours: 8,
    outagesPerDay: 2,
  },
  {
    id: 'office',
    quantities: { router: 1, lights: 6, laptop: 6, desktop: 2, phones: 6, cctv: 2, kettle: 1 },
    outageHours: 4,
    outagesPerDay: 2,
  },
  {
    id: 'cafe',
    quantities: { router: 1, lights: 8, pos: 2, fridge: 2, coffee: 1, cctv: 2, microwave: 1 },
    outageHours: 4,
    outagesPerDay: 2,
  },
];
