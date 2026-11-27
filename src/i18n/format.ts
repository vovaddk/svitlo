/** Locale-aware formatting with no dictionary import, so client bundles stay small. */
export type FormatLang = 'uk' | 'en';

export function locale(lang: FormatLang): string {
  return lang === 'uk' ? 'uk-UA' : 'en-GB';
}

export function formatNumber(lang: FormatLang, value: number, digits = 0): string {
  return new Intl.NumberFormat(locale(lang), {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
  }).format(value);
}
