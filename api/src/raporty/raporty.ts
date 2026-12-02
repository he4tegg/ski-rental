import { Controller, Get, Module, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { DataISO, Role, waliduj } from '../wspolne';

// F-45–F-47: raporty tylko do odczytu na tabelach innych modułów. Domyślnie bieżący miesiąc; ?format=csv eksportuje.
const Okres = z.object({ od: DataISO.optional(), do: DataISO.optional(), format: z.enum(['json', 'csv']).default('json') });
function okres(q: unknown) {
  const d = waliduj(Okres, q);
  const dzis = new Date();
  const od = d.od ?? new Date(Date.UTC(dzis.getUTCFullYear(), dzis.getUTCMonth(), 1));
  const doDnia = d.do ?? new Date(Date.UTC(dzis.getUTCFullYear(), dzis.getUTCMonth() + 1, 0));
  return { od: od.toISOString().slice(0, 10), do: doDnia.toISOString().slice(0, 10), csv: d.format === 'csv' };
}

const pole = (v: unknown) => {
  const s = v == null ? '' : v instanceof Date ? v.toISOString() : String(v);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
// CSV ze średnikiem (Excel w polskich ustawieniach), każda tabela raportu jako osobna sekcja.
export const doCsv = (sekcje: Record<string, Record<string, unknown>[]>) =>
  '﻿' +
  Object.entries(sekcje)
    .map(([nazwa, w]) => [nazwa, ...(w.length ? [Object.keys(w[0]).join(';'), ...w.map((r) => Object.values(r).map(pole).join(';'))] : ['brak danych'])].join('\n'))
    .join('\n\n');

const wyslij = (res: Response, csv: boolean, nazwa: string, wynik: Record<string, any>, sekcje: Record<string, Record<string, unknown>[]>) => {
  if (!csv) return res.json(wynik);
  res.setHeader('content-type', 'text/csv; charset=utf-8');
  res.setHeader('content-disposition', `attachment; filename="${nazwa}-${wynik.od}_${wynik.do}.csv"`);
  res.send(doCsv(sekcje));
};

@Controller('admin/raporty')
@Role('ADMIN')
export class RaportyController {
  @Get('oblozenie')
  async oblozenie(@Query() q: unknown, @Res() res: Response) {
    const o = okres(q);
    const sprzet = await db.$queryRaw<any[]>`
      SELECT k.nazwa AS kategoria, m.producent || ' ' || m.nazwa AS model,
        (SELECT count(*) FROM egzemplarz e WHERE e.id_modelu = m.id_modelu AND e.stan <> 'WYCOFANY')::int AS egzemplarze,
        COALESCE((SELECT sum(LEAST(r.data_do, ${o.do}::date) - GREATEST(r.data_od, ${o.od}::date) + 1)
          FROM pozycja_rezerwacji p JOIN rezerwacja_sprzetu r ON r.id_rezerwacji = p.id_rezerwacji
          WHERE p.id_modelu = m.id_modelu AND r.status IN ('OPLACONA', 'WYDANA', 'ZWROCONA', 'UTWORZONA')
            AND r.data_od <= ${o.do}::date AND r.data_do >= ${o.od}::date), 0)::int AS dni_wypozyczen
      FROM model_sprzetu m JOIN kategoria_sprzetu k ON k.id_kategorii = m.id_kategorii
      WHERE m.aktywny ORDER BY k.nazwa, model`;
    const dni = (Date.parse(o.do) - Date.parse(o.od)) / 864e5 + 1;
    const instruktorzy = await db.$queryRaw<any[]>`
      SELECT u.imie || ' ' || u.nazwisko AS instruktor,
        COALESCE((SELECT round(sum(extract(epoch FROM d.godz_do - d.godz_od)) / 3600, 1) FROM dostepnosc_instruktora d
          WHERE d.id_instruktora = i.id_instruktora AND d.dzien BETWEEN ${o.od}::date AND ${o.do}::date), 0)::float AS godziny_dostepne,
        COALESCE((SELECT round(sum(l.czas_trwania_min) / 60.0, 1) FROM lekcja l
          WHERE l.id_instruktora = i.id_instruktora AND l.status IN ('ZAREZERWOWANA', 'POTWIERDZONA', 'ODBYTA', 'NIEOBECNOSC')
            AND (l.data_rozpoczecia AT TIME ZONE 'Europe/Warsaw')::date BETWEEN ${o.od}::date AND ${o.do}::date), 0)::float AS godziny_lekcji
      FROM instruktor i JOIN uzytkownik u ON u.id_uzytkownika = i.id_instruktora WHERE i.aktywny ORDER BY instruktor`;
    const wynik = {
      od: o.od,
      do: o.do,
      sprzet: sprzet.map((m) => ({ ...m, oblozenie_proc: m.egzemplarze ? Math.round((1000 * m.dni_wypozyczen) / (m.egzemplarze * dni)) / 10 : 0 })),
      instruktorzy: instruktorzy.map((i) => ({ ...i, oblozenie_proc: i.godziny_dostepne ? Math.round((1000 * i.godziny_lekcji) / i.godziny_dostepne) / 10 : 0 })),
    };
    wyslij(res, o.csv, 'oblozenie', wynik, { Sprzęt: wynik.sprzet, Instruktorzy: wynik.instruktorzy });
  }

  // Przychody bez kaucji: wypożyczenie (ceny pozycji) i lekcje, w podziale na płatność online i na miejscu.
  @Get('przychody')
  async przychody(@Query() q: unknown, @Res() res: Response) {
    const o = okres(q);
    const wiersze = await db.$queryRaw<{ okres: string; zrodlo: string; platnosc: string; liczba: number; kwota: number }[]>`
      WITH pozycje AS (
        SELECT to_char(r.data_od, 'YYYY-MM') AS okres, 'sprzęt' AS zrodlo,
          CASE WHEN EXISTS (SELECT 1 FROM platnosc p WHERE p.id_rezerwacji = r.id_rezerwacji AND p.status = 'ZAKONCZONA') THEN 'online' ELSE 'na miejscu' END AS platnosc,
          (SELECT sum(cena) FROM pozycja_rezerwacji pr WHERE pr.id_rezerwacji = r.id_rezerwacji) AS kwota
        FROM rezerwacja_sprzetu r
        WHERE r.data_od BETWEEN ${o.od}::date AND ${o.do}::date
          AND (r.status IN ('WYDANA', 'ZWROCONA') OR (r.status = 'OPLACONA'))
        UNION ALL
        SELECT to_char(l.data_rozpoczecia AT TIME ZONE 'Europe/Warsaw', 'YYYY-MM'), 'lekcje',
          CASE WHEN EXISTS (SELECT 1 FROM platnosc p WHERE p.id_lekcji = l.id_lekcji AND p.status = 'ZAKONCZONA') THEN 'online' ELSE 'na miejscu' END,
          l.cena
        FROM lekcja l
        WHERE (l.data_rozpoczecia AT TIME ZONE 'Europe/Warsaw')::date BETWEEN ${o.od}::date AND ${o.do}::date
          AND (l.status IN ('ODBYTA', 'NIEOBECNOSC') OR EXISTS (SELECT 1 FROM platnosc p WHERE p.id_lekcji = l.id_lekcji AND p.status = 'ZAKONCZONA'))
      )
      SELECT okres, zrodlo, platnosc, count(*)::int AS liczba, COALESCE(sum(kwota), 0)::float AS kwota
      FROM pozycje GROUP BY okres, zrodlo, platnosc ORDER BY okres, zrodlo, platnosc`;
    const suma = (f: (w: (typeof wiersze)[number]) => boolean) => Math.round(wiersze.filter(f).reduce((s, w) => s + w.kwota, 0) * 100) / 100;
    const wynik = { od: o.od, do: o.do, wiersze, razem: { sprzet: suma((w) => w.zrodlo === 'sprzęt'), lekcje: suma((w) => w.zrodlo === 'lekcje'), wszystko: suma(() => true) } };
    wyslij(res, o.csv, 'przychody', wynik, { Przychody: wiersze });
  }

  @Get('asystent-ai')
  async asystent(@Query() q: unknown, @Res() res: Response) {
    const o = okres(q);
    const [odpowiedzi] = await db.$queryRaw<any[]>`
      SELECT count(*)::int AS odpowiedzi,
        count(*) FILTER (WHERE narzedzie = 'BAZA_WIEDZY')::int AS baza_wiedzy,
        count(*) FILTER (WHERE narzedzie = 'DOBOR_INSTRUKTORA')::int AS dobor_instruktora,
        count(*) FILTER (WHERE ocena_uzytkownika = 1)::int AS oceny_dobre,
        count(*) FILTER (WHERE ocena_uzytkownika = -1)::int AS oceny_zle,
        COALESCE(sum(liczba_tokenow), 0)::int AS tokeny
      FROM wiadomosc_czatu WHERE nadawca = 'ASYSTENT' AND data_utworzenia::date BETWEEN ${o.od}::date AND ${o.do}::date`;
    const [rek] = await db.$queryRaw<any[]>`
      SELECT count(*)::int AS rekomendacje, count(r.id_lekcji)::int AS zakonczone_rezerwacja
      FROM rekomendacja r JOIN wiadomosc_czatu w ON w.id_wiadomosci = r.id_wiadomosci
      WHERE w.data_utworzenia::date BETWEEN ${o.od}::date AND ${o.do}::date`;
    const pytania = await db.$queryRaw<{ pytanie: string; liczba: number }[]>`
      SELECT min(tresc) AS pytanie, count(*)::int AS liczba FROM pytanie_bez_odpowiedzi
      WHERE data_utworzenia::date BETWEEN ${o.od}::date AND ${o.do}::date
      GROUP BY lower(trim(tresc)) ORDER BY liczba DESC, pytanie LIMIT 10`;
    const ocenione = odpowiedzi.oceny_dobre + odpowiedzi.oceny_zle;
    const wynik = {
      od: o.od,
      do: o.do,
      ...odpowiedzi,
      odsetek_dobrych_ocen: ocenione ? Math.round((1000 * odpowiedzi.oceny_dobre) / ocenione) / 10 : null,
      ...rek,
      konwersja_proc: rek.rekomendacje ? Math.round((1000 * rek.zakonczone_rezerwacja) / rek.rekomendacje) / 10 : null,
      pytania_bez_odpowiedzi: pytania,
    };
    const { pytania_bez_odpowiedzi, ...podsumowanie } = wynik;
    wyslij(res, o.csv, 'asystent-ai', wynik, { Podsumowanie: [podsumowanie], 'Najczęstsze pytania bez odpowiedzi': pytania_bez_odpowiedzi });
  }
}

@Module({ controllers: [RaportyController] })
export class RaportyModule {}
