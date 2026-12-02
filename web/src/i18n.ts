import en from './en.json';

// Wersja angielska: polski tekst jest kluczem, en.json ma tłumaczenia; brak tłumaczenia = tekst polski.
export type Jezyk = 'pl' | 'en';
export const jezyk: Jezyk = (localStorage.getItem('jezyk') as Jezyk) ?? (navigator.language.toLowerCase().startsWith('pl') ? 'pl' : 'en');
document.documentElement.lang = jezyk;

const slownik = en as Record<string, string>;
export function t(tekst: string, p?: Record<string, string | number>) {
  const w = jezyk === 'en' ? slownik[tekst] ?? tekst : tekst;
  return p ? w.replace(/\{(\w+)\}/g, (_, k) => String(p[k] ?? '')) : w;
}

// Zmiana języka przeładowuje stronę: prościej niż odświeżanie każdego komponentu, a zdarza się rzadko.
export function ustawJezyk(j: Jezyk) {
  localStorage.setItem('jezyk', j);
  if (j !== jezyk) location.reload();
}

export const LOKALIZACJA = jezyk === 'en' ? 'en-GB' : 'pl-PL';
