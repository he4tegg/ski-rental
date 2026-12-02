import { Body, Controller, Get, Module, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { db } from '../db';
import { kolejki } from '../kolejka';
import { powiadom } from '../powiadomienia/powiadomienia';
import { Ja, Role, Uzytkownik, blad, stronicuj, waliduj } from '../wspolne';

// F-27: średnia i liczba opinii liczone z opublikowanych opinii, po każdej zmianie statusu.
export async function przeliczOcene(idInstruktora: number) {
  await db.$executeRaw`
    UPDATE instruktor SET
      srednia_ocena = COALESCE((SELECT round(avg(ocena), 2) FROM opinia WHERE id_instruktora = ${idInstruktora} AND status = 'OPUBLIKOWANA'), 0),
      liczba_opinii = (SELECT count(*) FROM opinia WHERE id_instruktora = ${idInstruktora} AND status = 'OPUBLIKOWANA')
    WHERE id_instruktora = ${idInstruktora}`;
}

// Autor opinii widoczny publicznie tylko jako imię i inicjał nazwiska.
const autor = { uzytkownik: { select: { imie: true, nazwisko: true } } } as const;
const podpisz = <T extends { uzytkownik: { imie: string; nazwisko: string } }>({ uzytkownik, ...o }: T) => ({ ...o, autor: `${uzytkownik.imie} ${uzytkownik.nazwisko.charAt(0)}.` });

@Controller()
export class OpinieController {
  // Przed instruktorzy/:id/opinie, żeby „me” nie trafiło do parametru :id.
  @Get('instruktorzy/me/opinie')
  @Role('INSTRUKTOR')
  async oMnie(@Ja() ja: Uzytkownik) {
    return (await db.opinia.findMany({ where: { id_instruktora: ja.id, status: 'OPUBLIKOWANA' }, include: autor, orderBy: { data_utworzenia: 'desc' } })).map(podpisz);
  }

  @Get('instruktorzy/:id/opinie')
  async opublikowane(@Param('id', ParseIntPipe) id: number, @Query() q: Record<string, string>) {
    const s = stronicuj(q);
    const where = { id_instruktora: id, status: 'OPUBLIKOWANA' as const };
    const [dane, lacznie] = await Promise.all([
      db.opinia.findMany({ where, include: autor, orderBy: { data_utworzenia: 'desc' }, skip: s.skip, take: s.take }),
      db.opinia.count({ where }),
    ]);
    return { dane: dane.map(podpisz), strona: s.strona, rozmiar: s.rozmiar, lacznie };
  }

  // F-24: tylko klient, który odbył lekcję, i tylko raz (UNIQUE na id_lekcji w bazie).
  @Post('lekcje/:id/opinia')
  @Role('KLIENT')
  async wystaw(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @Ja() ja: Uzytkownik) {
    const d = waliduj(z.object({ ocena: z.number().int().min(1).max(5), tresc: z.string().trim().min(20, 'Opinia musi mieć co najmniej 20 znaków').max(2000) }), body);
    const l = await db.lekcja.findUnique({ where: { id_lekcji: id }, include: { opinia: true } });
    if (!l || l.id_klienta !== ja.id) throw blad(404, 'Nie ma takiej lekcji');
    if (l.status !== 'ODBYTA') throw blad(409, 'Opinię można wystawić dopiero po odbytej lekcji');
    if (l.opinia) throw blad(409, 'Opinia do tej lekcji już istnieje');
    return db.opinia.create({ data: { id_lekcji: id, id_klienta: ja.id, id_instruktora: l.id_instruktora, ocena: d.ocena, tresc: d.tresc } });
  }

  // F-26: instruktor odpowiada na opinię o sobie; samej opinii nie może zmienić.
  @Post('opinie/:id/odpowiedz')
  @Role('INSTRUKTOR')
  async odpowiedz(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @Ja() ja: Uzytkownik) {
    const { tresc } = waliduj(z.object({ tresc: z.string().trim().min(2).max(2000) }), body);
    const o = await db.opinia.findUnique({ where: { id_opinii: id } });
    if (!o || o.id_instruktora !== ja.id || o.status !== 'OPUBLIKOWANA') throw blad(404, 'Nie ma takiej opinii');
    return db.opinia.update({ where: { id_opinii: id }, data: { odpowiedz_instruktora: tresc } });
  }

  @Get('admin/opinie')
  @Role('ADMIN')
  async kolejka(@Query() q: Record<string, string>) {
    const s = stronicuj(q);
    const where = { status: (q.status as any) ?? 'OCZEKUJE' };
    const [dane, lacznie] = await Promise.all([
      db.opinia.findMany({
        where,
        include: { uzytkownik: { select: { imie: true, nazwisko: true, email: true } }, instruktor: { select: { uzytkownik: { select: { imie: true, nazwisko: true } } } } },
        orderBy: { data_utworzenia: 'desc' },
        skip: s.skip,
        take: s.take,
      }),
      db.opinia.count({ where }),
    ]);
    return { dane, strona: s.strona, rozmiar: s.rozmiar, lacznie };
  }

  // F-25: publikacja albo ukrycie z powodem; publikacja przelicza średnią i odświeża dane do doboru instruktora (F-38).
  @Patch('admin/opinie/:id/status')
  @Role('ADMIN')
  async moderuj(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    const d = waliduj(
      z.discriminatedUnion('status', [
        z.object({ status: z.literal('OPUBLIKOWANA') }),
        z.object({ status: z.literal('UKRYTA'), powod: z.string().trim().min(3, 'Podaj powód ukrycia').max(255) }),
      ]),
      body,
    );
    const przed = await db.opinia.findUniqueOrThrow({ where: { id_opinii: id } });
    const o = await db.opinia.update({ where: { id_opinii: id }, data: { status: d.status, powod_ukrycia: d.status === 'UKRYTA' ? d.powod : null } });
    await przeliczOcene(o.id_instruktora);
    await kolejki.indeksowanie.add('opinia', { idOpinii: id }); // osadzenie (albo jego usunięcie) i nowy profil AI instruktora
    if (d.status === 'OPUBLIKOWANA' && przed.status !== 'OPUBLIKOWANA') await powiadom(o.id_instruktora, 'NOWA_OPINIA', { ocena: o.ocena });
    return o;
  }
}

@Module({ controllers: [OpinieController] })
export class OpinieModule {}
