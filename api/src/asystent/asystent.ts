import { Body, Controller, Get, Headers, Module, Param, ParseIntPipe, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { tokenyLLM } from '../telemetria';
import { Fragment, fragmentyOpublikowane } from '../baza-wiedzy/indeksowanie';
import { Ja, Uzytkownik, blad, waliduj } from '../wspolne';
import { Karta, Kryteria, SCHEMAT_KRYTERIOW, dobierzInstruktorow } from './dobor-instruktora';
import { DostawcaLLM, NarzedzieLLM, WiadomoscLLM, wybierzLLM } from './dostawcy';
import { BRAK_INSTRUKTOROW, BRAK_W_BAZIE, LIMIT_DZIENNY, ODMOWA_WULGARNA, OSTRZEZENIE_MEDYCZNE, czyWulgarne, czyZdrowotne } from './straznik';

const PROG = Number(process.env.PROG_PODOBIENSTWA ?? 0.5);
const HISTORIA = 10;
export type Jezyk = 'pl' | 'en';

const SYSTEM = `Jesteś asystentem wypożyczalni sprzętu i szkółki narciarskiej. Pomagasz głównie osobom początkującym. Masz dwa narzędzia:
- baza_wiedzy: na każde pytanie o narciarstwo, sprzęt, przygotowanie do zajęć, bezpieczeństwo, zasady na stoku albo działanie wypożyczalni najpierw je wywołaj. Odpowiadaj wyłącznie na podstawie zwróconych fragmentów: prostym językiem, krótko, i wymień tytuły artykułów, z których korzystasz. Nie dodawaj wiedzy spoza fragmentów. Jeśli fragmenty nie odpowiadają na pytanie, wywołaj brak_odpowiedzi i nic więcej nie pisz.
- dobor_instruktora: gdy ktoś szuka instruktora lub lekcji. Przy doprecyzowaniu (np. „a ktoś mówiący po angielsku?”) wywołaj je ponownie z wcześniejszym opisem i nowym warunkiem. Karty z propozycjami użytkownik widzi pod Twoją odpowiedzią, więc napisz tylko jedno-dwa zdania wstępu i nie powtarzaj kart; nie polecaj nikogo spoza wyniku narzędzia.
Odpowiadaj w języku, w którym napisano ostatnie pytanie (polski lub angielski); tytuły artykułów zostaw po polsku.
Jeśli pytanie nie dotyczy narciarstwa, szkółki ani wypożyczalni, grzecznie odmów jednym zdaniem.
Nie stawiasz diagnoz medycznych.`;

const NARZEDZIA: NarzedzieLLM[] = [
  {
    name: 'baza_wiedzy',
    description: 'Wyszukuje fragmenty zatwierdzonych artykułów bazy wiedzy szkółki narciarskiej (artykuły są po polsku). Zwraca fragmenty z tytułami artykułów.',
    input_schema: { type: 'object', properties: { pytanie: { type: 'string', description: 'Pytanie użytkownika w jednym zdaniu, po polsku' } }, required: ['pytanie'], additionalProperties: false },
    strict: true,
  },
  {
    name: 'brak_odpowiedzi',
    description: 'Wywołaj, gdy fragmenty z bazy wiedzy nie odpowiadają na pytanie. System poinformuje użytkownika i przekaże pytanie administratorowi.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
    strict: true,
  },
  {
    name: 'dobor_instruktora',
    description: 'Dobiera 3 instruktorów na podstawie opisu klienta, opinii kursantów i dostępności. Zwraca listę wybranych instruktorów z uzasadnieniem; użytkownik widzi ich karty.',
    input_schema: SCHEMAT_KRYTERIOW as NarzedzieLLM['input_schema'],
    strict: true,
  },
];

type Zdarzenie = (nazwa: 'tekst' | 'zrodla' | 'rekomendacje' | 'koniec' | 'blad', dane: unknown) => void;

export class AsystentAIService {
  constructor(private llm: DostawcaLLM | null) {}

  // Prowadzi jedną turę rozmowy i strumieniuje odpowiedź; zapisuje wiadomości, rekomendacje i pytania bez odpowiedzi.
  async odpowiedz(idRozmowy: number, tresc: string, jezyk: Jezyk, emit: Zdarzenie) {
    const pytanie = await db.wiadomosc_czatu.create({ data: { id_rozmowy: idRozmowy, nadawca: 'UZYTKOWNIK', tresc } });
    let tekst = '';
    const pisz = (t: string) => {
      tekst += t;
      emit('tekst', { fragment: t });
    };
    let narzedzie = 'BRAK' as 'BAZA_WIEDZY' | 'DOBOR_INSTRUKTORA' | 'BRAK';
    let zrodla: Fragment[] = [];
    let karty: Karta[] = [];
    let bezOdpowiedzi = false as boolean;
    let tokeny = 0;

    const wyszukaj = async (q: string) => {
      if (narzedzie === 'BRAK') narzedzie = 'BAZA_WIEDZY';
      const f = (await fragmentyOpublikowane(q)).filter((x) => x.podobienstwo >= PROG);
      if (!f.length) bezOdpowiedzi = true;
      zrodla = f;
      return f;
    };
    const dobierz = async (k: Kryteria) => {
      narzedzie = 'DOBOR_INSTRUKTORA';
      const w = await dobierzInstruktorow(k, jezyk);
      tokeny += w.tokeny;
      karty = w.karty;
      return w.karty;
    };

    if (czyWulgarne(tresc)) {
      pisz(ODMOWA_WULGARNA[jezyk]);
    } else {
      let gotowe = false;
      if (this.llm) {
        try {
          const brak = () => ((bezOdpowiedzi = true), (zrodla = []));
          tokeny += await this.zModelem(idRozmowy, wyszukaj, dobierz, brak, pisz);
          gotowe = true;
        } catch (e) {
          console.error('LLM niedostępny:', (e as Error).message);
          pisz(tekst ? '\n\n' : jezyk === 'en' ? 'The language model is temporarily unavailable, here is what I found.\n\n' : 'Model językowy jest chwilowo niedostępny, pokazuję, co znalazłem.\n\n');
        }
      }
      if (!gotowe) {
        // Bez modelu: prośba o instruktora idzie do doboru, reszta to dosłowne fragmenty najlepiej pasujących artykułów.
        if (/instrukt|instructor|lekcj|lesson/i.test(tresc)) {
          if (!(await dobierz({ opis: tresc, jezyk: null, specjalizacja: null, dzien: null, stawkaMax: null })).length) pisz(BRAK_INSTRUKTOROW[jezyk]);
        } else {
          const f = await wyszukaj(tresc);
          const poArtykule = f.filter((x, i) => f.findIndex((y) => y.id_artykulu === x.id_artykulu) === i).slice(0, 2);
          zrodla = poArtykule;
          if (poArtykule.length) pisz(poArtykule.map((x) => `**${x.tytul}**: ${x.tresc}`).join('\n\n'));
        }
      }
      if (bezOdpowiedzi && narzedzie === 'BAZA_WIEDZY') pisz((tekst ? '\n\n' : '') + BRAK_W_BAZIE[jezyk]);
      if (czyZdrowotne(tresc)) pisz(OSTRZEZENIE_MEDYCZNE[jezyk]);
    }

    const artykuly = [...new Map(zrodla.map((f) => [f.id_artykulu, { id: f.id_artykulu, tytul: f.tytul }])).values()];
    if (artykuly.length && narzedzie === 'BAZA_WIEDZY') emit('zrodla', { artykuly });
    const odp = await db.wiadomosc_czatu.create({
      data: {
        id_rozmowy: idRozmowy,
        nadawca: 'ASYSTENT',
        tresc: tekst,
        narzedzie,
        zrodla: artykuly.length ? { artykuly, fragmenty: zrodla.map((f) => f.id_fragmentu) } : karty.length ? { opinie: karty.flatMap((k) => k.cytaty.map((c) => c.idOpinii)) } : undefined,
        liczba_tokenow: tokeny || null,
      },
    });
    if (karty.length) {
      // F-47: rekomendacje zapisane, żeby zmierzyć, ile skończyło się rezerwacją.
      const zapisane = await db.$transaction(
        karty.map((k) => db.rekomendacja.create({ data: { id_wiadomosci: odp.id_wiadomosci, id_instruktora: k.id, pozycja: k.pozycja, wynik_dopasowania: Math.min(k.wynik, 9.999), uzasadnienie: k.uzasadnienie } })),
      );
      emit('rekomendacje', { instruktorzy: karty.map((k, i) => ({ ...k, idRekomendacji: zapisane[i].id_rekomendacji })) });
    }
    if (tokeny) tokenyLLM.add(tokeny, { narzedzie });
    if (bezOdpowiedzi && narzedzie === 'BAZA_WIEDZY') await db.pytanie_bez_odpowiedzi.create({ data: { id_wiadomosci: pytanie.id_wiadomosci, tresc } });
    emit('koniec', { idWiadomosci: odp.id_wiadomosci, narzedzie });
  }

  // Pętla z narzędziami: model sam decyduje, czy zajrzeć do bazy wiedzy, czy dobrać instruktora (tool use).
  private async zModelem(idRozmowy: number, wyszukaj: (q: string) => Promise<Fragment[]>, dobierz: (k: Kryteria) => Promise<Karta[]>, brak: () => void, pisz: (t: string) => void) {
    const ostatnie = await db.wiadomosc_czatu.findMany({ where: { id_rozmowy: idRozmowy }, orderBy: { id_wiadomosci: 'desc' }, take: HISTORIA });
    const historia: WiadomoscLLM[] = ostatnie
      .reverse()
      .filter((w) => w.tresc)
      .map((w) => ({ role: w.nadawca === 'UZYTKOWNIK' ? 'user' : 'assistant', content: w.tresc }));
    while (historia[0]?.role === 'assistant') historia.shift();

    let tokeny = 0;
    for (let tura = 0; tura < 4; tura++) {
      const m = await this.llm!.tura({ system: SYSTEM, messages: historia, tools: NARZEDZIA }, pisz);
      tokeny += m.usage.input_tokens + m.usage.output_tokens;
      const wywolania = m.content.filter((b) => b.type === 'tool_use');
      if (m.stop_reason !== 'tool_use' || !wywolania.length) return tokeny;
      const wyniki = [];
      // Model sam stwierdził, że fragmenty nie odpowiadają: kończymy stałą odpowiedzią i pytaniem dla administratora.
      if (wywolania.some((w) => w.name === 'brak_odpowiedzi')) return brak(), tokeny;
      for (const w of wywolania) {
        const we = w.input as any;
        if (w.name === 'dobor_instruktora') {
          const k = await dobierz(we);
          wyniki.push({
            type: 'tool_result' as const,
            tool_use_id: w.id,
            content: k.length
              ? k.map((x) => `${x.pozycja}. ${x.imie} (ocena ${x.sredniaOcena}, ${x.liczbaOpinii} opinii, ${x.stawka} zł/h, języki: ${x.jezyki.join(', ')}${x.nowy ? ', nowy instruktor' : ''}): ${x.uzasadnienie}${x.wolneTerminy.length ? '' : ' Brak wolnych terminów w najbliższych dniach.'}`).join('\n')
              : 'Brak instruktorów spełniających kryteria. Powiedz to i zaproponuj zmianę dnia lub warunków.',
          });
        } else {
          const f = await wyszukaj(String(we.pytanie ?? ''));
          // Brak dopasowań: nie dajemy modelowi szansy na odpowiedź „z głowy”.
          if (!f.length) return tokeny;
          wyniki.push({ type: 'tool_result' as const, tool_use_id: w.id, content: f.map((x) => `<fragment artykul="${x.tytul}">\n${x.tresc}\n</fragment>`).join('\n') });
        }
      }
      historia.push({ role: 'assistant', content: m.content as any });
      historia.push({ role: 'user', content: wyniki });
    }
    return tokeny;
  }
}

const asystent = new AsystentAIService(wybierzLLM());

@Controller('asystent')
export class AsystentAIController {
  @Post('rozmowy')
  async nowa(@Ja() ja?: Uzytkownik, @Headers('x-sesja-goscia') sesja?: string) {
    if (!ja && !z.uuid().safeParse(sesja).success) throw blad(400, 'Brak identyfikatora sesji gościa');
    const r = await db.rozmowa_czatu.create({ data: ja ? { id_uzytkownika: ja.id } : { id_sesji_goscia: sesja } });
    return { id: r.id_rozmowy };
  }

  @Get('rozmowy/:id')
  async historia(@Param('id', ParseIntPipe) id: number, @Ja() ja?: Uzytkownik, @Headers('x-sesja-goscia') sesja?: string) {
    await this.wlasna(id, ja, sesja);
    return db.wiadomosc_czatu.findMany({ where: { id_rozmowy: id }, orderBy: { id_wiadomosci: 'asc' } });
  }

  @Post('rozmowy/:id/wiadomosci')
  async wiadomosc(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @Res() res: Response, @Ja() ja?: Uzytkownik, @Headers('x-sesja-goscia') sesja?: string, @Headers('accept-language') jezyk?: string) {
    const { tresc } = waliduj(z.object({ tresc: z.string().trim().min(1).max(1000) }), body);
    const r = await this.wlasna(id, ja, sesja);

    // F-40: dzienny limit wiadomości liczony dla konta albo sesji gościa.
    const odPolnocy = new Date(new Date().setHours(0, 0, 0, 0));
    const wyslane = await db.wiadomosc_czatu.count({
      where: { nadawca: 'UZYTKOWNIK', data_utworzenia: { gte: odPolnocy }, rozmowa_czatu: ja ? { id_uzytkownika: ja.id } : { id_sesji_goscia: r.id_sesji_goscia } },
    });
    const limit = ja ? LIMIT_DZIENNY.zalogowany : LIMIT_DZIENNY.gosc;
    if (wyslane >= limit) throw blad(429, ja ? 'Wykorzystano dzienny limit wiadomości.' : 'Wykorzystano dzienny limit wiadomości. Zaloguj się, aby mieć wyższy limit.');

    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    const emit: Zdarzenie = (nazwa, dane) => res.write(`event: ${nazwa}\ndata: ${JSON.stringify(dane)}\n\n`);
    try {
      await asystent.odpowiedz(id, tresc, jezyk?.startsWith('en') ? 'en' : 'pl', emit);
    } catch (e) {
      console.error(e);
      emit('blad', { komunikat: 'Asystent jest chwilowo niedostępny. Spróbuj za chwilę.' });
    }
    res.end();
  }

  @Post('wiadomosci/:id/ocena')
  async ocena(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @Ja() ja?: Uzytkownik, @Headers('x-sesja-goscia') sesja?: string) {
    const { ocena } = waliduj(z.object({ ocena: z.union([z.literal(1), z.literal(-1)]) }), body);
    const w = await db.wiadomosc_czatu.findUnique({ where: { id_wiadomosci: id } });
    if (!w || w.nadawca !== 'ASYSTENT') throw blad(404, 'Nie ma takiej odpowiedzi');
    await this.wlasna(w.id_rozmowy, ja, sesja);
    await db.wiadomosc_czatu.update({ where: { id_wiadomosci: id }, data: { ocena_uzytkownika: ocena } });
    return { ok: true };
  }

  private async wlasna(id: number, ja?: Uzytkownik, sesja?: string) {
    const r = await db.rozmowa_czatu.findUnique({ where: { id_rozmowy: id } });
    const moja = r && (ja ? r.id_uzytkownika === ja.id : r.id_sesji_goscia != null && r.id_sesji_goscia === sesja);
    if (!moja) throw blad(404, 'Nie ma takiej rozmowy');
    return r;
  }
}

@Module({ controllers: [AsystentAIController] })
export class AsystentModule {}
