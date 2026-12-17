import { DICTS, LANGS } from './dict.js';

export const LANG_KEY = 'astra.lang';

export function resolveLang(stored) {
  return LANGS.some((l) => l.key === stored) ? stored : 'en';
}

// Lookup with English fallback, then the given fallback, then the key; {name} placeholders filled from vars.
export function translate(lang, key, vars, fallback, dicts = DICTS) {
  const s = dicts[lang]?.[key] ?? dicts.en?.[key] ?? fallback ?? key;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s;
}
