import { Worker } from 'bullmq';
import { db } from './db';
import { kolejki, polaczenie } from './kolejka';
import { kodRezerwacji, wygasNieoplacone } from './platnosci/platnosci';
import { powiadom } from './powiadomienia/powiadomienia';

// Zadania odroczone i cykliczne. Każde sprawdza stan w chwili wykonania, bo od zaplanowania wiele mogło się zmienić.
const ZADANIA: Record<string, (d: any) => Promise<unknown>> = {
  wygasniecie: (d) => wygasNieoplacone(d),

  'przypomnienie-lekcji': async ({ idLekcji }) => {
    const l = await db.lekcja.findUnique({ where: { id_lekcji: idLekcji }, include: { instruktor: { include: { uzytkownik: true } } } });
    if (l?.status === 'POTWIERDZONA') await powiadom(l.id_klienta, 'PRZYPOMNIENIE_LEKCJI', { instruktor: l.instruktor.uzytkownik.imie, start: l.data_rozpoczecia });
  },

  'przypomnienie-zwrotu': async ({ idRezerwacji }) => {
    const r = await db.rezerwacja_sprzetu.findUnique({ where: { id_rezerwacji: idRezerwacji } });
    if (r?.status === 'WYDANA') await powiadom(r.id_klienta, 'PRZYPOMNIENIE_ZWROTU', { kod: kodRezerwacji(r.id_rezerwacji), do: r.data_do.toISOString().slice(0, 10) });
  },

  // RODO: rozmowy gości są anonimowe i znikają po 90 dniach (pytania dla administratora zostają bez powiązania).
  sprzatanie: () => db.rozmowa_czatu.deleteMany({ where: { id_uzytkownika: null, data_rozpoczecia: { lt: new Date(Date.now() - 90 * 864e5) } } }),
};

export function uruchomZadania() {
  const w = new Worker('zadania', async (job) => ZADANIA[job.name]?.(job.data), { connection: polaczenie });
  w.on('failed', (job, e) => console.error(`Zadanie ${job?.name} nieudane (próba ${job?.attemptsMade}):`, e.message));
  kolejki.zadania.upsertJobScheduler('sprzatanie-codziennie', { pattern: '0 3 * * *', tz: 'Europe/Warsaw' }, { name: 'sprzatanie' });
  return w;
}
