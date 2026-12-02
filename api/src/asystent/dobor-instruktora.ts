import { db } from '../db';
import { SPECJALIZACJE, wolneTerminy } from '../lekcje/lekcje';
import { DostawcaLLM, embeddingi, wektor, wybierzLLM } from './dostawcy';
import { NOWY_PONIZEJ, cytatIstnieje, dopasowanie, normalizuj, pierwszeZdanie, wynikRankingu } from './ranking';

// F-35: kryteria wyodrębnia model językowy jako wejście narzędzia dobor_instruktora.
export type Kryteria = {
  opis: string;
  jezyk: string | null;
  specjalizacja: (typeof SPECJALIZACJE)[number] | null;
  dzien: string | null;
  stawkaMax: number | null;
};

export const SCHEMAT_KRYTERIOW = {
  type: 'object',
  properties: {
    opis: { type: 'string', description: 'Czego klient szuka u instruktora: cechy, cel (zabawa czy sport), poziom, dla kogo. Własnymi słowami klienta, po polsku.' },
    jezyk: { type: ['string', 'null'], description: 'Kod języka, w którym ma mówić instruktor (np. "en", "de"), jeśli klient go wymaga; inaczej null' },
    specjalizacja: { anyOf: [{ type: 'string', enum: [...SPECJALIZACJE] }, { type: 'null' }], description: 'DZIECI gdy lekcja dla dziecka, SNOWBOARD dla deski, SPORT/CARVING/FREERIDE gdy klient o to prosi, POCZATKUJACY dla pierwszych lekcji; inaczej null' },
    dzien: { type: ['string', 'null'], description: 'Dzień lekcji w formacie RRRR-MM-DD, jeśli klient go podał; inaczej null' },
    stawkaMax: { type: ['number', 'null'], description: 'Maksymalna stawka za godzinę w zł, jeśli klient podał budżet; inaczej null' },
  },
  required: ['opis', 'jezyk', 'specjalizacja', 'dzien', 'stawkaMax'],
  additionalProperties: false,
};

export type Karta = {
  id: number;
  imie: string;
  pozycja: number;
  wynik: number;
  sredniaOcena: number;
  liczbaOpinii: number;
  nowy: boolean;
  jezyki: string[];
  stawka: number;
  uzasadnienie: string;
  cytaty: { idOpinii: number; tekst: string; tlumaczenie?: string | null }[];
  wolneTerminy: Date[];
};

type Opinia = { id_opinii: number; id_instruktora: number; tresc: string; podobienstwo: number };

const llm = wybierzLLM();
const dzienPl = (d: Date) => new Date(d.toLocaleString('en-US', { timeZone: 'Europe/Warsaw' }));

