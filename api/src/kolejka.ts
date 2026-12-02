import { Queue, type JobsOptions } from 'bullmq';

// Redis + BullMQ: zadania w tle poza żądaniem HTTP (rozdział 6.1); każde ponawiane do 3 razy z rosnącym odstępem.
export const polaczenie = { host: process.env.REDIS_HOST ?? 'localhost', port: Number(process.env.REDIS_PORT ?? 6379) };
const PONAWIANIE: JobsOptions = { attempts: 3, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: 500, removeOnFail: 1000 };

export const kolejki = {
  indeksowanie: new Queue('indeksowanie', { connection: polaczenie, defaultJobOptions: PONAWIANIE }),
  email: new Queue('email', { connection: polaczenie, defaultJobOptions: PONAWIANIE }),
  zadania: new Queue('zadania', { connection: polaczenie, defaultJobOptions: PONAWIANIE }),
};

// Zadanie odroczone (przypomnienie, wygaśnięcie płatności). Stały jobId: to samo zadanie zaplanowane drugi raz nie dubluje się.
export const zaplanuj = (nazwa: string, dane: Record<string, unknown>, kiedy: Date, jobId: string) =>
  kolejki.zadania.add(nazwa, dane, { delay: Math.max(0, kiedy.getTime() - Date.now()), jobId });
