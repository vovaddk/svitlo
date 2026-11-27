import { en } from './en';
import { formatNumber } from './format';
import { uk, type Dictionary } from './uk';

export const LANGS = ['uk', 'en'] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = 'uk';

const dictionaries: Record<Lang, Dictionary> = { uk, en };

export function dict(lang: Lang): Dictionary {
  return dictionaries[lang];
}

export type PageKey = 'home' | 'calculator' | 'packages' | 'contact';

const SLUGS: Record<PageKey, string> = {
  home: '',
  calculator: 'calculator/',
  packages: 'packages/',
  contact: 'contact/',
};

/** Root-relative URL of a page in a language, including the deploy base path. */
export function href(lang: Lang, page: PageKey, base = import.meta.env.BASE_URL): string {
  const root = base.endsWith('/') ? base : `${base}/`;
  const prefix = lang === DEFAULT_LANG ? '' : `${lang}/`;
  return `${root}${prefix}${SLUGS[page]}`;
}

export { formatNumber, locale } from './format';

export function formatUah(lang: Lang, value: number): string {
  return `${formatNumber(lang, value)} ${dict(lang).units.uah}`;
}
