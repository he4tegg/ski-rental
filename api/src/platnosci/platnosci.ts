import { Body, Controller, Headers, Module, Post, Req } from '@nestjs/common';
import Stripe from 'stripe';
import { z } from 'zod';
import { db } from '../db';
import { zaplanuj } from '../kolejka';
import { WEB_URL, powiadom } from '../powiadomienia/powiadomienia';
import { Ja, Role, Uzytkownik, blad, waliduj } from '../wspolne';

// F-41, F-42: Stripe Checkout w trybie testowym. Bez klucza albo bez sekretu webhooka płatność odbywa się przy ladzie:
// bez webhooka opłacona rezerwacja nigdy nie dostałaby statusu OPLACONA i wygasłaby po 30 minutach.
export const stripe = process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET ? new Stripe(process.env.STRIPE_SECRET_KEY, { timeout: 30_000, maxNetworkRetries: 2 }) : null;
export const WAZNOSC_MIN = 30;

type Odniesienie = { id_rezerwacji: number } | { id_lekcji: number };
export const kodRezerwacji = (id: number) => `R-${String(id).padStart(6, '0')}`;

// Sesja Checkout dla rezerwacji albo lekcji; zwraca adres płatności (albo null bez Stripe). Otwartą sesję używa ponownie.
export async function utworzSesje(o: { odniesienie: Odniesienie; kwota: number; opis: string; email: string; powrot: string }) {
  if (!stripe) return null;
  const stara = await db.platnosc.findFirst({ where: { ...o.odniesienie, status: 'OCZEKUJE' }, orderBy: { id_platnosci: 'desc' } });
  if (stara?.id_sesji_stripe) {
    const s = await stripe.checkout.sessions.retrieve(stara.id_sesji_stripe);
    if (s.status === 'open' && s.url) return s.url;
  }
  const p = await db.platnosc.create({ data: { ...o.odniesienie, kwota: o.kwota } });
  const s = await stripe.checkout.sessions.create({
    mode: 'payment',
    customer_email: o.email.endsWith('.invalid') ? undefined : o.email,
    line_items: [{ quantity: 1, price_data: { currency: 'pln', unit_amount: Math.round(o.kwota * 100), product_data: { name: o.opis } } }],
    metadata: { idPlatnosci: String(p.id_platnosci) },
    success_url: `${WEB_URL}${o.powrot}?platnosc=ok`,
    cancel_url: `${WEB_URL}${o.powrot}?platnosc=anulowana`,
    expires_at: Math.floor(Date.now() / 1000) + (WAZNOSC_MIN + 1) * 60, // Stripe wymaga co najmniej 30 minut
    locale: 'auto',
  });
  await db.platnosc.update({ where: { id_platnosci: p.id_platnosci }, data: { id_sesji_stripe: s.id } });
  // Niezapłacona rezerwacja lub lekcja wygasa (proces P1, krok 3).
  await zaplanuj('wygasniecie', o.odniesienie, new Date(Date.now() + (WAZNOSC_MIN + 2) * 60_000), `wygasniecie-${'id_lekcji' in o.odniesienie ? 'L' + o.odniesienie.id_lekcji : 'R' + o.odniesienie.id_rezerwacji}-${p.id_platnosci}`);
  return s.url;
}

export const czyOplacone = async (o: Odniesienie) => !!(await db.platnosc.findFirst({ where: { ...o, status: 'ZAKONCZONA' } }));

// F-42: zwrot całej zakończonej płatności; zwraca zwróconą kwotę (do e-maila) albo null, gdy nie było czego zwracać.
export async function zwrocPlatnosc(o: Odniesienie): Promise<string | null> {
  const p = await db.platnosc.findFirst({ where: { ...o, status: 'ZAKONCZONA' } });
  if (!p) return null;
  if (stripe && p.id_sesji_stripe) {
    const s = await stripe.checkout.sessions.retrieve(p.id_sesji_stripe);
    const intent = typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id;
    if (intent) await stripe.refunds.create({ payment_intent: intent }, { idempotencyKey: `zwrot-${p.id_platnosci}` });
  }
  await db.platnosc.update({ where: { id_platnosci: p.id_platnosci }, data: { status: 'ZWROCONA', data_zakonczenia: new Date() } });
  return Number(p.kwota).toFixed(2);
}

// Zadanie z kolejki: po 30 minutach bez płatności sesja wygasa, a rezerwacja lub lekcja zostaje anulowana.
export async function wygasNieoplacone(o: Odniesienie) {
  for (const p of await db.platnosc.findMany({ where: { ...o, status: 'OCZEKUJE' } })) {
    if (stripe && p.id_sesji_stripe) {
      const s = await stripe.checkout.sessions.retrieve(p.id_sesji_stripe);
      if (s.status === 'complete') continue; // webhook jest w drodze
      if (s.status === 'open') await stripe.checkout.sessions.expire(s.id);
    }
    await db.platnosc.update({ where: { id_platnosci: p.id_platnosci }, data: { status: 'NIEUDANA', data_zakonczenia: new Date() } });
  }
  if (await czyOplacone(o)) return;
  if ('id_rezerwacji' in o) {
    const r = await db.rezerwacja_sprzetu.updateMany({ where: { id_rezerwacji: o.id_rezerwacji, status: 'UTWORZONA' }, data: { status: 'ANULOWANA' } });
    const w = await db.rezerwacja_sprzetu.findUnique({ where: { id_rezerwacji: o.id_rezerwacji } });
    if (r.count && w) await powiadom(w.id_klienta, 'REZERWACJA_ANULOWANA', { kod: kodRezerwacji(w.id_rezerwacji), powod: 'brak płatności w ciągu 30 minut' });
  } else {
    const r = await db.lekcja.updateMany({ where: { id_lekcji: o.id_lekcji, status: 'ZAREZERWOWANA' }, data: { status: 'ANULOWANA' } });
    const l = await db.lekcja.findUnique({ where: { id_lekcji: o.id_lekcji } });
    if (r.count && l) await powiadom(l.id_klienta, 'LEKCJA_ANULOWANA', { start: l.data_rozpoczecia, powod: 'brak płatności w ciągu 30 minut' });
  }
}

