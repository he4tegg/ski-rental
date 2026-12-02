// Testy integracyjne na prawdziwej bazie (Testcontainers): PostgreSQL + pgvector i Redis w kontenerach. Wymaga Dockera.
// npm run test:int
import { execSync } from 'node:child_process';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let pg: StartedPostgreSqlContainer;
let redis: StartedTestContainer;
let m: {
  db: typeof import('./db').db;
  WypozyczeniaController: typeof import('./wypozyczenia/wypozyczenia').WypozyczeniaController;
  LekcjeController: typeof import('./lekcje/lekcje').LekcjeController;
  wolneTerminy: typeof import('./lekcje/lekcje').wolneTerminy;
};

beforeAll(async () => {
  [pg, redis] = await Promise.all([new PostgreSqlContainer('pgvector/pgvector:pg16').start(), new GenericContainer('redis:7-alpine').withExposedPorts(6379).start()]);
  // Mała pula połączeń jak w CI i w małym kontenerze w Azure: wtedy wychodzą zakleszczenia przy równoczesnych rezerwacjach.
  process.env.DATABASE_URL = `${pg.getConnectionUri()}?connection_limit=3`;
  process.env.REDIS_HOST = redis.getHost();
  process.env.REDIS_PORT = String(redis.getMappedPort(6379));
  execSync('npx prisma migrate deploy', { env: process.env, stdio: 'ignore' });
  // Moduły importowane dopiero po ustawieniu adresów kontenerów (klient Prisma i kolejki czytają je przy imporcie).
  m = { ...(await import('./db')), ...(await import('./wypozyczenia/wypozyczenia')), ...(await import('./lekcje/lekcje')) };
}, 180_000);

afterAll(async () => {
  await m?.db.$disconnect();
  await Promise.all([pg?.stop(), redis?.stop()]);
});

const konto = (email: string, rola: 'KLIENT' | 'INSTRUKTOR' = 'KLIENT') =>
  m.db.uzytkownik.create({ data: { email, imie: 'Test', nazwisko: 'Test', haslo_hash: 'x', rola, email_potwierdzony: true, profil_klienta: { create: {} } } });

describe('rezerwacje na prawdziwej bazie', () => {
  it('pięć równoczesnych rezerwacji ostatniego egzemplarza: przechodzi dokładnie jedna', async () => {
    const kat = await m.db.kategoria_sprzetu.create({ data: { nazwa: 'Gogle' } });
    const model = await m.db.model_sprzetu.create({ data: { id_kategorii: kat.id_kategorii, producent: 'Test', nazwa: 'Jeden', cena_za_dzien: 10 } });
    await m.db.egzemplarz.create({ data: { id_modelu: model.id_modelu, kod_inwentarzowy: 'T-1' } });
    const klienci = await Promise.all([1, 2, 3, 4, 5].map((i) => konto(`k${i}@test.pl`)));
    const termin = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10);
    const c = new m.WypozyczeniaController();
    const wyniki = await Promise.allSettled(
      klienci.map((k) => c.utworz({ dataOd: termin, dataDo: termin, pozycje: [{ idModelu: model.id_modelu }] }, { id: k.id_uzytkownika, rola: 'KLIENT' })),
    );
    expect(wyniki.filter((w) => w.status === 'fulfilled')).toHaveLength(1);
    expect(wyniki.filter((w) => w.status === 'rejected').map((w: any) => w.reason.getStatus())).toEqual([409, 409, 409, 409]);
  });

  it('lekcja: wolne sloty z grafiku, równoczesne rezerwacje tego samego slotu dają jedną lekcję', async () => {
    const ins = await konto('instr@test.pl', 'INSTRUKTOR');
    await m.db.instruktor.create({ data: { id_instruktora: ins.id_uzytkownika, stawka_godzinowa: 100 } });
    const dzien = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
    await m.db.$executeRaw`INSERT INTO dostepnosc_instruktora (id_instruktora, dzien, godz_od, godz_do) VALUES (${ins.id_uzytkownika}, ${dzien}::date, '09:00', '12:00')`;

    const sloty = await m.wolneTerminy([ins.id_uzytkownika], new Date(dzien), new Date(dzien), 60);
    expect(sloty).toHaveLength(5); // 9:00, 9:30, 10:00, 10:30, 11:00 (ostatni kończy się o 12:00)

    const klienci = await Promise.all([1, 2, 3].map((i) => konto(`l${i}@test.pl`)));
    const c = new m.LekcjeController();
    const start = sloty[1].start.toISOString();
    const wyniki = await Promise.allSettled(klienci.map((k) => c.utworz({ idInstruktora: ins.id_uzytkownika, start, czasMin: 60, poziom: 'POCZATKUJACY' }, { id: k.id_uzytkownika, rola: 'KLIENT' })));
    expect(wyniki.filter((w) => w.status === 'fulfilled')).toHaveLength(1);

    // 9:30–10:30 zajęte: znikają 9:00, 9:30 i 10:00 (nakładają się), zostają 10:30 i 11:00.
    const po = await m.wolneTerminy([ins.id_uzytkownika], new Date(dzien), new Date(dzien), 60);
    expect(po.map((s) => s.start.toISOString())).toEqual([sloty[3].start.toISOString(), sloty[4].start.toISOString()]);
  });

  it('ograniczenie w bazie odrzuca nakładające się lekcje nawet z pominięciem aplikacji', async () => {
    const [l] = await m.db.lekcja.findMany({ take: 1 });
    const nakladajaca = new Date(l.data_rozpoczecia.getTime() + 30 * 60_000);
    await expect(
      m.db.lekcja.create({ data: { id_instruktora: l.id_instruktora, id_klienta: l.id_klienta, data_rozpoczecia: nakladajaca, czas_trwania_min: 60, poziom: 'POCZATKUJACY', cena: 1 } }),
    ).rejects.toThrow(/lekcja_bez_nakladania/);
    // Anulowana lekcja nie blokuje terminu.
    await m.db.lekcja.update({ where: { id_lekcji: l.id_lekcji }, data: { status: 'ANULOWANA' } });
    await expect(m.db.lekcja.create({ data: { id_instruktora: l.id_instruktora, id_klienta: l.id_klienta, data_rozpoczecia: nakladajaca, czas_trwania_min: 60, poziom: 'POCZATKUJACY', cena: 1 } })).resolves.toBeTruthy();
  });
});
