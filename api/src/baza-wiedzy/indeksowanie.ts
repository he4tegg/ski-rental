import { Worker } from 'bullmq';
import { db } from '../db';
import { kolejki, polaczenie } from '../kolejka';
import { embeddingi, wektor } from '../asystent/dostawcy';
import { odswiezProfilAI, osadzOpinie } from '../asystent/dobor-instruktora';
import { podzielNaFragmenty } from './fragmenty';

// F-31: indeksowanie w tle, ponawiane do 3 razy z rosnącym odstępem.
export const zaplanujIndeksowanie = (idArtykulu: number) => kolejki.indeksowanie.add('artykul', { idArtykulu });


export async function zindeksujArtykul(idArtykulu: number) {
  const a = await db.artykul.findUnique({ where: { id_artykulu: idArtykulu } });
  if (!a || a.status !== 'OPUBLIKOWANY') {
    await db.$executeRaw`DELETE FROM fragment_artykulu WHERE id_artykulu = ${idArtykulu}`;
    return 0;
  }
  const fragmenty = podzielNaFragmenty(a.tresc_markdown);
  // Tytuł w tekście do osadzenia poprawia trafność; w bazie zostaje sam fragment.
  const wektory = await embeddingi.osadz(fragmenty.map((f) => `${a.tytul}\n${f}`));
  await db.$transaction([
    db.$executeRaw`DELETE FROM fragment_artykulu WHERE id_artykulu = ${idArtykulu}`,
    ...fragmenty.map(
      (f, i) => db.$executeRaw`INSERT INTO fragment_artykulu (id_artykulu, numer, tresc, wektor) VALUES (${idArtykulu}, ${i + 1}, ${f}, ${wektor(wektory[i])}::vector)`,
    ),
  ]);
  return fragmenty.length;
}

export type Fragment = { id_fragmentu: number; id_artykulu: number; tytul: string; tresc: string; podobienstwo: number };

// Zapytanie z rozdziału 8.5: 5 najbliższych fragmentów opublikowanych artykułów.
export async function fragmentyOpublikowane(pytanie: string, ile = 5): Promise<Fragment[]> {
  const [v] = await embeddingi.osadz([pytanie]);
  return db.$queryRaw<Fragment[]>`
    SELECT f.id_fragmentu, a.id_artykulu, a.tytul, f.tresc, 1 - (f.wektor <=> ${wektor(v)}::vector) AS podobienstwo
    FROM fragment_artykulu f JOIN artykul a ON a.id_artykulu = f.id_artykulu
    WHERE a.status = 'OPUBLIKOWANY'
    ORDER BY f.wektor <=> ${wektor(v)}::vector
    LIMIT ${ile}`;
}

export function uruchomProcesIndeksowania() {
  const w = new Worker(
    'indeksowanie',
    async (job) => {
      if (job.name === 'artykul') return zindeksujArtykul(job.data.idArtykulu);
      if (job.name === 'profil') return odswiezProfilAI(job.data.idInstruktora);
      // F-38: po moderacji opinii nowe osadzenie, a profil AI instruktora odświeża się raz na kilka zmian (deduplikacja).
      const idInstruktora = await osadzOpinie(job.data.idOpinii);
      if (idInstruktora) await kolejki.indeksowanie.add('profil', { idInstruktora }, { delay: 15_000, deduplication: { id: `profil-${idInstruktora}` } });
    },
    { connection: polaczenie },
  );
  w.on('failed', (job, e) => console.error(`Indeksowanie ${job?.name} ${JSON.stringify(job?.data)} nieudane (próba ${job?.attemptsMade}):`, e.message));
  return w;
}