// Kroki 2–6 z rozdziału 5.3. Do modelu trafiają tylko 3 najlepsze osoby z treścią opinii, nigdy imiona autorów opinii.
export async function dobierzInstruktorow(k: Kryteria, jezykOdpowiedzi: 'pl' | 'en'): Promise<{ karty: Karta[]; tokeny: number }> {
  // Filtr twardy (SQL).
  let kandydaci = await db.instruktor.findMany({
    where: {
      aktywny: true,
      uzytkownik: { aktywny: true },
      ...(k.jezyk && { jezyki: { has: k.jezyk.toLowerCase() } }),
      ...(k.specjalizacja && { instruktor_specjalizacja: { some: { specjalizacja: k.specjalizacja } } }),
      ...(k.stawkaMax && { stawka_godzinowa: { lte: k.stawkaMax } }),
    },
    include: { uzytkownik: { select: { imie: true } } },
  });
  const jutro = new Date(Date.now() + 864e5);
  const dzien = k.dzien && /^\d{4}-\d{2}-\d{2}$/.test(k.dzien) && new Date(k.dzien) >= new Date(new Date().toISOString().slice(0, 10)) ? new Date(k.dzien) : null;
  const od = dzien ?? jutro;
  const terminy = await wolneTerminy(kandydaci.map((i) => i.id_instruktora), od, new Date(od.getTime() + (dzien ? 0 : 6) * 864e5));
  if (dzien) kandydaci = kandydaci.filter((i) => terminy.some((t) => t.id_instruktora === i.id_instruktora));
  if (!kandydaci.length) return { karty: [], tokeny: 0 };
  const ids = kandydaci.map((i) => i.id_instruktora);

  // Dopasowanie semantyczne (pgvector, podobieństwo kosinusowe) do opinii i profili AI.
  const [v] = await embeddingi.osadz([k.opis]);
  const [opinie, profile] = await Promise.all([
    db.$queryRaw<Opinia[]>`
      SELECT o.id_opinii, o.id_instruktora, o.tresc, 1 - (s.wektor <=> ${wektor(v)}::vector) AS podobienstwo
      FROM osadzenie_opinii s JOIN opinia o ON o.id_opinii = s.id_opinii
      WHERE o.status = 'OPUBLIKOWANA' AND o.id_instruktora = ANY(${ids}::int[])`,
    db.$queryRaw<{ id_instruktora: number; podobienstwo: number }[]>`
      SELECT id_instruktora, 1 - (wektor <=> ${wektor(v)}::vector) AS podobienstwo FROM profil_ai_instruktora WHERE id_instruktora = ANY(${ids}::int[])`,
  ]);
  const maxOpinii = Math.max(...kandydaci.map((i) => i.liczba_opinii));
  const wstepne = kandydaci.map((i) => {
    const jego = opinie.filter((o) => o.id_instruktora === i.id_instruktora).sort((a, b) => b.podobienstwo - a.podobienstwo);
    return { i, opinie: jego.slice(0, 3), dop: dopasowanie(jego.map((o) => o.podobienstwo), profile.find((p) => p.id_instruktora === i.id_instruktora)?.podobienstwo) };
  });
  const dopNorm = normalizuj(wstepne.map((w) => w.dop));
  const ranking = wstepne
    .map((w, n) => ({ ...w, wynik: wynikRankingu({ dopasowanie: dopNorm[n], srednia: Number(w.i.srednia_ocena), liczbaOpinii: w.i.liczba_opinii }, maxOpinii) }))
    .sort((a, b) => b.wynik - a.wynik)
    .slice(0, 3);

  // Uzasadnienie od modelu, potem kontrola: tylko kandydaci z listy i tylko cytaty, które naprawdę są w opiniach.
  const { uzasadnienia, tokeny } = await uzasadnij(llm, k.opis, ranking, jezykOdpowiedzi);
  const karty = ranking.map(({ i, opinie: op, wynik }, n): Karta => {
    const u = uzasadnienia.find((x) => x.id === i.id_instruktora);
    let cytaty = (u?.cytaty ?? []).filter((c) => {
      const o = op.find((x) => x.id_opinii === c.idOpinii);
      return o && cytatIstnieje(c.tekst, o.tresc);
    });
    if (!cytaty.length && op[0]) cytaty = [{ idOpinii: op[0].id_opinii, tekst: pierwszeZdanie(op[0].tresc), tlumaczenie: null }];
    return {
      id: i.id_instruktora,
      imie: i.uzytkownik.imie,
      pozycja: n + 1,
      wynik: Math.round(wynik * 1000) / 1000,
      sredniaOcena: Number(i.srednia_ocena),
      liczbaOpinii: i.liczba_opinii,
      nowy: i.liczba_opinii < NOWY_PONIZEJ,
      jezyki: i.jezyki,
      stawka: Number(i.stawka_godzinowa),
      uzasadnienie: u?.uzasadnienie ?? (jezykOdpowiedzi === 'en' ? 'Reviews that best match your description:' : 'Opinie kursantów najbliższe Twojemu opisowi:'),
      cytaty: cytaty.slice(0, 2),
      wolneTerminy: terminy.filter((t) => t.id_instruktora === i.id_instruktora && (!dzien || dzienPl(t.start).getDate() === dzienPl(dzien).getDate())).slice(0, 4).map((t) => t.start),
    };
  });
  return { karty, tokeny };
}

type Uzasadnienie = { id: number; uzasadnienie: string; cytaty: { idOpinii: number; tekst: string; tlumaczenie: string | null }[] };

async function uzasadnij(model: DostawcaLLM | null, opis: string, ranking: { i: { id_instruktora: number; uzytkownik: { imie: string } }; opinie: Opinia[] }[], jezyk: 'pl' | 'en') {
  if (!model) return { uzasadnienia: [] as Uzasadnienie[], tokeny: 0 };
  const dane = ranking.map(({ i, opinie }) => ({ id: i.id_instruktora, imie: i.uzytkownik.imie, opinie: opinie.map((o) => ({ idOpinii: o.id_opinii, tekst: o.tresc })) }));
  try {
    const { dane: w, tokeny } = await model.json<{ instruktorzy: Uzasadnienie[] }>(
      `Piszesz krótkie uzasadnienia rekomendacji instruktorów narciarstwa. Dla każdego instruktora z listy napisz jedno-dwa zdania ${jezyk === 'en' ? 'po angielsku' : 'po polsku'}, dlaczego pasuje do opisu klienta, opierając się wyłącznie na podanych opiniach (np. „trzech kursantów pisze, że…”). Dodaj 1–2 cytaty skopiowane DOSŁOWNIE z opinii (fragment, bez zmian ani jednej litery) z ich idOpinii.${jezyk === 'en' ? ' Opinie są po polsku: w polu tlumaczenie podaj angielskie tłumaczenie cytatu.' : ' Pole tlumaczenie ustaw na null.'} Nie oceniaj osób spoza listy.`,
      JSON.stringify({ opisKlienta: opis, instruktorzy: dane }),
      {
        type: 'object',
        properties: {
          instruktorzy: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'integer' },
                uzasadnienie: { type: 'string' },
                cytaty: { type: 'array', items: { type: 'object', properties: { idOpinii: { type: 'integer' }, tekst: { type: 'string' }, tlumaczenie: { type: ['string', 'null'] } }, required: ['idOpinii', 'tekst', 'tlumaczenie'], additionalProperties: false } },
              },
              required: ['id', 'uzasadnienie', 'cytaty'],
              additionalProperties: false,
            },
          },
        },
        required: ['instruktorzy'],
        additionalProperties: false,
      },
    );
    return { uzasadnienia: (w?.instruktorzy ?? []).filter((u) => dane.some((d) => d.id === u.id)), tokeny };
  } catch (e) {
    console.error('Uzasadnienie rekomendacji niedostępne:', (e as Error).message);
    return { uzasadnienia: [] as Uzasadnienie[], tokeny: 0 };
  }
}

