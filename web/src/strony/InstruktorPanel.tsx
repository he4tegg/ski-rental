import { useEffect, useState, type FormEvent } from 'react';
import { NavLink, Route, Routes } from 'react-router-dom';
import { JEZYKI, POZIOMY, SPECJALIZACJE, api, data, godzina, t, useDane } from '../api';
import { LOKALIZACJA } from '../i18n';
import { STATUSY_LEKCJI } from './Instruktorzy';

export default function InstruktorPanel() {
  const zakladka = ({ isActive }: { isActive: boolean }) => (isActive ? 'btn' : 'btn-jasny');
  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-4">
        <NavLink to="/instruktor" end className={zakladka}>{t('Grafik')}</NavLink>
        <NavLink to="/instruktor/dostepnosc" className={zakladka}>{t('Dostępność')}</NavLink>
        <NavLink to="/instruktor/opinie" className={zakladka}>{t('Opinie')}</NavLink>
        <NavLink to="/instruktor/profil" className={zakladka}>{t('Mój profil')}</NavLink>
        <NavLink to="/instruktor/artykuly" className={zakladka}>{t('Propozycje artykułów')}</NavLink>
      </div>
      <Routes>
        <Route index element={<Grafik />} />
        <Route path="dostepnosc" element={<Dostepnosc />} />
        <Route path="opinie" element={<OpinieOMnie />} />
        <Route path="profil" element={<ProfilInstruktora />} />
        <Route path="artykuly" element={<Propozycje />} />
      </Routes>
    </div>
  );
}

const dzienPl = (v: string | Date) => new Date(v).toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' });

