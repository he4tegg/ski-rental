import { Body, Controller, Get, Module, Param, ParseIntPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { db } from '../db';
import { zaplanuj } from '../kolejka';
import { czyOplacone, stripe, utworzSesje, zwrocPlatnosc } from '../platnosci/platnosci';
import { powiadom } from '../powiadomienia/powiadomienia';
import { DataISO, Ja, Role, Uzytkownik, blad, waliduj } from '../wspolne';
import { cenaLekcji } from './cena';

export const SPECJALIZACJE = ['POCZATKUJACY', 'DZIECI', 'CARVING', 'FREERIDE', 'SNOWBOARD', 'SPORT'] as const;
const AKTYWNE = ['ZAREZERWOWANA', 'POTWIERDZONA'] as const;
const Godzina = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const dzienSql = (d: Date) => d.toISOString().slice(0, 10);

// Wolne terminy instruktorów: sloty dostępności co 30 min (czas lokalny Europe/Warsaw), w których mieści się lekcja i nie nachodzi na inną.
export async function wolneTerminy(ids: number[], od: Date, doDnia: Date, czas = 60) {
  if (!ids.length) return [];
  return db.$queryRaw<{ id_instruktora: number; start: Date }[]>`
    SELECT d.id_instruktora, s AS start
    FROM dostepnosc_instruktora d,
      generate_series((d.dzien + d.godz_od) AT TIME ZONE 'Europe/Warsaw', (d.dzien + d.godz_do) AT TIME ZONE 'Europe/Warsaw' - make_interval(mins => ${czas}::int), interval '30 minutes') s
    WHERE d.id_instruktora = ANY(${ids}::int[]) AND d.dzien BETWEEN ${dzienSql(od)}::date AND ${dzienSql(doDnia)}::date AND s > now()
      AND NOT EXISTS (
        SELECT 1 FROM lekcja l WHERE l.id_instruktora = d.id_instruktora AND l.status IN ('ZAREZERWOWANA', 'POTWIERDZONA')
          AND przedzial_lekcji(l.data_rozpoczecia, l.czas_trwania_min) && przedzial_lekcji(s, ${czas}::smallint))
    ORDER BY s`;
}

const profil = {
  uzytkownik: { select: { imie: true, nazwisko: true } },
  instruktor_specjalizacja: { select: { specjalizacja: true } },
} satisfies Prisma.instruktorInclude;
const doListy = <T extends { instruktor_specjalizacja: { specjalizacja: string }[] }>({ instruktor_specjalizacja, ...i }: T) => ({ ...i, specjalizacje: instruktor_specjalizacja.map((s) => s.specjalizacja) });

const ProfilInstruktora = z.object({
  bio: z.string().trim().max(3000).nullable().optional(),
  jezyki: z.array(z.string().regex(/^[a-z]{2}$/)).min(1).max(6).optional(),
  stopien_uprawnien: z.string().trim().max(80).nullable().optional(),
  specjalizacje: z.array(z.enum(SPECJALIZACJE)).max(SPECJALIZACJE.length).optional(),
});

@Controller('instruktorzy')
export class InstruktorzyController {
  // F-18: lista z filtrami (publiczna); administrator widzi też nieaktywnych.
  @Get()
  async lista(@Query() q: Record<string, string>, @Ja() ja?: Uzytkownik) {
    const lista = await db.instruktor.findMany({
      where: {
        ...(!(q.wszyscy === '1' && ja?.rola === 'ADMIN') && { aktywny: true, uzytkownik: { aktywny: true } }),
        ...(q.specjalizacja && { instruktor_specjalizacja: { some: { specjalizacja: q.specjalizacja } } }),
        ...(q.jezyk && { jezyki: { has: q.jezyk } }),
      },
      include: profil,
      orderBy: [{ srednia_ocena: 'desc' }, { liczba_opinii: 'desc' }],
    });
    return lista.map(doListy);
  }

  @Get('me')
  @Role('INSTRUKTOR')
  async ja(@Ja() ja: Uzytkownik) {
    return doListy(await this.instruktor(ja.id));
  }

  @Patch('me')
  @Role('INSTRUKTOR')
  async edytuj(@Ja() ja: Uzytkownik, @Body() body: unknown) {
    const { specjalizacje, ...d } = waliduj(ProfilInstruktora, body);
    await this.instruktor(ja.id);
    await db.instruktor.update({ where: { id_instruktora: ja.id }, data: d });
    if (specjalizacje)
      await db.$transaction([
        db.instruktor_specjalizacja.deleteMany({ where: { id_instruktora: ja.id } }),
        db.instruktor_specjalizacja.createMany({ data: specjalizacje.map((specjalizacja) => ({ id_instruktora: ja.id, specjalizacja })) }),
      ]);
    return this.ja(ja);
  }

  @Get('me/dostepnosc')
  @Role('INSTRUKTOR')
  async dostepnosc(@Ja() ja: Uzytkownik, @Query() q: Record<string, string>) {
    const { od, do: doDnia } = waliduj(z.object({ od: DataISO, do: DataISO }), q);
    return db.$queryRaw`
      SELECT id_dostepnosci, to_char(dzien, 'YYYY-MM-DD') AS dzien, to_char(godz_od, 'HH24:MI') AS od, to_char(godz_do, 'HH24:MI') AS "do"
      FROM dostepnosc_instruktora WHERE id_instruktora = ${ja.id} AND dzien BETWEEN ${dzienSql(od)}::date AND ${dzienSql(doDnia)}::date ORDER BY dzien, godz_od`;
  }

  // F-19: ustawia sloty dostępności jednego dnia (zastępuje poprzednie). Lekcje już zarezerwowane zostają.
  @Put('me/dostepnosc')
  @Role('INSTRUKTOR')
  async ustawDostepnosc(@Ja() ja: Uzytkownik, @Body() body: unknown) {
    const d = waliduj(z.object({ dzien: DataISO, sloty: z.array(z.object({ od: Godzina, do: Godzina }).refine((s) => s.do > s.od, 'Koniec musi być po początku')).max(10) }), body);
    await this.instruktor(ja.id);
    const dzien = dzienSql(d.dzien);
    await db.$transaction([
      db.$executeRaw`DELETE FROM dostepnosc_instruktora WHERE id_instruktora = ${ja.id} AND dzien = ${dzien}::date`,
      ...d.sloty.map((s) => db.$executeRaw`INSERT INTO dostepnosc_instruktora (id_instruktora, dzien, godz_od, godz_do) VALUES (${ja.id}, ${dzien}::date, ${s.od}::time, ${s.do}::time)`),
    ]);
    return this.dostepnosc(ja, { od: dzien, do: dzien });
  }

  @Get(':id')
  async jeden(@Param('id', ParseIntPipe) id: number) {
    const i = await db.instruktor.findUnique({ where: { id_instruktora: id }, include: { ...profil, profil_ai_instruktora: { select: { podsumowanie: true, cechy: true } } } });
    if (!i || !i.aktywny) throw blad(404, 'Nie ma takiego instruktora');
    return doListy(i);
  }

  @Get(':id/wolne-terminy')
  async wolne(@Param('id', ParseIntPipe) id: number, @Query() q: Record<string, string>) {
    const d = waliduj(z.object({ dzien: DataISO, dni: z.coerce.number().int().min(1).max(14).default(1), czas: z.coerce.number().pipe(z.union([z.literal(60), z.literal(90), z.literal(120), z.literal(180)])).default(60) }), q);
    const t = await wolneTerminy([id], d.dzien, new Date(d.dzien.getTime() + (d.dni - 1) * 864e5), d.czas);
    return t.map((x) => x.start);
  }

  private async instruktor(id: number) {
    const i = await db.instruktor.findUnique({ where: { id_instruktora: id }, include: profil });
    if (!i) throw blad(404, 'Konto nie ma profilu instruktora. Poproś administratora o jego utworzenie.');
    return i;
  }
}

@Controller('admin/instruktorzy')
@Role('ADMIN')
export class AdminInstruktorzyController {
  @Patch(':id')
  zmien(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    const d = waliduj(z.object({ stawka_godzinowa: z.number().positive().max(10_000).optional(), aktywny: z.boolean().optional() }), body);
    return db.instruktor.update({ where: { id_instruktora: id }, data: d });
  }
}

const NowaLekcja = z.object({
  idInstruktora: z.number().int(),
  start: z.iso.datetime({ offset: true }).transform((s) => new Date(s)),
  czasMin: z.union([z.literal(60), z.literal(90), z.literal(120), z.literal(180)]),
  poziom: z.enum(['POCZATKUJACY', 'SREDNIOZAAWANSOWANY', 'ZAAWANSOWANY']),
  liczbaUczestnikow: z.number().int().min(1).max(6).default(1),
  idRekomendacji: z.number().int().optional(),
});

const zLudzmi = {
  instruktor: { select: { uzytkownik: { select: { imie: true, nazwisko: true } } } },
  uzytkownik: { select: { imie: true, nazwisko: true, telefon: true, email: true } },
  opinia: { select: { id_opinii: true, ocena: true, status: true } },
  platnosc: { select: { status: true }, orderBy: { id_platnosci: 'desc' } },
} satisfies Prisma.lekcjaInclude;

@Controller('lekcje')
export class LekcjeController {
  // F-20: rezerwacja lekcji w wolnym slocie; podwójną rezerwację wyklucza też ograniczenie w bazie.
  @Post()
  @Role('KLIENT')
  async utworz(@Body() body: unknown, @Ja() ja: Uzytkownik) {
    const d = waliduj(NowaLekcja, body);
    const i = await db.instruktor.findUnique({ where: { id_instruktora: d.idInstruktora }, include: { uzytkownik: true } });
    if (!i || !i.aktywny) throw blad(404, 'Nie ma takiego instruktora');
    const wolne = await wolneTerminy([i.id_instruktora], new Date(d.start.getTime() - 864e5), new Date(d.start.getTime() + 864e5), d.czasMin); // ±1 dzień: data w UTC może różnić się od dnia w Polsce
    if (!wolne.some((w) => w.start.getTime() === d.start.getTime())) throw blad(409, 'Ten termin jest już zajęty albo poza grafikiem instruktora. Wybierz inny.');

    const cena = cenaLekcji(Number(i.stawka_godzinowa), d.czasMin, d.liczbaUczestnikow);
    const l = await db.lekcja.create({
      data: { id_instruktora: i.id_instruktora, id_klienta: ja.id, data_rozpoczecia: d.start, czas_trwania_min: d.czasMin, poziom: d.poziom, liczba_uczestnikow: d.liczbaUczestnikow, cena },
    });
    // F-47: rezerwacja z karty rekomendacji asystenta liczy się do konwersji.
    if (d.idRekomendacji) await db.rekomendacja.updateMany({ where: { id_rekomendacji: d.idRekomendacji, id_instruktora: i.id_instruktora, id_lekcji: null }, data: { id_lekcji: l.id_lekcji } });

    const klient = await db.uzytkownik.findUniqueOrThrow({ where: { id_uzytkownika: ja.id } });
    const platnosc = await utworzSesje({ odniesienie: { id_lekcji: l.id_lekcji }, kwota: cena, opis: `Lekcja z instruktorem ${i.uzytkownik.imie} (${d.czasMin} min)`, email: klient.email, powrot: '/lekcje' });
    // Bez płatności online instruktor dostaje powiadomienie od razu, z płatnością dopiero po webhooku Stripe.
    if (!platnosc) await powiadom(i.id_instruktora, 'NOWA_LEKCJA', { klient: klient.imie, start: d.start, czas: d.czasMin, uczestnicy: d.liczbaUczestnikow });
    return { ...l, platnoscUrl: platnosc };
  }

  // F-22 i historia klienta: instruktor widzi grafik od wczoraj i lekcje czekające na oznaczenie, klient swoje lekcje.
  @Get('moje')
  @Role('KLIENT', 'INSTRUKTOR')
  async moje(@Ja() ja: Uzytkownik) {
    if (ja.rola === 'INSTRUKTOR')
      return db.lekcja.findMany({
        where: { id_instruktora: ja.id, OR: [{ data_rozpoczecia: { gte: new Date(Date.now() - 864e5) } }, { status: 'POTWIERDZONA' }] }, // także starsze, jeszcze nieoznaczone
        include: zLudzmi,
        orderBy: { data_rozpoczecia: 'asc' },
      });
    return db.lekcja.findMany({ where: { id_klienta: ja.id }, include: zLudzmi, orderBy: { data_rozpoczecia: 'desc' } });
  }

  // F-21
  @Post(':id/potwierdzenie')
  @Role('INSTRUKTOR')
  async potwierdz(@Param('id', ParseIntPipe) id: number, @Ja() ja: Uzytkownik) {
    const l = await this.mojaJakoInstruktor(id, ja);
    if (l.status !== 'ZAREZERWOWANA') throw blad(409, 'Lekcja nie czeka na potwierdzenie');
    if (stripe && !(await czyOplacone({ id_lekcji: id }))) throw blad(409, 'Lekcja czeka jeszcze na płatność klienta');
    const w = await db.lekcja.update({ where: { id_lekcji: id }, data: { status: 'POTWIERDZONA' }, include: zLudzmi });
    const instruktor = w.instruktor.uzytkownik.imie;
    await powiadom(l.id_klienta, 'LEKCJA_POTWIERDZONA', { instruktor, start: l.data_rozpoczecia, czas: l.czas_trwania_min });
    // F-44: przypomnienie 24 h przed lekcją.
    const kiedy = new Date(l.data_rozpoczecia.getTime() - 864e5);
    if (kiedy > new Date()) await zaplanuj('przypomnienie-lekcji', { idLekcji: id }, kiedy, `przypomnienie-lekcji-${id}`);
    return w;
  }

  @Post(':id/odrzucenie')
  @Role('INSTRUKTOR')
  async odrzuc(@Param('id', ParseIntPipe) id: number, @Ja() ja: Uzytkownik) {
    const l = await this.mojaJakoInstruktor(id, ja);
    if (l.status !== 'ZAREZERWOWANA') throw blad(409, 'Lekcja nie czeka na decyzję');
    const w = await db.lekcja.update({ where: { id_lekcji: id }, data: { status: 'ANULOWANA' }, include: zLudzmi });
    const zwrot = await zwrocPlatnosc({ id_lekcji: id });
    await powiadom(l.id_klienta, 'LEKCJA_ODRZUCONA', { instruktor: w.instruktor.uzytkownik.imie, start: l.data_rozpoczecia, zwrot });
    return w;
  }

  // F-23: po zajęciach lekcja jest odbyta albo klient nie przyszedł; notatka o postępach widzi klient.
  @Post(':id/odbyta')
  @Role('INSTRUKTOR')
  async odbyta(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @Ja() ja: Uzytkownik) {
    const d = waliduj(z.object({ nieobecnosc: z.boolean().default(false), notatka: z.string().trim().max(3000).optional() }), body ?? {});
    const l = await this.mojaJakoInstruktor(id, ja);
    if (l.status !== 'POTWIERDZONA') throw blad(409, 'Oznaczyć można tylko potwierdzoną lekcję');
    if (l.data_rozpoczecia > new Date()) throw blad(409, 'Lekcja jeszcze się nie zaczęła');
    const w = await db.lekcja.update({ where: { id_lekcji: id }, data: { status: d.nieobecnosc ? 'NIEOBECNOSC' : 'ODBYTA', notatka_instruktora: d.notatka || null }, include: zLudzmi });
    if (!d.nieobecnosc) await powiadom(l.id_klienta, 'PROSBA_O_OPINIE', { instruktor: w.instruktor.uzytkownik.imie });
    return w;
  }

  // Anulowanie: klient zwrot dostaje ≥ 24 h przed lekcją, a gdy anuluje instruktor lub administrator, zawsze.
  @Post(':id/anuluj')
  @Role('KLIENT', 'INSTRUKTOR')
  async anuluj(@Param('id', ParseIntPipe) id: number, @Ja() ja: Uzytkownik) {
    const l = await db.lekcja.findUnique({ where: { id_lekcji: id } });
    const wolno = l && (ja.rola === 'ADMIN' || (ja.rola === 'KLIENT' ? l.id_klienta : l.id_instruktora) === ja.id);
    if (!l || !wolno) throw blad(404, 'Nie ma takiej lekcji');
    if (!(AKTYWNE as readonly string[]).includes(l.status)) throw blad(409, 'Tej lekcji nie można już anulować');
    const w = await db.lekcja.update({ where: { id_lekcji: id }, data: { status: 'ANULOWANA' }, include: zLudzmi });
    const zPrzedzialem = l.data_rozpoczecia.getTime() - Date.now() >= 864e5;
    const zwrot = ja.rola !== 'KLIENT' || zPrzedzialem ? await zwrocPlatnosc({ id_lekcji: id }) : null;
    if (ja.rola === 'KLIENT') await powiadom(l.id_instruktora, 'LEKCJA_ANULOWANA', { start: l.data_rozpoczecia, powod: 'anulowana przez klienta' });
    else await powiadom(l.id_klienta, 'LEKCJA_ANULOWANA', { start: l.data_rozpoczecia, powod: ja.rola === 'INSTRUKTOR' ? 'anulowana przez instruktora' : 'anulowana przez szkółkę', zwrot });
    return { ...w, zwrot };
  }

  private async mojaJakoInstruktor(id: number, ja: Uzytkownik) {
    const l = await db.lekcja.findUnique({ where: { id_lekcji: id } });
    if (!l || (ja.rola !== 'ADMIN' && l.id_instruktora !== ja.id)) throw blad(404, 'Nie ma takiej lekcji');
    return l;
  }
}

@Module({ controllers: [InstruktorzyController, AdminInstruktorzyController, LekcjeController] })
export class LekcjeModule {}
