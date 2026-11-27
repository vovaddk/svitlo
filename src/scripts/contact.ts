import { decodeConfig, size, type SizingInput } from '../lib/sizing';
import { formatNumber, type FormatLang } from '../i18n/format';

interface Strings {
  lang: FormatLang;
  units: Record<string, string>;
  tiers: Record<string, string>;
  inverter: string;
  battery: string;
  autonomy: string;
  sending: string;
  submit: string;
  successText: string;
  failure: string;
}

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const PACKAGE_IDS = ['start', 'home', 'pro'] as const;

const EMPTY: SizingInput = {
  quantities: {},
  outageHours: 4,
  outagesPerDay: 2,
  solar: false,
  season: 'winter',
};

/**
 * Lead form: attaches a calculator result, validates accessibly and submits with fetch.
 *
 * Errors follow the "validate after interaction" pattern: nothing turns red while the
 * person is typing; a field is checked when they leave it (if they changed it) or on
 * submit. `aria-invalid` and `aria-describedby` follow the visible state, one polite
 * live region announces blur errors, and a failed submit lists every problem and moves
 * focus to the first invalid field.
 */
export function mountContactForm(root: HTMLElement): void {
  const s = JSON.parse(root.dataset.strings ?? '{}') as Strings;
  const form = root.querySelector('form')!;
  const submit = form.querySelector<HTMLButtonElement>('[data-submit]')!;
  const failure = form.querySelector<HTMLElement>('[data-failure]')!;
  const summary = form.querySelector<HTMLElement>('[data-summary]')!;
  const success = root.querySelector<HTMLElement>('[data-success]')!;
  const announcer = Object.assign(document.createElement('div'), { className: 'visually-hidden' });
  announcer.setAttribute('aria-live', 'polite');
  document.body.append(announcer);

  const fields = [...form.querySelectorAll<HTMLElement>('.field')];
  const controlsOf = (field: HTMLElement) =>
    [...field.querySelectorAll<Control>('input, select, textarea')].filter(
      (c) => c.name !== 'website',
    );
  const fieldOf = (el: Element) => el.closest<HTMLElement>('.field');
  const errorOf = (field: HTMLElement) => field.querySelector<HTMLElement>('.error');
  const isValid = (field: HTMLElement) => controlsOf(field).every((c) => c.validity.valid);
  const dirty = new WeakSet<HTMLElement>();

  /** Mirror the visible error state into ARIA. */
  const sync = (field: HTMLElement) => {
    const touched = field.hasAttribute('data-touched');
    const invalid = touched && !isValid(field);
    const error = errorOf(field);
    for (const control of controlsOf(field)) {
      control.setAttribute('aria-invalid', String(invalid));
      if (!error) continue;
      const ids = (control.getAttribute('aria-describedby') ?? '')
        .split(/\s+/)
        .filter((id) => id && id !== error.id);
      if (invalid) ids.push(error.id);
      if (ids.length) control.setAttribute('aria-describedby', ids.join(' '));
      else control.removeAttribute('aria-describedby');
    }
    return invalid;
  };

  let announceTimer: number | undefined;
  const announce = (field: HTMLElement) => {
    const error = errorOf(field);
    if (!error) return;
    window.clearTimeout(announceTimer);
    announcer.textContent = '';
    // Let the screen reader finish announcing the next focused field first.
    announceTimer = window.setTimeout(() => (announcer.textContent = error.textContent ?? ''), 500);
  };

  fields.forEach((f) => sync(f));

  form.addEventListener('input', (e) => {
    const field = fieldOf(e.target as Element);
    if (!field) return;
    dirty.add(field);
    failure.hidden = true;
    if (field.hasAttribute('data-touched')) sync(field);
  });

  form.addEventListener('change', (e) => {
    const field = fieldOf(e.target as Element);
    // Radios, checkboxes and selects commit on change without losing focus.
    if (field && (e.target as HTMLElement).matches('select, [type=radio], [type=checkbox]')) {
      field.setAttribute('data-touched', '');
      sync(field);
    }
  });

  form.addEventListener('focusout', (e) => {
    const field = fieldOf(e.target as Element);
    if (!field || !dirty.has(field)) return;
    // Leaving one radio for another in the same group isn't leaving the field.
    if (field.contains(e.relatedTarget as Node | null)) return;
    field.setAttribute('data-touched', '');
    if (sync(field)) announce(field);
  });

  /* ---------- calculator result or package attached to the request ---------- */

  const attached = form.querySelector<HTMLElement>('[data-attached]')!;
  const configInput = form.querySelector<HTMLInputElement>('[data-config]')!;
  const params = new URLSearchParams(location.search);
  const config = params.get('config');
  const pkg = params.get('package');
  const u = s.units;

  if (config) {
    const input = decodeConfig(config, EMPTY);
    if (Object.keys(input.quantities).length > 0) {
      const r = size(input);
      attached.querySelector('[data-attached-specs]')!.textContent = [
        `${s.inverter} ${r.inverterKW} ${u.kw}`,
        `${s.battery} ${formatNumber(s.lang, r.batteryKWh, 2)} ${u.kwh}`,
        `${s.autonomy} ${formatNumber(s.lang, r.autonomyHours, 1)} ${u.h}`,
        s.tiers[r.tier],
      ].join(' · ');
      configInput.value = config;
      attached.hidden = false;
    }
  } else if (pkg && (PACKAGE_IDS as readonly string[]).includes(pkg)) {
    attached.querySelector('[data-attached-specs]')!.textContent = s.tiers[pkg] ?? '';
    configInput.value = `package=${pkg}`;
    attached.hidden = false;
  }

  attached.querySelector('[data-attached-remove]')!.addEventListener('click', () => {
    configInput.value = '';
    attached.hidden = true;
    history.replaceState(null, '', location.pathname);
    form.querySelector<HTMLInputElement>('#name')?.focus();
  });

  /* ---------- submit ---------- */

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    failure.hidden = true;

    const invalid = fields.filter((field) => {
      field.setAttribute('data-touched', '');
      return sync(field);
    });

    if (invalid.length > 0) {
      renderSummary(invalid);
      summary.hidden = false;
      // Focus the summary so its heading and every problem are read out, not just the first.
      summary.focus();
      return;
    }
    summary.hidden = true;

    const data = new FormData(form);
    // Bots fill the hidden field; pretend everything went fine and drop the request.
    const isBot = String(data.get('website') ?? '') !== '';
    submit.disabled = true;
    const label = submit.querySelector<HTMLElement>('[data-submit-label]')!;
    label.textContent = s.sending;
    try {
      const endpoint = form.dataset.endpoint;
      if (endpoint && !isBot) {
        const res = await fetch(endpoint, {
          method: 'POST',
          body: data,
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      } else {
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
      showSuccess(String(data.get('phone') ?? ''));
    } catch {
      failure.textContent = s.failure;
      failure.hidden = false;
    } finally {
      submit.disabled = false;
      label.textContent = s.submit;
    }
  });

  function renderSummary(invalid: HTMLElement[]) {
    const list = summary.querySelector<HTMLElement>('[data-summary-list]')!;
    list.replaceChildren(
      ...invalid.map((field) => {
        const li = document.createElement('li');
        const a = document.createElement('a');
        const control = controlsOf(field)[0]!;
        a.href = `#${control.id || field.id}`;
        a.textContent = errorOf(field)?.textContent ?? '';
        a.addEventListener('click', (ev) => {
          ev.preventDefault();
          control.focus();
        });
        li.append(a);
        return li;
      }),
    );
  }

  // Keep a visible summary honest: drop fixed problems, hide it when nothing is left.
  const refreshSummary = () => {
    if (summary.hidden) return;
    const stillInvalid = fields.filter((f) => f.hasAttribute('data-touched') && !isValid(f));
    if (stillInvalid.length === 0) summary.hidden = true;
    else renderSummary(stillInvalid);
  };
  form.addEventListener('input', refreshSummary);
  form.addEventListener('change', refreshSummary);

  const showSuccess = (phone: string) => {
    // A replacer function: `$&` in user input must not act as a replacement pattern.
    root.querySelector('[data-success-text]')!.textContent = s.successText.replace(
      '{phone}',
      () => phone,
    );
    form.hidden = true;
    success.hidden = false;
    success.focus();
  };

  root.querySelector('[data-again]')!.addEventListener('click', () => {
    form.reset();
    fields.forEach((f) => {
      f.removeAttribute('data-touched');
      sync(f);
    });
    success.hidden = true;
    form.hidden = false;
    form.querySelector<HTMLInputElement>('#name')?.focus();
  });
}
