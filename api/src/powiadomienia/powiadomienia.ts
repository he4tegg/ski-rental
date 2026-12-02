import { Worker } from 'bullmq';
import { createTransport } from 'nodemailer';
import { db } from '../db';
import { kolejki, polaczenie } from '../kolejka';

// F-43: e-maile z kolejki. Gmail (SMTP_USER + hasło aplikacji) albo, bez SMTP_USER, lokalny Mailpit.
const gmail = !!process.env.SMTP_USER; // pusta zmienna z docker compose = brak
const poczta = createTransport({
  host: process.env.SMTP_HOST || (gmail ? 'smtp.gmail.com' : 'localhost'),
  port: Number(process.env.SMTP_PORT || (gmail ? 465 : 1025)),
  secure: (process.env.SMTP_SECURE || String(gmail)) === 'true',
  ...(gmail && { auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } }),
});
const OD = process.env.MAIL_FROM ? `Szkółka i wypożyczalnia <${process.env.MAIL_FROM}>` : 'Szkółka i wypożyczalnia <no-reply@npi.local>';
export const WEB_URL = process.env.WEB_URL ?? 'http://localhost:8088';

export type Jezyk = 'pl' | 'en';
type Dane = Record<string, any>;
type Szablon = (d: Dane, imie: string) => [temat: string, tresc: string];

const dataPl = (d: string | Date, j: Jezyk) =>
  new Date(d).toLocaleString(j === 'en' ? 'en-GB' : 'pl-PL', { timeZone: 'Europe/Warsaw', dateStyle: 'full', ...(String(d).length > 10 && { timeStyle: 'short' }) });
const zwrot = (d: Dane, j: Jezyk) => (d.zwrot ? (j === 'en' ? `\n\nA refund of ${d.zwrot} PLN is on its way to your card.` : `\n\nZwrot ${d.zwrot} zł trafi na Twoją kartę.`) : '');

