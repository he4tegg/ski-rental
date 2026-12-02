import { describe, expect, it } from 'vitest';
import { cytatIstnieje, dopasowanie, normalizuj, pierwszeZdanie, wynikRankingu } from './ranking';

describe('ranking doboru instruktora', () => {
  it('lepsze dopasowanie wygrywa przy tej samej ocenie i liczbie opinii', () => {
    const a = wynikRankingu({ dopasowanie: 0.7, srednia: 4.5, liczbaOpinii: 10 }, 10);
    const b = wynikRankingu({ dopasowanie: 0.5, srednia: 4.5, liczbaOpinii: 10 }, 10);
    expect(a).toBeGreaterThan(b);
  });

  it('wynik mieści się w 0–1, a nowy instruktor bez opinii ma tylko składnik dopasowania', () => {
    expect(wynikRankingu({ dopasowanie: 1, srednia: 5, liczbaOpinii: 10 }, 10)).toBeCloseTo(1);
    expect(wynikRankingu({ dopasowanie: 0.5, srednia: 0, liczbaOpinii: 0 }, 10)).toBeCloseTo(0.3);
  });

  it('dopasowanie to średnia 3 najlepszych opinii, profil AI waży 30%', () => {
    expect(dopasowanie([0.9, 0.1, 0.8, 0.7])).toBeCloseTo(0.8);
    expect(dopasowanie([0.8, 0.8, 0.8], 0.5)).toBeCloseTo(0.71);
    expect(dopasowanie([], 0.4)).toBe(0.4);
  });

  it('normalizacja rozciąga bliskie podobieństwa do 0–1', () => {
    expect(normalizuj([0.5, 0.6, 0.55]).map((x) => Math.round(x * 100) / 100)).toEqual([0, 1, 0.5]);
    expect(normalizuj([0.5])).toEqual([1]);
  });
});

describe('kontrola cytatów', () => {
  const opinia = 'Marek jest bardzo cierpliwy. Zero presji, dużo śmiechu, a i tak się nauczyłem!';
  it('akceptuje cytat dosłowny mimo innej wielkości liter, cudzysłowów i wielokropka', () => {
    expect(cytatIstnieje('„zero presji, dużo śmiechu…”', opinia)).toBe(true);
  });
  it('odrzuca cytat zmyślony albo przeredagowany', () => {
    expect(cytatIstnieje('zero stresu i dużo śmiechu', opinia)).toBe(false);
    expect(cytatIstnieje('ok', opinia)).toBe(false);
  });
  it('pierwsze zdanie opinii jako cytat zapasowy', () => {
    expect(pierwszeZdanie(opinia)).toBe('Marek jest bardzo cierpliwy.');
  });
});