// Osadzenie opublikowanej opinii (albo usunięcie po ukryciu). Zwraca id instruktora do odświeżenia profilu.
export async function osadzOpinie(idOpinii: number) {
  const o = await db.opinia.findUnique({ where: { id_opinii: idOpinii } });
  if (!o) return null;
  if (o.status !== 'OPUBLIKOWANA') {
    await db.$executeRaw`DELETE FROM osadzenie_opinii WHERE id_opinii = ${idOpinii}`;
    return o.id_instruktora;
  }
  const [v] = await embeddingi.osadz([o.tresc]);
  await db.$executeRaw`
    INSERT INTO osadzenie_opinii (id_opinii, wektor, model) VALUES (${idOpinii}, ${wektor(v)}::vector, ${embeddingi.model})
    ON CONFLICT (id_opinii) DO UPDATE SET wektor = EXCLUDED.wektor, model = EXCLUDED.model, data_utworzenia = now()`;
  return o.id_instruktora;
}

// F-38: profil AI instruktora (podsumowanie opinii i cechy) z opublikowanych opinii, bez danych autorów.
export async function odswiezProfilAI(idInstruktora: number) {
  const opinie = await db.opinia.findMany({ where: { id_instruktora: idInstruktora, status: 'OPUBLIKOWANA' }, select: { ocena: true, tresc: true }, orderBy: { data_utworzenia: 'desc' }, take: 50 });
  if (!opinie.length) return db.$executeRaw`DELETE FROM profil_ai_instruktora WHERE id_instruktora = ${idInstruktora}`;
  let podsumowanie = '';
  let cechy: string[] = [];
  if (llm) {
    const { dane } = await llm
      .json<{ podsumowanie: string; cechy: string[] }>(
        'Na podstawie opinii kursantów o instruktorze narciarstwa napisz po polsku podsumowanie w 2–3 zdaniach (jak uczy, dla kogo pasuje) i 3–6 krótkich cech (np. „cierpliwy”, „dobry z dziećmi”). Opieraj się tylko na opiniach.',
        opinie.map((o) => `(${o.ocena}/5) ${o.tresc}`).join('\n'),
        { type: 'object', properties: { podsumowanie: { type: 'string' }, cechy: { type: 'array', items: { type: 'string' } } }, required: ['podsumowanie', 'cechy'], additionalProperties: false },
      )
      .catch((e) => (console.error('Profil AI bez modelu:', e.message), { dane: null }));
    if (dane) ({ podsumowanie, cechy } = dane);
  }
  // Bez modelu: wektor profilu z samych opinii, a podsumowanie pozostaje puste (UI go wtedy nie pokazuje).
  const doOsadzenia = podsumowanie ? `${podsumowanie} ${cechy.join(', ')}` : opinie.map((o) => o.tresc).join(' ').slice(0, 4000);
  const [v] = await embeddingi.osadz([doOsadzenia]);
  await db.$executeRaw`
    INSERT INTO profil_ai_instruktora (id_instruktora, podsumowanie, cechy, wektor, liczba_opinii_ujetych)
    VALUES (${idInstruktora}, ${podsumowanie}, ${JSON.stringify(cechy)}::jsonb, ${wektor(v)}::vector, ${opinie.length})
    ON CONFLICT (id_instruktora) DO UPDATE SET podsumowanie = EXCLUDED.podsumowanie, cechy = EXCLUDED.cechy, wektor = EXCLUDED.wektor,
      liczba_opinii_ujetych = EXCLUDED.liczba_opinii_ujetych, data_aktualizacji = now()`;
}