// Każdy szablon w dwóch językach; treść to zwykły tekst, wersja HTML powstaje z niego automatycznie.
export const SZABLONY: Record<string, Record<Jezyk, Szablon>> = {
  POTWIERDZENIE_EMAIL: {
    pl: (d, imie) => ['Potwierdź adres e-mail', `Cześć ${imie}!\n\nPotwierdź konto, otwierając link:\n${WEB_URL}/potwierdz?token=${d.token}\n\nLink jest ważny 24 godziny.`],
    en: (d, imie) => ['Confirm your e-mail address', `Hi ${imie}!\n\nConfirm your account by opening this link:\n${WEB_URL}/potwierdz?token=${d.token}\n\nThe link is valid for 24 hours.`],
  },
  RESET_HASLA: {
    pl: (d, imie) => ['Reset hasła', `Cześć ${imie}!\n\nUstaw nowe hasło, otwierając link:\n${WEB_URL}/nowe-haslo?token=${d.token}\n\nLink jest ważny godzinę. Jeśli to nie Ty prosisz o reset, zignoruj tę wiadomość.`],
    en: (d, imie) => ['Password reset', `Hi ${imie}!\n\nSet a new password by opening this link:\n${WEB_URL}/nowe-haslo?token=${d.token}\n\nThe link is valid for one hour. If you did not ask for a reset, ignore this message.`],
  },
  REZERWACJA_OPLACONA: {
    pl: (d, imie) => [`Rezerwacja ${d.kod} opłacona`, `Cześć ${imie}!\n\nDziękujemy za płatność ${d.kwota} zł. Rezerwacja ${d.kod}: ${dataPl(d.od, 'pl')} – ${dataPl(d.do, 'pl')}.\nPodaj kod przy odbiorze sprzętu. Kaucję pobieramy przy ladzie i oddajemy przy zwrocie.\n\n${WEB_URL}/rezerwacje`],
    en: (d, imie) => [`Booking ${d.kod} paid`, `Hi ${imie}!\n\nThank you for your payment of ${d.kwota} PLN. Booking ${d.kod}: ${dataPl(d.od, 'en')} – ${dataPl(d.do, 'en')}.\nShow this code when you collect the equipment. The deposit is taken at the counter and returned with the equipment.\n\n${WEB_URL}/rezerwacje`],
  },
  REZERWACJA_ANULOWANA: {
    pl: (d, imie) => [`Rezerwacja ${d.kod} anulowana`, `Cześć ${imie}!\n\nRezerwacja ${d.kod} została anulowana${d.powod ? ` (${d.powod})` : ''}.${zwrot(d, 'pl')}`],
    en: (d, imie) => [`Booking ${d.kod} cancelled`, `Hi ${imie}!\n\nBooking ${d.kod} has been cancelled${d.powod ? ` (${d.powod})` : ''}.${zwrot(d, 'en')}`],
  },
  PRZYPOMNIENIE_ZWROTU: {
    pl: (d, imie) => ['Jutro zwrot sprzętu', `Cześć ${imie}!\n\nPrzypominamy: sprzęt z rezerwacji ${d.kod} oddaj do ${dataPl(d.do, 'pl')}. Za każdy dzień zwłoki doliczamy cenę dnia wypożyczenia.`],
    en: (d, imie) => ['Equipment return tomorrow', `Hi ${imie}!\n\nA reminder: please return the equipment from booking ${d.kod} by ${dataPl(d.do, 'en')}. Each late day is charged at the daily rental price.`],
  },
  NOWA_LEKCJA: {
    pl: (d, imie) => ['Nowa lekcja do potwierdzenia', `Cześć ${imie}!\n\n${d.klient} rezerwuje lekcję ${dataPl(d.start, 'pl')} (${d.czas} min, ${d.uczestnicy} os.). Potwierdź albo odrzuć ją w grafiku:\n${WEB_URL}/instruktor`],
    en: (d, imie) => ['New lesson to confirm', `Hi ${imie}!\n\n${d.klient} booked a lesson on ${dataPl(d.start, 'en')} (${d.czas} min, ${d.uczestnicy} people). Confirm or reject it in your schedule:\n${WEB_URL}/instruktor`],
  },
  LEKCJA_POTWIERDZONA: {
    pl: (d, imie) => ['Lekcja potwierdzona', `Cześć ${imie}!\n\n${d.instruktor} potwierdza lekcję ${dataPl(d.start, 'pl')} (${d.czas} min).\n\nPierwszy raz na nartach? Przeczytaj, jak się przygotować:\n${WEB_URL}/baza-wiedzy\nPytania możesz też zadać asystentowi w okienku czatu na stronie.`],
    en: (d, imie) => ['Lesson confirmed', `Hi ${imie}!\n\n${d.instruktor} confirmed your lesson on ${dataPl(d.start, 'en')} (${d.czas} min).\n\nFirst time on skis? Read how to prepare:\n${WEB_URL}/baza-wiedzy\nYou can also ask the assistant in the chat window on the site.`],
  },
  LEKCJA_ODRZUCONA: {
    pl: (d, imie) => ['Lekcja odrzucona', `Cześć ${imie}!\n\nNiestety ${d.instruktor} nie może poprowadzić lekcji ${dataPl(d.start, 'pl')}. Wybierz inny termin lub instruktora:\n${WEB_URL}/instruktorzy${zwrot(d, 'pl')}`],
    en: (d, imie) => ['Lesson rejected', `Hi ${imie}!\n\nUnfortunately ${d.instruktor} cannot teach the lesson on ${dataPl(d.start, 'en')}. Please choose another time or instructor:\n${WEB_URL}/instruktorzy${zwrot(d, 'en')}`],
  },
  LEKCJA_ANULOWANA: {
    pl: (d, imie) => ['Lekcja anulowana', `Cześć ${imie}!\n\nLekcja ${dataPl(d.start, 'pl')} została anulowana${d.powod ? ` (${d.powod})` : ''}.${zwrot(d, 'pl')}`],
    en: (d, imie) => ['Lesson cancelled', `Hi ${imie}!\n\nThe lesson on ${dataPl(d.start, 'en')} has been cancelled${d.powod ? ` (${d.powod})` : ''}.${zwrot(d, 'en')}`],
  },
  PRZYPOMNIENIE_LEKCJI: {
    pl: (d, imie) => ['Jutro lekcja', `Cześć ${imie}!\n\nPrzypominamy o lekcji z instruktorem ${d.instruktor}: ${dataPl(d.start, 'pl')}. Przyjdź 20–30 minut wcześniej, żeby odebrać sprzęt.\n\nCo zabrać: ${WEB_URL}/baza-wiedzy`],
    en: (d, imie) => ['Lesson tomorrow', `Hi ${imie}!\n\nA reminder of your lesson with ${d.instruktor}: ${dataPl(d.start, 'en')}. Come 20–30 minutes early to collect your equipment.\n\nWhat to bring: ${WEB_URL}/baza-wiedzy`],
  },
  PROSBA_O_OPINIE: {
    pl: (d, imie) => ['Jak było na lekcji?', `Cześć ${imie}!\n\nDziękujemy za lekcję z instruktorem ${d.instruktor}. Twoja opinia pomoże innym wybrać instruktora:\n${WEB_URL}/lekcje`],
    en: (d, imie) => ['How was your lesson?', `Hi ${imie}!\n\nThank you for your lesson with ${d.instruktor}. Your review will help others choose an instructor:\n${WEB_URL}/lekcje`],
  },
  NOWA_OPINIA: {
    pl: (d, imie) => ['Nowa opinia o Tobie', `Cześć ${imie}!\n\nOpublikowaliśmy nową opinię (ocena ${d.ocena}/5). Możesz na nią odpowiedzieć:\n${WEB_URL}/instruktor/opinie`],
    en: (d, imie) => ['New review about you', `Hi ${imie}!\n\nA new review has been published (rating ${d.ocena}/5). You can reply to it:\n${WEB_URL}/instruktor/opinie`],
  },
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const doHtml = (tekst: string) =>
  `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#0f172a">${tekst
    .split('\n\n')
    .map((p) => `<p>${esc(p).replace(/https?:\/\/\S+/g, (u) => `<a href="${u}">${u}</a>`).replace(/\n/g, '<br>')}</p>`)
    .join('')}</div>`;

// Wstawia e-mail do kolejki i zapisuje go w tabeli powiadomienie (status W_KOLEJCE → WYSLANE / BLAD).
export async function powiadom(idUzytkownika: number, typ: keyof typeof SZABLONY, dane: Dane = {}) {
  const u = await db.uzytkownik.findUniqueOrThrow({ where: { id_uzytkownika: idUzytkownika } });
  const [temat, tekst] = SZABLONY[typ][u.jezyk === 'en' ? 'en' : 'pl'](dane, u.imie);
  const p = await db.powiadomienie.create({ data: { id_uzytkownika: idUzytkownika, typ, temat } });
  await kolejki.email.add(typ, { idPowiadomienia: p.id_powiadomienia, do: u.email, temat, tekst });
}

export function uruchomWysylke() {
  const w = new Worker(
    'email',
    async (job) => {
      const { idPowiadomienia, do: adres, temat, tekst } = job.data;
      await poczta.sendMail({ from: OD, to: adres, subject: temat, text: tekst, html: doHtml(tekst) });
      await db.powiadomienie.update({ where: { id_powiadomienia: idPowiadomienia }, data: { status: 'WYSLANE', data_wyslania: new Date() } });
    },
    { connection: polaczenie },
  );
  w.on('failed', async (job, e) => {
    console.error(`E-mail ${job?.name} nieudany (próba ${job?.attemptsMade}):`, e.message);
    if (job && job.attemptsMade >= (job.opts.attempts ?? 1))
      await db.powiadomienie.update({ where: { id_powiadomienia: job.data.idPowiadomienia }, data: { status: 'BLAD' } }).catch(() => {});
  });
  return w;
}
