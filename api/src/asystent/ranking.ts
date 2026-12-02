// Ranking doboru instruktora (rozdział 5.3, krok 4): 0,6 × dopasowanie + 0,25 × ocena/5 + 0,15 × wiarygodność.
export const WAGI = { dopasowanie: 0.6, ocena: 0.25, wiarygodnosc: 0.15 };
export const NOWY_PONIZEJ = 3;

export function wynikRankingu(k: { dopasowanie: number; srednia: number; liczbaOpinii: number }, maxOpinii: number) {
  const wiarygodnosc = maxOpinii > 0 ? Math.log(1 + k.liczbaOpinii) / Math.log(1 + maxOpinii) : 0;
  return WAGI.dopasowanie * k.dopasowanie + WAGI.ocena * (k.srednia / 5) + WAGI.wiarygodnosc * wiarygodnosc;
}

// Dopasowanie semantyczne: średnia z 3 najbardziej podobnych opinii, z profilem AI (gdy jest) jako 30%.
export function dopasowanie(podobienstwaOpinii: number[], podobienstwoProfilu?: number) {
  const top = [...podobienstwaOpinii].sort((a, b) => b - a).slice(0, 3);
  const opinie = top.length ? top.reduce((s, x) => s + x, 0) / top.length : 0;
  if (podobienstwoProfilu == null) return opinie;
  return top.length ? 0.7 * opinie + 0.3 * podobienstwoProfilu : podobienstwoProfilu;
}

// StraznikTresci: cytat musi dosłownie występować w opinii (bez względu na wielkość liter, białe znaki i cudzysłowy).
const norm = (t: string) => t.toLowerCase().replace(/[„”"«»'’]/g, '').replace(/\s+/g, ' ').replace(/[.…\s]+$/, '').trim();
export const cytatIstnieje = (cytat: string, opinia: string) => norm(cytat).length >= 8 && norm(opinia).includes(norm(cytat));

// Podobieństwa kosinusowe kandydatów leżą blisko siebie (np. 0,5–0,6), więc przed ważeniem skalujemy je do 0–1 w obrębie listy.
export const normalizuj = (x: number[]) => {
  const [min, max] = [Math.min(...x), Math.max(...x)];
  return x.map((v) => (max > min ? (v - min) / (max - min) : 1));
};

export const pierwszeZdanie = (t: string) => t.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? t.slice(0, 160);
