# Svitlo

[![CI](https://github.com/vovaddk/svitlo/actions/workflows/ci.yml/badge.svg)](https://github.com/vovaddk/svitlo/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

A bilingual (Ukrainian / English) site for a home backup-power installer, built around a working sizing calculator. You pick the appliances that must keep running and your outage schedule. The calculator then sizes a hybrid inverter, LiFePO4 battery modules and optional solar panels, estimates the turnkey price and compares it with running a petrol generator.

![Svitlo home page](docs/preview.png)

<img src="docs/preview-mobile.png" alt="Svitlo on a phone" width="300" />

**Live demo:** https://vovaddk.github.io/svitlo/

Practice project. The company, prices and projects are fictional. The calculator gives an engineering estimate, not a quote.

## Why this project

Scheduled power outages are an everyday problem in Ukraine, and installers' sites usually stop at "call us for a price". This one answers the real question first: _what do I need, and roughly how much will it cost?_ The same model powers every number on the site. Package prices, package runtimes, the quick estimate on the home page and the full calculator can't disagree with each other.

## Pages

| Page       | What it does                                                                                                                                                                                       |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home       | Hero with a live power diagram: press "Cut the grid" and the inverter switches to battery while the charge level drains. Quick estimate, how-it-works steps, packages, projects, FAQ.              |
| Calculator | 19 appliances in 6 groups, presets, outage length and count, optional solar with a winter or yearly yield basis. Live results, warnings, energy breakdown, price range, shareable URL, print view. |
| Packages   | Three kits plus an accessible comparison table, generated from the same model                                                                                                                      |
| Contact    | Lead form that carries the calculator result with it, plus accessible validation                                                                                                                   |
| 404        | Bilingual not-found page                                                                                                                                                                           |

![Calculator](docs/calculator.png)

## How sizing works

All of it lives in [`src/lib/sizing.ts`](src/lib/sizing.ts), a pure, tested module with every constant in one `SPEC` object.

- **Peak power** = everything on at once + the largest _single_ start-up surge. Compressors and pumps draw 3–4× for a moment, but they rarely start in the same second.
- **Inverter**: the smallest standard size (3–15 kW) that runs the load at ≤ 80% of its rating, and whose 2× surge capacity covers the peak.
- **Battery**: energy per outage ÷ 92% inverter efficiency ÷ 90% depth of discharge × 10% ageing reserve, rounded up to 5.12 kWh modules. If a small bank can't _deliver_ the current (0.5C per module), modules are added and the result says why.
- **Recharge check**: time to refill from the grid vs. the grid window between outages. If the battery can't refill, you're told to add solar or shed load.
- **Solar**: covers every outage in a day at 1.1 (winter) or 3.2 (yearly average) kWh per kWp per day for central Ukraine.

Worked example (the "Apartment" preset, two 4-hour outages a day): 430 W running, 880 W peak (fridge start-up), 1,036 Wh per outage → 3 kW inverter, one 5.12 kWh module, about 16 hours of runtime, 0.7 h to recharge. That case is a unit test.

The configuration round-trips through the URL (`?l=router.1-fridge.1&h=4&n=2&pv=w`), so a result can be shared or sent to the contact form. The decoder rejects unknown appliances and malformed quantities.

## Tech

- **Astro 7**: static output, zero JavaScript by default. Only the diagram, the quick estimate, the calculator and the form ship scripts, and none of them pulls in the translation dictionaries.
- **i18n**: Astro's i18n routing (`/` Ukrainian, `/en/` English), one typed dictionary per language (`satisfies Dictionary`, so a missing translation is a type error), `hreflang` alternates and an i18n sitemap
- **Fonts**: Unbounded (display) and Onest (text), both with Cyrillic, self-hosted through Astro's font API with preloading
- No UI framework and no CSS framework. Cascade layers, custom properties, logical properties and container-safe `minmax(0, 1fr)` grids.

## Notable details

- **Accessibility**: landmarks, one `h1` per page, skip link, visible focus. The form validates only after you finish with a field (`aria-invalid` and `aria-describedby` follow the visible state, one polite live region announces errors), and a failed submit shows an error summary and focuses the first invalid field. Native range sliders, steppers and radio groups. Comparison table with `caption` and `scope`. `prefers-reduced-motion` respected everywhere. Every page passes axe (WCAG 2.2 AA) in the test suite.
- **Modern CSS with fallbacks**: scroll-driven reveal animations behind `@supports (animation-timeline: view())`, cross-document view transitions (progressive enhancement), styled native range input with a WebKit fill fallback, `:has()` for form states, exclusive `<details name>` accordion.
- **Forms**: `autocomplete`, `inputmode` and `enterkeyhint` set, a honeypot field, a double-submit guard, and progressive submission to `PUBLIC_FORM_ENDPOINT` (Formspree or any endpoint that accepts `FormData`). Without the variable the site runs in demo mode and says so.
- **SEO**: canonical URLs, Open Graph image, `LocalBusiness` and `FAQPage` JSON-LD, sitemap, robots.txt, `noindex` on 404
- **Performance**: no client framework, fonts preloaded per language, scripts scoped per page, diagram updates paused off-screen

## Run locally

```bash
npm install
npm run dev          # http://localhost:4321/svitlo/
```

```bash
npm run lint         # ESLint + Prettier
npm run check        # astro check (TypeScript)
npm run build
npm test             # Vitest unit tests + Playwright e2e against the build
```

E2E tests use the installed Chrome (`channel: 'chrome'`). In CI, `npx playwright install --with-deps chromium` is run first.

To send real requests, set `PUBLIC_FORM_ENDPOINT` at build time:

```bash
PUBLIC_FORM_ENDPOINT=https://formspree.io/f/xxxx npm run build
```

## Tests

- **Unit (Vitest)**: the sizing model. Worked example, surge handling, power-limited banks, oversize loads, recharge warnings, solar seasons, clamping, URL round-trip and rejection of malformed input, package pricing.
- **E2E (Playwright + axe)**: every page in both languages for axe violations, a single `h1`, `hreflang` and no horizontal scroll at 375 px. Language switching, the power diagram, the quick estimate → calculator hand-off, URL restore and live recalculation, presets, impossible schedules, the empty state, calculator → contact hand-off, form error summary and focus, no errors while typing, and successful submission.

## Project structure

```
src/
  lib/          sizing model, appliance catalogue, packages (+ unit tests)
  i18n/         uk / en dictionaries, routing helpers, formatters
  components/   header, footer, energy diagram, quick estimate, package cards, CTA
  views/        page bodies shared by both languages
  pages/        thin routes: /, /en/, /calculator/, /packages/, /contact/, 404
  scripts/      client logic for the calculator and the contact form
  styles/       design tokens and base styles
tests/          Playwright e2e + axe
scripts/        README screenshot helper
```