// F-21–F-23: grafik dzień po dniu (widok na telefon), decyzje i oznaczanie lekcji.
function Grafik() {
  const { dane, blad, odswiez } = useDane<any[]>('/lekcje/moje');
  const [info, setInfo] = useState<{ ok: boolean; t: string } | null>(null);
  const [notatki, setNotatki] = useState<Record<number, string>>({});
  const akcja = async (id: number, co: string, body: object | undefined, ok: string) => {
    try {
      await api(`/lekcje/${id}/${co}`, { method: 'POST', body });
      setInfo({ ok: true, t: ok });
      odswiez();
    } catch (e) {
      setInfo({ ok: false, t: (e as Error).message });
    }
  };
  const aktywne = dane?.filter((l) => l.status !== 'ANULOWANA') ?? [];
  const dni = [...new Set(aktywne.map((l) => dzienPl(l.data_rozpoczecia)))];

  return (
    <div className="max-w-2xl">
      {(blad || info) && <p className={info?.ok ? 'ok mb-3' : 'blad mb-3'}>{blad || info?.t}</p>}
      {dane && !aktywne.length && <p>{t('Brak lekcji w najbliższych dniach.')}</p>}
      {dni.map((d) => (
        <section key={d} className="mb-5">
          <h2 className="font-semibold mb-2">{d === dzienPl(new Date()) ? t('Dziś') : new Date(d).toLocaleDateString(LOKALIZACJA, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
          <div className="space-y-2">
            {aktywne.filter((l) => dzienPl(l.data_rozpoczecia) === d).map((l) => {
              const minela = new Date(l.data_rozpoczecia) < new Date();
              return (
                <div key={l.id_lekcji} className="karta">
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold">{godzina(l.data_rozpoczecia)} · {l.czas_trwania_min} min</span>
                    <span className="text-xs rounded bg-slate-100 px-2 py-0.5">{STATUSY_LEKCJI[l.status]}</span>
                  </div>
                  <p className="text-sm">
                    {l.uzytkownik.imie} {l.uzytkownik.nazwisko} · {POZIOMY[l.poziom]} · {t('{n} os.', { n: l.liczba_uczestnikow })}
                    {l.uzytkownik.telefon && <> · <a href={`tel:${l.uzytkownik.telefon}`} className="underline">{l.uzytkownik.telefon}</a></>}
                  </p>
                  {l.notatka_instruktora && <p className="text-sm text-slate-600 mt-1">{t('Notatka')}: {l.notatka_instruktora}</p>}
                  <div className="mt-2 flex flex-wrap gap-2">
                    {l.status === 'ZAREZERWOWANA' && (
                      <>
                        <button className="btn" onClick={() => akcja(l.id_lekcji, 'potwierdzenie', undefined, t('Lekcja potwierdzona.'))}>{t('Potwierdź')}</button>
                        <button className="btn-jasny" onClick={() => confirm(t('Odrzucić lekcję? Klient dostanie zwrot.')) && akcja(l.id_lekcji, 'odrzucenie', undefined, t('Lekcja odrzucona.'))}>{t('Odrzuć')}</button>
                      </>
                    )}
                    {l.status === 'POTWIERDZONA' && minela && (
                      <div className="w-full space-y-2">
                        <textarea className="pole h-16" placeholder={t('Notatka o postępach kursanta (widzi ją klient)')} value={notatki[l.id_lekcji] ?? ''} onChange={(e) => setNotatki({ ...notatki, [l.id_lekcji]: e.target.value })} />
                        <div className="flex gap-2">
                          <button className="btn" onClick={() => akcja(l.id_lekcji, 'odbyta', { notatka: notatki[l.id_lekcji] }, t('Lekcja oznaczona jako odbyta.'))}>{t('Odbyta')}</button>
                          <button className="btn-jasny" onClick={() => akcja(l.id_lekcji, 'odbyta', { nieobecnosc: true, notatka: notatki[l.id_lekcji] }, t('Zapisano nieobecność.'))}>{t('Klient nie przyszedł')}</button>
                        </div>
                      </div>
                    )}
                    {l.status === 'POTWIERDZONA' && !minela && (
                      <button className="btn-jasny" onClick={() => confirm(t('Anulować lekcję? Klient dostanie zwrot.')) && akcja(l.id_lekcji, 'anuluj', undefined, t('Lekcja anulowana.'))}>{t('Anuluj')}</button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

// F-19: dostępność na 14 dni; każdy dzień to lista przedziałów godzin.
function Dostepnosc() {
  const dni = Array.from({ length: 14 }, (_, i) => new Date(Date.now() + i * 864e5).toISOString().slice(0, 10));
  const { dane, odswiez } = useDane<{ dzien: string; od: string; do: string }[]>(`/instruktorzy/me/dostepnosc?od=${dni[0]}&do=${dni[13]}`);
  const [sloty, setSloty] = useState<Record<string, { od: string; do: string }[]>>({});
  const [info, setInfo] = useState<{ ok: boolean; t: string } | null>(null);
  useEffect(() => {
    if (dane) setSloty(Object.fromEntries(dni.map((d) => [d, dane.filter((x) => x.dzien === d).map(({ od, do: doG }) => ({ od, do: doG }))])));
  }, [dane]);
  const zapisz = async (d: string) => {
    try {
      await api('/instruktorzy/me/dostepnosc', { method: 'PUT', body: { dzien: d, sloty: sloty[d] } });
      setInfo({ ok: true, t: t('Zapisano {d}.', { d: data(d) }) });
      odswiez();
    } catch (e) {
      setInfo({ ok: false, t: (e as Error).message });
    }
  };
  const zmien = (d: string, f: (s: { od: string; do: string }[]) => { od: string; do: string }[]) => setSloty({ ...sloty, [d]: f(sloty[d] ?? []) });
  return (
    <div className="max-w-2xl space-y-2">
      <p className="text-sm text-slate-600">{t('Klienci mogą rezerwować lekcje tylko w tych godzinach. Zmiana nie wpływa na już zarezerwowane lekcje.')}</p>
      {info && <p className={info.ok ? 'ok' : 'blad'}>{info.t}</p>}
      {dni.map((d) => (
        <div key={d} className="karta flex flex-wrap items-center gap-2">
          <span className="w-40 font-medium">{new Date(d).toLocaleDateString(LOKALIZACJA, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
          {(sloty[d] ?? []).map((s, i) => (
            <span key={i} className="flex items-center gap-1">
              <input type="time" step={1800} className="pole w-28" value={s.od} aria-label={t('Od')} onChange={(e) => zmien(d, (x) => x.map((y, j) => (j === i ? { ...y, od: e.target.value } : y)))} />–
              <input type="time" step={1800} className="pole w-28" value={s.do} aria-label={t('Do')} onChange={(e) => zmien(d, (x) => x.map((y, j) => (j === i ? { ...y, do: e.target.value } : y)))} />
              <button className="px-1" aria-label={t('Usuń przedział')} onClick={() => zmien(d, (x) => x.filter((_, j) => j !== i))}>✕</button>
            </span>
          ))}
          <button className="btn-jasny" onClick={() => zmien(d, (x) => [...x, { od: '09:00', do: '15:00' }])}>+ {t('godziny')}</button>
          <button className="btn ml-auto" onClick={() => zapisz(d)}>{t('Zapisz')}</button>
        </div>
      ))}
    </div>
  );
}

// F-26: odpowiedź na opinię o sobie.
function OpinieOMnie() {
  const { dane, odswiez } = useDane<any[]>('/instruktorzy/me/opinie');
  const [odp, setOdp] = useState<Record<number, string>>({});
  const [info, setInfo] = useState('');
  const wyslij = (id: number) =>
    api(`/opinie/${id}/odpowiedz`, { method: 'POST', body: { tresc: odp[id] } })
      .then(() => (setInfo(''), odswiez()))
      .catch((e) => setInfo(e.message));
  return (
    <div className="max-w-2xl space-y-3">
      {info && <p className="blad">{info}</p>}
      {dane && !dane.length && <p>{t('Nie masz jeszcze opublikowanych opinii.')}</p>}
      {dane?.map((o) => (
        <div key={o.id_opinii} className="karta">
          <div className="text-sm">{o.ocena}/5 · {o.autor} · {data(o.data_utworzenia)}</div>
          <p>{o.tresc}</p>
          {o.odpowiedz_instruktora ? (
            <p className="mt-1 text-sm text-slate-600 border-l-2 pl-2">{t('Twoja odpowiedź')}: {o.odpowiedz_instruktora}</p>
          ) : (
            <div className="mt-2 flex gap-2">
              <input className="pole" placeholder={t('Odpowiedz na opinię')} value={odp[o.id_opinii] ?? ''} onChange={(e) => setOdp({ ...odp, [o.id_opinii]: e.target.value })} />
              <button className="btn" disabled={!odp[o.id_opinii]?.trim()} onClick={() => wyslij(o.id_opinii)}>{t('Wyślij')}</button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function ProfilInstruktora() {
  const { dane, blad } = useDane<any>('/instruktorzy/me');
  const [f, setF] = useState<any>(null);
  const [info, setInfo] = useState<{ ok: boolean; t: string } | null>(null);
  useEffect(() => {
    if (dane) setF({ bio: dane.bio ?? '', jezyki: dane.jezyki, specjalizacje: dane.specjalizacje, stopien_uprawnien: dane.stopien_uprawnien ?? '' });
  }, [dane]);
  if (blad) return <p className="blad">{blad}</p>;
  if (!f) return null;
  const przelacz = (k: 'jezyki' | 'specjalizacje', v: string) => setF({ ...f, [k]: f[k].includes(v) ? f[k].filter((x: string) => x !== v) : [...f[k], v] });
  const zapisz = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api('/instruktorzy/me', { method: 'PATCH', body: { ...f, stopien_uprawnien: f.stopien_uprawnien || null } });
      setInfo({ ok: true, t: t('Zapisano.') });
    } catch (err) {
      setInfo({ ok: false, t: (err as Error).message });
    }
  };
  return (
    <form onSubmit={zapisz} className="karta max-w-xl space-y-3">
      <p className="text-sm">{t('Stawka godzinowa')}: <b>{dane.stawka_godzinowa} zł</b> ({t('ustala administrator')})</p>
      <label className="block"><span className="etykieta">{t('O mnie')}</span><textarea className="pole h-28" value={f.bio} onChange={(e) => setF({ ...f, bio: e.target.value })} /></label>
      <label className="block"><span className="etykieta">{t('Uprawnienia')}</span><input className="pole" value={f.stopien_uprawnien} onChange={(e) => setF({ ...f, stopien_uprawnien: e.target.value })} /></label>
      <fieldset><legend className="etykieta">{t('Języki')}</legend><div className="flex flex-wrap gap-3 text-sm">{Object.entries(JEZYKI).map(([k, v]) => <label key={k}><input type="checkbox" checked={f.jezyki.includes(k)} onChange={() => przelacz('jezyki', k)} /> {v}</label>)}</div></fieldset>
      <fieldset><legend className="etykieta">{t('Specjalizacje')}</legend><div className="flex flex-wrap gap-3 text-sm">{Object.entries(SPECJALIZACJE).map(([k, v]) => <label key={k}><input type="checkbox" checked={f.specjalizacje.includes(k)} onChange={() => przelacz('specjalizacje', k)} /> {v}</label>)}</div></fieldset>
      {info && <p className={info.ok ? 'ok' : 'blad'}>{info.t}</p>}
      <button className="btn">{t('Zapisz')}</button>
    </form>
  );
}

// F-29: instruktor proponuje artykuł; administrator go redaguje i publikuje.
function Propozycje() {
  const { dane: kategorie } = useDane<any[]>('/baza-wiedzy/kategorie');
  const { dane, odswiez } = useDane<{ dane: any[] }>('/baza-wiedzy/artykuly?moje=1&rozmiar=100');
  const [info, setInfo] = useState<{ ok: boolean; t: string } | null>(null);
  const wyslij = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api('/baza-wiedzy/artykuly', { method: 'POST', body: { idKategorii: Number(f.get('kat')), tytul: f.get('tytul'), tresc: f.get('tresc') } });
      (e.target as HTMLFormElement).reset();
      setInfo({ ok: true, t: t('Propozycja wysłana do administratora.') });
      odswiez();
    } catch (err) {
      setInfo({ ok: false, t: (err as Error).message });
    }
  };
  const STATUS: Record<string, string> = { PROPOZYCJA: t('Czeka na akceptację'), SZKIC: t('W redakcji'), OPUBLIKOWANY: t('Opublikowany'), ARCHIWALNY: t('Archiwalny') };
  return (
    <div className="max-w-3xl space-y-4">
      <form onSubmit={wyslij} className="karta space-y-3">
        <h2 className="font-semibold">{t('Zaproponuj artykuł do bazy wiedzy')}</h2>
        <select name="kat" className="pole">{kategorie?.map((k) => <option key={k.id_kategorii_wiedzy} value={k.id_kategorii_wiedzy}>{k.nazwa}</option>)}</select>
        <input name="tytul" required minLength={3} maxLength={200} placeholder={t('Tytuł')} className="pole" />
        <textarea name="tresc" required minLength={20} placeholder={t('Treść w Markdown')} className="pole h-48 font-mono" />
        {info && <p className={info.ok ? 'ok' : 'blad'}>{info.t}</p>}
        <button className="btn">{t('Wyślij propozycję')}</button>
      </form>
      <table className="tabela karta">
        <thead><tr><th>{t('Tytuł')}</th><th>{t('Status')}</th><th>{t('Zmieniono')}</th></tr></thead>
        <tbody>{dane?.dane.map((a) => <tr key={a.id_artykulu}><td>{a.tytul}</td><td>{STATUS[a.status]}</td><td>{data(a.data_modyfikacji)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