// Skutki zakończonej płatności (zdarzenie PlatnoscZakonczona). Idempotentne: drugi taki sam webhook nic nie zmienia.
async function oplacono(sesja: Stripe.Checkout.Session) {
  const p = await db.platnosc.findUnique({ where: { id_sesji_stripe: sesja.id } });
  if (!p || p.status === 'ZAKONCZONA' || p.status === 'ZWROCONA') return;
  await db.platnosc.update({ where: { id_platnosci: p.id_platnosci }, data: { status: 'ZAKONCZONA', data_zakonczenia: new Date() } });
  if (p.id_rezerwacji) {
    const r = await db.rezerwacja_sprzetu.findUniqueOrThrow({ where: { id_rezerwacji: p.id_rezerwacji } });
    if (r.status !== 'UTWORZONA') return void (await zwrocPlatnosc({ id_rezerwacji: r.id_rezerwacji })); // zapłacono po wygaśnięciu
    await db.rezerwacja_sprzetu.update({ where: { id_rezerwacji: r.id_rezerwacji }, data: { status: 'OPLACONA' } });
    await powiadom(r.id_klienta, 'REZERWACJA_OPLACONA', { kod: kodRezerwacji(r.id_rezerwacji), kwota: Number(p.kwota).toFixed(2), od: r.data_od.toISOString().slice(0, 10), do: r.data_do.toISOString().slice(0, 10) });
  } else if (p.id_lekcji) {
    const l = await db.lekcja.findUniqueOrThrow({ where: { id_lekcji: p.id_lekcji }, include: { uzytkownik: true } });
    if (l.status !== 'ZAREZERWOWANA') return void (await zwrocPlatnosc({ id_lekcji: l.id_lekcji }));
    await powiadom(l.id_instruktora, 'NOWA_LEKCJA', { klient: l.uzytkownik.imie, start: l.data_rozpoczecia, czas: l.czas_trwania_min, uczestnicy: l.liczba_uczestnikow });
  }
}

@Controller('platnosci')
export class PlatnosciController {
  // Ponowna próba płatności za własną, jeszcze nieopłaconą rezerwację lub lekcję.
  @Post('sesje')
  @Role('KLIENT')
  async sesja(@Body() body: unknown, @Ja() ja: Uzytkownik) {
    const d = waliduj(z.union([z.object({ idRezerwacji: z.number().int() }), z.object({ idLekcji: z.number().int() })]), body);
    if (!stripe) throw blad(409, 'Płatności online są wyłączone, zapłacisz na miejscu');
    const u = await db.uzytkownik.findUniqueOrThrow({ where: { id_uzytkownika: ja.id } });
    if ('idRezerwacji' in d) {
      const r = await db.rezerwacja_sprzetu.findUnique({ where: { id_rezerwacji: d.idRezerwacji }, include: { pozycja_rezerwacji: true } });
      if (!r || r.id_klienta !== ja.id) throw blad(404, 'Nie ma takiej rezerwacji');
      if (r.status !== 'UTWORZONA') throw blad(409, 'Ta rezerwacja nie czeka na płatność');
      const kwota = r.pozycja_rezerwacji.reduce((s, p) => s + Number(p.cena), 0);
      return { url: await utworzSesje({ odniesienie: { id_rezerwacji: r.id_rezerwacji }, kwota, opis: `Wypożyczenie sprzętu ${kodRezerwacji(r.id_rezerwacji)}`, email: u.email, powrot: '/rezerwacje' }) };
    }
    const l = await db.lekcja.findUnique({ where: { id_lekcji: d.idLekcji } });
    if (!l || l.id_klienta !== ja.id) throw blad(404, 'Nie ma takiej lekcji');
    if (l.status !== 'ZAREZERWOWANA' || (await czyOplacone({ id_lekcji: l.id_lekcji }))) throw blad(409, 'Ta lekcja nie czeka na płatność');
    return { url: await utworzSesje({ odniesienie: { id_lekcji: l.id_lekcji }, kwota: Number(l.cena), opis: 'Lekcja jazdy na nartach', email: u.email, powrot: '/lekcje' }) };
  }

  // Webhook Stripe: przyjmowany tylko z poprawnym podpisem (wymaganie bezpieczeństwa z 4.2).
  @Post('webhook')
  async webhook(@Req() req: { rawBody?: Buffer }, @Headers('stripe-signature') podpis?: string) {
    if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET) throw blad(404, 'Płatności online są wyłączone');
    let e: Stripe.Event;
    try {
      e = stripe.webhooks.constructEvent(req.rawBody ?? '', podpis ?? '', process.env.STRIPE_WEBHOOK_SECRET);
    } catch {
      throw blad(400, 'Nieprawidłowy podpis webhooka');
    }
    if (e.type === 'checkout.session.completed' || e.type === 'checkout.session.async_payment_succeeded') {
      if (e.data.object.payment_status === 'paid') await oplacono(e.data.object);
    }
    if (e.type === 'checkout.session.expired' || e.type === 'checkout.session.async_payment_failed') {
      await db.platnosc.updateMany({ where: { id_sesji_stripe: e.data.object.id, status: 'OCZEKUJE' }, data: { status: 'NIEUDANA', data_zakonczenia: new Date() } });
    }
    return { ok: true };
  }
}

@Module({ controllers: [PlatnosciController] })
export class PlatnosciModule {}
