import { APPLIANCES, PRESETS, type ApplianceId, type Quantities } from '../lib/appliances';
import {
  clampOutages,
  decodeConfig,
  encodeConfig,
  size,
  type SizingInput,
  type SizingResult,
} from '../lib/sizing';
import { formatNumber, type FormatLang } from '../i18n/format';

interface Strings {
  lang: FormatLang;
  units: Record<'w' | 'kw' | 'kwh' | 'wh' | 'h' | 'l' | 'uah', string>;
  names: Record<ApplianceId, string>;
  tiers: Record<SizingResult['tier'], string>;
  warnings: Record<Exclude<SizingResult['warnings'][number], 'empty'>, string>;
  module: string;
  modules: string;
  panels: string;
  noSolar: string;
  window: string;
  generatorText: string;
  copied: string;
  copyFailed: string;
  inverterLabel: string;
  batteryLabel: string;
  autonomyLabel: string;
  share: string;
  contact: string;
}

/**
 * Wires the calculator form to the sizing model. The page is server-rendered with a
 * first result; this script takes over, restores a shared configuration from the URL
 * and keeps the URL in sync so any result can be linked or sent with a request.
 */
export function mountCalculator(root: HTMLElement): void {
  const s = JSON.parse(root.dataset.strings ?? '{}') as Strings;
  const form = root.querySelector<HTMLFormElement>('[data-form]')!;
  const hours = form.elements.namedItem('hours') as HTMLInputElement;
  const solar = form.querySelector<HTMLInputElement>('[data-solar]')!;
  const season = form.querySelector<HTMLFieldSetElement>('[data-season]')!;
  const qtyInputs = [...form.querySelectorAll<HTMLInputElement>('[data-qty]')];
  const presetButtons = [...form.querySelectorAll<HTMLButtonElement>('[data-preset]')];
  const out = (key: string) => root.querySelector<HTMLElement>(`[data-r="${key}"]`)!;
  const n = (value: number, digits = 0) => formatNumber(s.lang, value, digits);
  const uah = (value: number) => `${n(value)} ${s.units.uah}`;

  /* ---------- form ⇄ state ---------- */

  const read = (): SizingInput => {
    const quantities: Quantities = {};
    for (const input of qtyInputs) {
      const qty = Math.max(0, Math.min(20, Math.floor(Number(input.value) || 0)));
      if (qty > 0) quantities[input.name as ApplianceId] = qty;
    }
    const h = Number(hours.value);
    const perDay = Number(new FormData(form).get('perDay') ?? 1);
    return {
      quantities,
      outageHours: h,
      outagesPerDay: clampOutages(perDay, h),
      solar: solar.checked,
      season: new FormData(form).get('season') === 'year' ? 'year' : 'winter',
    };
  };

  const write = (input: SizingInput) => {
    for (const el of qtyInputs) el.value = String(input.quantities[el.name as ApplianceId] ?? 0);
    hours.value = String(input.outageHours);
    syncPerDay(input.outagesPerDay);
    solar.checked = input.solar;
    const seasonInput = form.querySelector<HTMLInputElement>(
      `input[name=season][value=${input.season}]`,
    );
    if (seasonInput) seasonInput.checked = true;
  };

  /**
   * An outage schedule can't exceed 24 hours: disable impossible counts. The person's own
   * choice is remembered, so dragging the slider up and back down restores it.
   */
  let preferredPerDay = 1;
  const syncPerDay = (wanted?: number) => {
    if (wanted !== undefined) preferredPerDay = wanted;
    const h = Number(hours.value);
    const radios = [...form.querySelectorAll<HTMLInputElement>('input[name=perDay]')];
    const allowed = clampOutages(preferredPerDay, h);
    for (const radio of radios) {
      radio.disabled = Number(radio.value) * h > 24;
      radio.checked = Number(radio.value) === allowed;
    }
  };

  /* ---------- rendering ---------- */

  const render = () => {
    const input = read();
    const r = size(input);
    const isEmpty = r.warnings.includes('empty');

    hours.style.setProperty('--attr-min', hours.min);
    hours.style.setProperty('--attr-max', hours.max);
    hours.style.setProperty('--control-value', hours.value);
    const hoursText = `${hours.value} ${s.units.h}`;
    root.querySelector('[data-out="hours"]')!.textContent = hoursText;
    hours.setAttribute('aria-valuetext', hoursText);
    season.disabled = !input.solar;

    for (const el of qtyInputs) {
      el.closest('.row')?.classList.toggle('row--on', Number(el.value) > 0);
    }
    const matching = PRESETS.find((p) => sameQuantities(p.quantities, input.quantities));
    for (const b of presetButtons) {
      b.setAttribute('aria-pressed', String(b.dataset.preset === matching?.id));
    }

    root.querySelector<HTMLElement>('[data-empty]')!.hidden = !isEmpty;
    root.querySelector<HTMLElement>('[data-filled]')!.hidden = isEmpty;

    const query = encodeConfig(input);
    history.replaceState(null, '', `${location.pathname}?${query}`);
    if (isEmpty) return;

    out('inverter').textContent = `${r.inverterKW} ${s.units.kw}`;
    out('battery').textContent = `${n(r.batteryKWh, 2)} ${s.units.kwh}`;
    out('modules').textContent = `${r.modules} ${r.modules === 1 ? s.module : s.modules}`;
    out('autonomy').textContent = `${n(r.autonomyHours, 1)} ${s.units.h}`;
    out('panels').textContent =
      r.panels > 0 ? `${r.panels} ${s.panels} · ${n(r.solarKWp, 2)} ${s.units.kw}` : s.noSolar;
    out('running').textContent = `${n(r.runningW)} ${s.units.w}`;
    out('peak').textContent = `${n(r.peakW)} ${s.units.w}`;
    out('energy').textContent = `${n(r.outageWh)} ${s.units.wh}`;
    out('recharge').textContent =
      `${n(r.rechargeHours, 1)} ${s.units.h} / ${n(r.gridWindowHours, 1)} ${s.units.h} ${s.window}`;
    out('price').textContent = `${uah(r.price.low)} – ${uah(r.price.high)}`;
    out('equipment').textContent = uah(r.price.equipment);
    out('install').textContent = uah(r.price.install);
    out('tier').textContent = s.tiers[r.tier];
    out('fuel').textContent =
      `${r.generator.litresPerMonth} ${s.units.l} ${s.generatorText} ${uah(r.generator.uahPerMonth)}`;

    renderWarnings(r);
    renderBreakdown(r);
    announce(r);
    root.querySelector<HTMLAnchorElement>('[data-send]')!.href =
      `${s.contact}?${new URLSearchParams({ config: query })}`;
  };

  /** One polite, debounced summary for screen readers instead of a dozen live regions. */
  const announcer = root.querySelector<HTMLElement>('[data-announce]')!;
  let announceTimer: number | undefined;
  let firstRender = true;
  const announce = (r: SizingResult) => {
    if (firstRender) {
      firstRender = false;
      return;
    }
    window.clearTimeout(announceTimer);
    announceTimer = window.setTimeout(() => {
      const warnings = r.warnings
        .filter((w): w is keyof Strings['warnings'] => w !== 'empty')
        .map((w) => s.warnings[w]);
      announcer.textContent = [
        `${s.inverterLabel} ${r.inverterKW} ${s.units.kw}`,
        `${s.batteryLabel} ${n(r.batteryKWh, 2)} ${s.units.kwh}`,
        `${s.autonomyLabel} ${n(r.autonomyHours, 1)} ${s.units.h}`,
        ...warnings,
      ].join('. ');
    }, 800);
  };

  const renderWarnings = (r: SizingResult) => {
    const list = root.querySelector<HTMLUListElement>('[data-warnings]')!;
    list.replaceChildren(
      ...r.warnings
        .filter((w): w is keyof Strings['warnings'] => w !== 'empty')
        .map((w) => {
          const li = document.createElement('li');
          li.textContent = s.warnings[w];
          return li;
        }),
    );
  };

  const renderBreakdown = (r: SizingResult) => {
    const list = root.querySelector<HTMLOListElement>('[data-breakdown]')!;
    list.replaceChildren(
      ...r.lines.slice(0, 6).map((line) => {
        const li = document.createElement('li');
        li.style.setProperty('--share', `${(line.energyWh / r.outageWh) * 100}%`);
        const label = document.createElement('span');
        label.className = 'bar-label';
        label.textContent = line.qty > 1 ? `${s.names[line.id]} × ${line.qty}` : s.names[line.id];
        const value = document.createElement('span');
        value.className = 'bar-value num';
        value.textContent = `${n(line.energyWh)} ${s.units.wh}`;
        const bar = document.createElement('span');
        bar.className = 'bar';
        bar.setAttribute('aria-hidden', 'true');
        li.append(label, value, bar);
        return li;
      }),
    );
  };

  /* ---------- events ---------- */

  form.addEventListener('input', (e) => {
    const target = e.target as HTMLInputElement;
    if (target === hours) syncPerDay();
    if (target.name === 'perDay') preferredPerDay = Number(target.value);
    render();
  });
  form.addEventListener('submit', (e) => e.preventDefault());

  form.addEventListener('click', (e) => {
    const target = (e.target as Element).closest<HTMLButtonElement>('button');
    if (!target) return;

    if (target.dataset.step) {
      const input = form.querySelector<HTMLInputElement>(`#q-${target.dataset.for}`)!;
      input.value = String(
        Math.max(0, Math.min(20, Number(input.value || 0) + Number(target.dataset.step))),
      );
      render();
    } else if (target.dataset.preset) {
      const preset = PRESETS.find((p) => p.id === target.dataset.preset);
      if (!preset) return;
      write({
        ...read(),
        quantities: preset.quantities,
        outageHours: preset.outageHours,
        outagesPerDay: preset.outagesPerDay,
      });
      render();
    } else if ('clear' in target.dataset) {
      write({ ...read(), quantities: {} });
      render();
    }
  });

  root.querySelector('[data-share]')!.addEventListener('click', async () => {
    const label = root.querySelector<HTMLElement>('[data-share-label]')!;
    try {
      await navigator.clipboard.writeText(location.href);
      label.textContent = s.copied;
    } catch {
      // Clipboard can be blocked (insecure context, permissions): the URL bar already has the link.
      label.textContent = s.copyFailed;
    }
    setTimeout(() => (label.textContent = s.share), 2500);
  });

  root.querySelector('[data-print]')!.addEventListener('click', () => window.print());

  /* ---------- start ---------- */

  const restored = decodeConfig(location.search, read());
  write(restored);
  render();
}

function sameQuantities(a: Quantities, b: Quantities): boolean {
  return APPLIANCES.every((x) => (a[x.id] ?? 0) === (b[x.id] ?? 0));
}
