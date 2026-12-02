import { useState, type FormEvent } from 'react';
import { NavLink, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { api, data, t, useDane, zl } from '../api';
import { STATUSY } from './Klient';

const dzis = () => new Date().toISOString().slice(0, 10);

export default function Pracownik() {
  const zakladka = ({ isActive }: { isActive: boolean }) => (isActive ? 'btn' : 'btn-jasny');
  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-4">
        <NavLink to="/pracownik" end className={zakladka}>{t('Rezerwacje')}</NavLink>
        <NavLink to="/pracownik/na-miejscu" className={zakladka}>{t('Wypożyczenie na miejscu')}</NavLink>
        <NavLink to="/pracownik/egzemplarze" className={zakladka}>{t('Magazyn')}</NavLink>
        <NavLink to="/pracownik/serwis" className={zakladka}>{t('Serwis')}</NavLink>
      </div>
      <Routes>
        <Route index element={<Wyszukiwanie />} />
        <Route path="rezerwacja/:id" element={<Obsluga />} />
        <Route path="na-miejscu" element={<NaMiejscu />} />
        <Route path="egzemplarze" element={<Magazyn />} />
        <Route path="serwis" element={<Serwis />} />
      </Routes>
    </div>
  );
}

function Wyszukiwanie() {
  const [szukaj, setSzukaj] = useState('');
  const [fraza, setFraza] = useState('');
  const { dane, blad } = useDane<any[]>(`/rezerwacje-sprzetu?szukaj=${encodeURIComponent(fraza)}`);
  const nav = useNavigate();
  return (
    <div>
      <form onSubmit={(e) => (e.preventDefault(), setFraza(szukaj))} className="flex gap-2 mb-4 max-w-lg">
        <input className="pole" placeholder={t('Kod (R-000012), nazwisko, telefon lub e-mail')} value={szukaj} onChange={(e) => setSzukaj(e.target.value)} />
        <button className="btn">{t('Szukaj')}</button>
      </form>
      {!fraza && <p className="text-sm text-slate-600 mb-2">{t('Aktywne rezerwacje:')}</p>}
      {blad && <p className="blad">{blad}</p>}
      <table className="tabela karta">
        <thead><tr><th>{t('Kod')}</th><th>{t('Klient')}</th><th>{t('Termin')}</th><th>{t('Status')}</th><th>{t('Pozycje')}</th></tr></thead>
        <tbody>
          {dane?.map((r) => (
            <tr key={r.id_rezerwacji} className="cursor-pointer hover:bg-sky-50" onClick={() => nav(`/pracownik/rezerwacja/${r.id_rezerwacji}`)}>
              <td className="font-medium">{r.kod}</td>
              <td>{r.klient.imie} {r.klient.nazwisko}<div className="text-xs text-slate-500">{r.klient.telefon}</div></td>
              <td>{data(r.data_od)} – {data(r.data_do)}</td>
              <td>{STATUSY[r.status]}</td>
              <td>{r.pozycja_rezerwacji.length}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {dane && !dane.length && <p className="mt-2">{t('Brak wyników.')}</p>}
    </div>
  );
}

function Obsluga() {
  const { id } = useParams();
  const { dane: r, blad, odswiez } = useDane<any>(`/rezerwacje-sprzetu/${id}`);
  const [przypisane, setPrzypisane] = useState<Record<number, number>>({});
  const [szkody, setSzkody] = useState<Record<number, { opis: string; oplata: string }>>({});
  const [info, setInfo] = useState<{ ok: boolean; t: string } | null>(null);
  const [rozliczenie, setRozliczenie] = useState<any>(null);

  if (blad) return <p className="blad">{blad}</p>;
  if (!r) return null;
  const akcja = async (f: () => Promise<any>, ok: string) => {
    try {
      const w = await f();
      if (w?.rozliczenie) setRozliczenie(w.rozliczenie);
      setInfo({ ok: true, t: ok });
      odswiez();
    } catch (e) {
      setInfo({ ok: false, t: (e as Error).message });
    }
  };
  const doWydania = ['UTWORZONA', 'OPLACONA'].includes(r.status);

  return (
    <div className="karta max-w-3xl space-y-3">
      <div className="flex flex-wrap justify-between gap-2">
        <h1 className="text-xl font-semibold">{r.kod} · {STATUSY[r.status]}</h1>
        <span>{data(r.data_od)} – {data(r.data_do)}</span>
      </div>
      <p className="text-sm">{r.klient.imie} {r.klient.nazwisko}, {r.klient.email}{r.klient.telefon && `, tel. ${r.klient.telefon}`} · kwota z kaucją {zl(r.kwota_calkowita)}</p>
      <table className="tabela">
        <thead><tr><th>{t('Model')}</th><th>{t('Zalecany rozmiar')}</th><th>{t('Egzemplarz')}</th>{r.status === 'WYDANA' && <th>{t('Uszkodzenie')}</th>}</tr></thead>
        <tbody>
          {r.pozycja_rezerwacji.map((p: any) => (
            <tr key={p.id_pozycji}>
              <td>{p.model_sprzetu.producent} {p.model_sprzetu.nazwa}</td>
              <td>{p.rozmiar_zalecany ?? '—'}</td>
              <td>
                {doWydania ? (
                  <select className="pole" value={przypisane[p.id_pozycji] ?? ''} onChange={(e) => setPrzypisane({ ...przypisane, [p.id_pozycji]: Number(e.target.value) })}>
                    <option value="">{t('wybierz…')}</option>
                    {p.wolneEgzemplarze?.map((e: any) => (
                      <option key={e.id_egzemplarza} value={e.id_egzemplarza}>{e.kod_inwentarzowy} ({e.dlugosc_cm ? `${e.dlugosc_cm} cm` : e.rozmiar ?? 'uniw.'})</option>
                    ))}
                  </select>
                ) : (
                  p.egzemplarz?.kod_inwentarzowy ?? '—'
                )}
              </td>
              {r.status === 'WYDANA' && (
                <td className="space-y-1">
                  <input className="pole" placeholder={t('opis (puste = sprawny)')} value={szkody[p.id_egzemplarza]?.opis ?? ''} onChange={(e) => setSzkody({ ...szkody, [p.id_egzemplarza]: { oplata: szkody[p.id_egzemplarza]?.oplata ?? '0', opis: e.target.value } })} />
                  {szkody[p.id_egzemplarza]?.opis && (
                    <input className="pole" type="number" min={0} placeholder={t('opłata zł')} value={szkody[p.id_egzemplarza].oplata} onChange={(e) => setSzkody({ ...szkody, [p.id_egzemplarza]: { ...szkody[p.id_egzemplarza], oplata: e.target.value } })} />
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {info && <p className={info.ok ? 'ok' : 'blad'}>{info.t}</p>}
      {rozliczenie && (
        <p className="text-sm">
          Kaucja {zl(rozliczenie.kaucja)} − zwłoka {zl(rozliczenie.oplataZwloka)} ({rozliczenie.dniZwloki} dni) − szkody {zl(rozliczenie.oplataSzkody)} ={' '}
          <b>{rozliczenie.doZwrotuZKaucji >= 0 ? `do zwrotu ${zl(rozliczenie.doZwrotuZKaucji)}` : `dopłata ${zl(-rozliczenie.doZwrotuZKaucji)}`}</b>
        </p>
      )}
      <div className="flex gap-2">
        {doWydania && (
          <>
            <button
              className="btn"
              onClick={() =>
                akcja(
                  () => api(`/rezerwacje-sprzetu/${id}/wydanie`, { method: 'POST', body: { egzemplarze: Object.entries(przypisane).map(([idPozycji, idEgzemplarza]) => ({ idPozycji: Number(idPozycji), idEgzemplarza })) } }),
                  t('Sprzęt wydany. Ustaw wiązania; jeśli rezerwacja nie jest opłacona, pobierz płatność.'),
                )
              }
            >
              Wydaj sprzęt
            </button>
            <button className="btn-jasny" onClick={() => confirm(t('Anulować rezerwację?')) && akcja(() => api(`/rezerwacje-sprzetu/${id}/anuluj`, { method: 'POST' }), 'Rezerwacja anulowana.')}>{t('Anuluj')}</button>
          </>
        )}
        {r.status === 'WYDANA' && (
          <button
            className="btn"
            onClick={() =>
              akcja(
                () =>
                  api(`/rezerwacje-sprzetu/${id}/zwrot`, {
                    method: 'POST',
                    body: { uszkodzenia: Object.entries(szkody).filter(([, s]) => s.opis.trim()).map(([idE, s]) => ({ idEgzemplarza: Number(idE), opis: s.opis, oplata: Number(s.oplata) || 0 })) },
                  }),
                t('Zwrot przyjęty.'),
              )
            }
          >
            Przyjmij zwrot
          </button>
        )}
      </div>
    </div>
  );
}

function NaMiejscu() {
  const { dane: modele } = useDane<{ dane: any[] }>('/sprzet/modele?rozmiar=100');
  const [pozycje, setPozycje] = useState<{ idModelu: number; rozmiar: string }[]>([]);
  const [blad, setBlad] = useState('');
  const nav = useNavigate();
  const wyslij = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    try {
      const r = await api('/rezerwacje-sprzetu', {
        method: 'POST',
        body: {
          dataOd: dzis(),
          dataDo: f.dataDo,
          klient: { email: f.email, imie: f.imie, nazwisko: f.nazwisko, telefon: f.telefon || undefined },
          pozycje: pozycje.map((p) => ({ idModelu: p.idModelu, rozmiar: p.rozmiar || null })),
        },
      });
      nav(`/pracownik/rezerwacja/${r.id_rezerwacji}`);
    } catch (err) {
      setBlad((err as Error).message);
    }
  };
  return (
    <form onSubmit={wyslij} className="karta max-w-2xl space-y-3">
      <h1 className="text-xl font-semibold">{t('Wypożyczenie bez rezerwacji')}</h1>
      <div className="grid grid-cols-2 gap-2">
        <input name="imie" required placeholder={t('Imię')} className="pole" />
        <input name="nazwisko" required placeholder={t('Nazwisko')} className="pole" />
        <input name="email" type="email" required placeholder={t('E-mail')} className="pole" />
        <input name="telefon" placeholder={t('Telefon')} className="pole" />
      </div>
      <label className="block max-w-xs"><span className="etykieta">{t('Zwrot do')}</span><input name="dataDo" type="date" required min={dzis()} defaultValue={dzis()} className="pole" /></label>
      {pozycje.map((p, i) => (
        <div key={i} className="flex gap-2">
          <select className="pole" value={p.idModelu} onChange={(e) => setPozycje(pozycje.map((x, j) => (j === i ? { ...x, idModelu: Number(e.target.value) } : x)))}>
            {modele?.dane.map((m) => <option key={m.id_modelu} value={m.id_modelu}>{m.kategoria_sprzetu.nazwa}: {m.producent} {m.nazwa}</option>)}
          </select>
          <input className="pole w-28" placeholder={t('rozmiar')} value={p.rozmiar} onChange={(e) => setPozycje(pozycje.map((x, j) => (j === i ? { ...x, rozmiar: e.target.value } : x)))} />
          <button type="button" className="btn-jasny" onClick={() => setPozycje(pozycje.filter((_, j) => j !== i))}>✕</button>
        </div>
      ))}
      <button type="button" className="btn-jasny" disabled={!modele} onClick={() => setPozycje([...pozycje, { idModelu: modele!.dane[0].id_modelu, rozmiar: '' }])}>{t('+ Dodaj pozycję')}</button>
      <p className="text-xs text-slate-500">{t('Rozmiar: długość w cm (narty, kijki, deska) albo rozmiar (buty, kask). Puste pole = rozmiar z profilu klienta lub uniwersalny.')}</p>
      {blad && <p className="blad">{blad}</p>}
      <button className="btn" disabled={!pozycje.length}>{t('Utwórz i przejdź do wydania')}</button>
    </form>
  );
}

const STANY = ['DOSTEPNY', 'WYPOZYCZONY', 'W_SERWISIE', 'WYCOFANY'];

function Magazyn() {
  const { dane: modele } = useDane<{ dane: any[] }>('/sprzet/modele?rozmiar=100&wszystkie=1');
  const { dane, blad, odswiez } = useDane<any[]>('/sprzet/egzemplarze');
  const [info, setInfo] = useState('');
  const zmien = (id: number, stan: string) => api(`/sprzet/egzemplarze/${id}`, { method: 'PATCH', body: { stan } }).then(odswiez).catch((e) => setInfo(e.message));
  const dodaj = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    try {
      await api('/sprzet/egzemplarze', {
        method: 'POST',
        body: { id_modelu: Number(f.id_modelu), kod_inwentarzowy: f.kod, rozmiar: f.rozmiar || null, dlugosc_cm: f.dlugosc ? Number(f.dlugosc) : null },
      });
      (e.target as HTMLFormElement).reset();
      setInfo('');
      odswiez();
    } catch (err) {
      setInfo((err as Error).message);
    }
  };
  return (
    <div className="space-y-4">
      <form onSubmit={dodaj} className="karta flex flex-wrap gap-2 items-end">
        <select name="id_modelu" className="pole max-w-xs">{modele?.dane.map((m) => <option key={m.id_modelu} value={m.id_modelu}>{m.producent} {m.nazwa}</option>)}</select>
        <input name="kod" required placeholder={t('Kod inwentarzowy')} className="pole max-w-40" />
        <input name="dlugosc" type="number" placeholder={t('Długość cm')} className="pole max-w-28" />
        <input name="rozmiar" placeholder={t('Rozmiar')} className="pole max-w-24" />
        <button className="btn">{t('Dodaj egzemplarz')}</button>
      </form>
      {(blad || info) && <p className="blad">{blad || info}</p>}
      <table className="tabela karta">
        <thead><tr><th>{t('Kod')}</th><th>{t('Model')}</th><th>{t('Rozmiar')}</th><th>{t('Stan')}</th></tr></thead>
        <tbody>
          {dane?.map((e) => (
            <tr key={e.id_egzemplarza}>
              <td>{e.kod_inwentarzowy}</td>
              <td>{e.model_sprzetu.producent} {e.model_sprzetu.nazwa}</td>
              <td>{e.dlugosc_cm ? `${e.dlugosc_cm} cm` : e.rozmiar ?? '—'}</td>
              <td>
                <select className="pole" value={e.stan} onChange={(x) => zmien(e.id_egzemplarza, x.target.value)}>
                  {STANY.map((s) => <option key={s}>{s}</option>)}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const STATUSY_ZGL: Record<string, string> = { OTWARTE: t('Otwarte'), W_NAPRAWIE: t('W naprawie'), ZAMKNIETE: t('Zamknięte') };

// F-10, proces P4: zgłoszenia serwisowe (z przeglądu magazynu albo ze zwrotu ze szkodą).
function Serwis() {
  const [status, setStatus] = useState('');
  const { dane, odswiez } = useDane<any[]>(`/serwis/zgloszenia${status ? `?status=${status}` : ''}`);
  const { dane: egz } = useDane<any[]>('/sprzet/egzemplarze');
  const [info, setInfo] = useState<{ ok: boolean; t: string } | null>(null);
  const akcja = (f: () => Promise<any>, ok: string) => f().then(() => (setInfo({ ok: true, t: ok }), odswiez())).catch((e) => setInfo({ ok: false, t: e.message }));
  const zglos = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const form = e.currentTarget;
    akcja(() => api('/serwis/zgloszenia', { method: 'POST', body: { idEgzemplarza: Number(f.get('egz')), opis: f.get('opis') } }).then(() => form.reset()), t('Zgłoszenie utworzone, egzemplarz trafił do serwisu.'));
  };
  const zmien = (id: number, body: object) => akcja(() => api(`/serwis/zgloszenia/${id}`, { method: 'PATCH', body }), t('Zapisano.'));
  return (
    <div className="space-y-4">
      <form onSubmit={zglos} className="karta flex flex-wrap gap-2 items-end">
        <label className="grow max-w-xs"><span className="etykieta">{t('Egzemplarz')}</span>
          <select name="egz" className="pole">{egz?.filter((e) => e.stan === 'DOSTEPNY').map((e) => <option key={e.id_egzemplarza} value={e.id_egzemplarza}>{e.kod_inwentarzowy} · {e.model_sprzetu.producent} {e.model_sprzetu.nazwa}</option>)}</select>
        </label>
        <label className="grow"><span className="etykieta">{t('Opis uszkodzenia')}</span><input name="opis" required minLength={3} className="pole" /></label>
        <button className="btn">{t('Zgłoś uszkodzenie')}</button>
      </form>
      {info && <p className={info.ok ? 'ok' : 'blad'}>{info.t}</p>}
      <select className="pole max-w-48" value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t('Status')}>
        <option value="">{t('Otwarte i w naprawie')}</option><option value="ZAMKNIETE">{t('Zamknięte')}</option>
      </select>
      <table className="tabela karta">
        <thead><tr><th>{t('Egzemplarz')}</th><th>{t('Uszkodzenie')}</th><th>{t('Opłata')}</th><th>{t('Zgłoszono')}</th><th>{t('Status')}</th><th /></tr></thead>
        <tbody>
          {dane?.map((z) => (
            <tr key={z.id_zgloszenia}>
              <td>{z.egzemplarz.kod_inwentarzowy}<div className="text-xs text-slate-600">{z.egzemplarz.model_sprzetu.producent} {z.egzemplarz.model_sprzetu.nazwa}</div></td>
              <td>{z.opis_uszkodzenia}</td>
              <td>{Number(z.oplata_za_szkode) ? zl(z.oplata_za_szkode) : '—'}</td>
              <td>{data(z.data_zgloszenia)}<div className="text-xs text-slate-600">{z.uzytkownik.imie} {z.uzytkownik.nazwisko}</div></td>
              <td>{STATUSY_ZGL[z.status]}</td>
              <td className="space-x-1 whitespace-nowrap">
                {z.status === 'OTWARTE' && <button className="btn-jasny" onClick={() => zmien(z.id_zgloszenia, { status: 'W_NAPRAWIE' })}>{t('W naprawie')}</button>}
                {z.status !== 'ZAMKNIETE' && (
                  <>
                    <button className="btn" onClick={() => zmien(z.id_zgloszenia, { status: 'ZAMKNIETE', wynik: 'DOSTEPNY' })}>{t('Naprawiony')}</button>
                    <button className="btn-jasny" onClick={() => confirm(t('Wycofać egzemplarz z użytku?')) && zmien(z.id_zgloszenia, { status: 'ZAMKNIETE', wynik: 'WYCOFANY' })}>{t('Wycofaj')}</button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {dane && !dane.length && <p>{t('Brak zgłoszeń.')}</p>}
    </div>
  );
}
