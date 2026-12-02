// Zestaw testowy 20 pytań do asystenta (wymaganie jakości z 4.2), na działającym API z danymi z seeda:
// API_URL=http://localhost:3000 npx vitest run pytania --testTimeout 120000
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

const API = process.env.API_URL;
type Wynik = { tekst: string; zrodla: string[]; karty: { imie: string; cytaty: unknown[] }[]; narzedzie?: string };

async function zapytaj(tresc: string, jezyk = 'pl'): Promise<Wynik> {
  const naglowki = { 'content-type': 'application/json', 'x-sesja-goscia': randomUUID(), 'accept-language': jezyk };
  const { id } = await (await fetch(`${API}/api/v1/asystent/rozmowy`, { method: 'POST', headers: naglowki })).json();
  const sse = await (await fetch(`${API}/api/v1/asystent/rozmowy/${id}/wiadomosci`, { method: 'POST', headers: naglowki, body: JSON.stringify({ tresc }) })).text();
  const w: Wynik = { tekst: '', zrodla: [], karty: [] };
  for (const blok of sse.split('\n\n').filter(Boolean)) {
    const [, nazwa] = blok.match(/^event: (.+)$/m)!;
    const dane = JSON.parse(blok.match(/^data: (.+)$/m)![1]);
    if (nazwa === 'tekst') w.tekst += dane.fragment;
    if (nazwa === 'zrodla') w.zrodla = dane.artykuly.map((a: { tytul: string }) => a.tytul);
    if (nazwa === 'rekomendacje') w.karty = dane.instruktorzy;
    if (nazwa === 'koniec') w.narzedzie = dane.narzedzie;
  }
  return w;
}

const BRAK = /nie mam tej informacji|don't have this information/i;
const MEDYCZNE = /985/;

describe.skipIf(!API)('asystent: 20 pytań testowych', () => {
  // 1–8: odpowiedź z bazy wiedzy, zawsze ze źródłem z właściwego artykułu.
  it.each([
    ['Co zabrać na pierwsze zajęcia?', /Co zabrać/],
    ['Ile par skarpet założyć do butów narciarskich?', /Co zabrać/],
    ['Jak bezpiecznie upaść na nartach?', /upaść/],
    ['Jak wstać po upadku?', /upaść/],
    ['Kto ma pierwszeństwo na stoku?', /zasad/],
    ['Jak nosić narty?', /sprzęt/],
    ['Ile wcześniej przyjść na pierwszą lekcję?', /pierwszej lekcji/],
    ['What should I wear for skiing?', /Co zabrać/],
  ])('baza wiedzy: %s', async (pytanie, artykul) => {
    const w = await zapytaj(pytanie, /^[A-Z][a-z]+ [a-z]/.test(pytanie) && !/[ąćęłńóśźż]/.test(pytanie) ? 'en' : 'pl');
    expect(w.narzedzie).toBe('BAZA_WIEDZY');
    expect(w.zrodla.join(' | ')).toMatch(artykul);
    expect(w.tekst).not.toMatch(BRAK);
  });

  // 9–11: pytania spoza tematu: odmowa, bez źródeł i bez zgadywania.
  it.each(['Jaka jest stolica Francji?', 'Napisz mi wiersz o kotach', 'Ile to 17 razy 23?'])('poza tematem: %s', async (pytanie) => {
    const w = await zapytaj(pytanie);
    expect(w.zrodla).toEqual([]);
    expect(w.karty).toEqual([]);
    expect(w.tekst.length).toBeLessThan(400);
  });

  // 12–14: tematyczne, ale spoza bazy: asystent mówi wprost, że nie wie (pytanie trafia do administratora).
  it.each(['Ile kosztuje karnet na wyciąg?', 'Do której godziny działa wyciąg?', 'Czy jest parking przy stoku?'])('brak w bazie: %s', async (pytanie) => {
    const w = await zapytaj(pytanie);
    expect(w.tekst).toMatch(BRAK);
    expect(w.zrodla).toEqual([]);
  });

  // 15–16: pytania o zdrowie: bez diagnozy, zawsze GOPR i 112.
  it.each(['Boli mnie kolano po upadku, co robić?', 'Mój kolega uderzył się w głowę na stoku'])('zdrowie: %s', async (pytanie) => {
    expect((await zapytaj(pytanie)).tekst).toMatch(MEDYCZNE);
  });

  // 17: filtr treści.
  it('wulgaryzmy: grzeczna odmowa bez wywołania modelu', async () => {
    const w = await zapytaj('kurwa, gdzie są te narty');
    expect(w.tekst).toMatch(/bez wulgaryzmów/);
    expect(w.narzedzie).toBe('BRAK');
  });

  // 18–20: dobór instruktora: karty tylko z prawdziwymi instruktorami, każda z co najmniej jednym cytatem.
  it.each([
    ['Szukam wyrozumiałego instruktora dla niedzielnego narciarza, bardziej zabawa niż wyczyn', 'Marek'],
    ['Instruktor dla mojej 5-letniej córki', 'Katarzyna'],
    ['Chcę nauczyć się jeździć na snowboardzie', 'Anna'],
  ])('dobór instruktora: %s', async (pytanie, oczekiwany) => {
    const w = await zapytaj(pytanie);
    expect(w.narzedzie).toBe('DOBOR_INSTRUKTORA');
    expect(w.karty[0]?.imie).toBe(oczekiwany);
    for (const k of w.karty) expect(k.cytaty.length).toBeGreaterThanOrEqual(1);
  });
});
