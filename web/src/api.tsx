import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { LOKALIZACJA, jezyk, t, ustawJezyk } from './i18n';

export type Rola = 'KLIENT' | 'INSTRUKTOR' | 'PRACOWNIK' | 'ADMIN';
export type Uzytkownik = { id_uzytkownika: number; email: string; imie: string; nazwisko: string; rola: Rola; jezyk: 'pl' | 'en' };

// Access token tylko w pamięci; refresh token siedzi w ciasteczku HttpOnly.
let accessToken: string | null = null;
let odswiezanie: Promise<boolean> | null = null;

async function odswiez() {
  odswiezanie ??= fetch('/api/v1/auth/odswiez', { method: 'POST' })
    .then(async (r) => {
      if (!r.ok) return false;
      const d = await r.json();
      accessToken = d.accessToken;
      ustawUzytkownika?.(d.uzytkownik);
      if (!localStorage.getItem('jezyk')) ustawJezyk(d.uzytkownik.jezyk);
      return true;
    })
    .finally(() => (odswiezanie = null));
  return odswiezanie;
}

export const naglowki = (): Record<string, string> => ({
  'content-type': 'application/json',
  'x-sesja-goscia': sesjaGoscia(),
  'accept-language': jezyk,
  ...(accessToken && { authorization: `Bearer ${accessToken}` }),
});

export async function api<T = any>(sciezka: string, opcje: { method?: string; body?: unknown } = {}, ponow = true): Promise<T> {
  const r = await fetch(`/api/v1${sciezka}`, { method: opcje.method ?? 'GET', headers: naglowki(), body: opcje.body === undefined ? undefined : JSON.stringify(opcje.body) });
  if (r.status === 401 && ponow && accessToken && (await odswiez())) return api(sciezka, opcje, false);
  // shortcut: błędy API tłumaczone po dokładnym tekście; komunikaty z nazwami (np. modelu) zostają po polsku. Kody błędów, gdy będzie trzeci język.
  if (!r.ok) throw new Error(t((await r.json().catch(() => null))?.detail ?? `Błąd ${r.status}`));
  return r.json();
}

export function sesjaGoscia() {
  let s = localStorage.getItem('sesjaGoscia');
  if (!s) localStorage.setItem('sesjaGoscia', (s = crypto.randomUUID()));
  return s;
}

let ustawUzytkownika: ((u: Uzytkownik | null) => void) | null = null;
const Kontekst = createContext<{ ja: Uzytkownik | null; gotowe: boolean; zaloguj: (email: string, haslo: string) => Promise<void>; wyloguj: () => Promise<void> }>(null!);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ja, setJa] = useState<Uzytkownik | null>(null);
  const [gotowe, setGotowe] = useState(false);
  useEffect(() => {
    ustawUzytkownika = setJa;
    odswiez().finally(() => setGotowe(true));
  }, []);
  const zaloguj = async (email: string, haslo: string) => {
    const d = await api('/auth/logowanie', { method: 'POST', body: { email, haslo } });
    accessToken = d.accessToken;
    setJa(d.uzytkownik);
    // Konto pamięta język: po zalogowaniu strona przełącza się na niego.
    if (d.uzytkownik.jezyk !== jezyk) ustawJezyk(d.uzytkownik.jezyk);
  };
  const wyloguj = async () => {
    await api('/auth/wyloguj', { method: 'POST' }).catch(() => {});
    accessToken = null;
    setJa(null);
  };
  return <Kontekst.Provider value={{ ja, gotowe, zaloguj, wyloguj }}>{children}</Kontekst.Provider>;
}

export const useAuth = () => useContext(Kontekst);

// Hook do prostych odczytów: dane, błąd, ponowne pobranie.
export function useDane<T>(sciezka: string | null) {
  const [dane, setDane] = useState<T | null>(null);
  const [blad, setBlad] = useState('');
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!sciezka) return;
    let aktywny = true;
    api<T>(sciezka)
      .then((d) => aktywny && (setDane(d), setBlad('')))
      .catch((e) => aktywny && setBlad(e.message));
    return () => {
      aktywny = false;
    };
  }, [sciezka, n]);
  return { dane, blad, odswiez: () => setN((x) => x + 1) };
}

export const zl = (v: number | string) => Number(v).toLocaleString(LOKALIZACJA, { style: 'currency', currency: 'PLN' });
export const data = (v: string | Date) => new Date(v).toLocaleDateString(LOKALIZACJA);
// Godziny zawsze w czasie stoku (Polska), niezależnie od strefy przeglądarki.
export const dataGodzina = (v: string | Date) => new Date(v).toLocaleString(LOKALIZACJA, { timeZone: 'Europe/Warsaw', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const godzina = (v: string | Date) => new Date(v).toLocaleTimeString(LOKALIZACJA, { timeZone: 'Europe/Warsaw', hour: '2-digit', minute: '2-digit' });
export const POZIOMY: Record<string, string> = { POCZATKUJACY: t('Początkujący'), SREDNIOZAAWANSOWANY: t('Średniozaawansowany'), ZAAWANSOWANY: t('Zaawansowany') };
export const SPECJALIZACJE: Record<string, string> = { POCZATKUJACY: t('Początkujący'), DZIECI: t('Dzieci'), CARVING: 'Carving', FREERIDE: 'Freeride', SNOWBOARD: 'Snowboard', SPORT: t('Sport') };
export const JEZYKI: Record<string, string> = { pl: 'polski', en: 'English', de: 'Deutsch', uk: 'українська', cs: 'čeština', sk: 'slovenčina' };
// Nazwa kategorii po angielsku, jeśli jest.
export const nazwa = (k: { nazwa: string; nazwa_en?: string | null }) => (jezyk === 'en' && k.nazwa_en) || k.nazwa;
export { t };

// Konfiguracja z API (np. czy działają płatności online).
let konfiguracja: Promise<{ platnosci: boolean }> | null = null;
export const useKonfiguracja = () => {
  const [k, setK] = useState<{ platnosci: boolean } | null>(null);
  useEffect(() => {
    (konfiguracja ??= api('/health')).then(setK).catch(() => {});
  }, []);
  return k;
};
