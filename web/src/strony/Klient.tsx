import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { POZIOMY, api, data, t, useAuth, useDane, useKonfiguracja, zl } from '../api';

export const STATUSY: Record<string, string> = { UTWORZONA: t('Zarezerwowana'), OPLACONA: t('Opłacona'), WYDANA: t('Wydana'), ZWROCONA: t('Zwrócona'), ANULOWANA: t('Anulowana') };

export function MojeRezerwacje() {
  const [q] = useSearchParams();
  const { dane, blad, odswiez } = useDane<any[]>('/rezerwacje-sprzetu/moje');
  const [bladAkcji, setBladAkcji] = useState('');
  const konf = useKonfiguracja();
  const zaplac = (id: number) =>
    api('/platnosci/sesje', { method: 'POST', body: { idRezerwacji: id } })
      .then((d) => (location.href = d.url))
      .catch((e) => setBladAkcji(e.message));
  const anuluj = async (id: number, od: string) => {
    if (!confirm(new Date(od).getTime() - Date.now() >= 864e5 ? t('Anulować rezerwację? Płatność online zostanie zwrócona.') : t('Do odbioru zostało mniej niż 24 godziny, płatność online nie zostanie zwrócona. Anulować?'))) return;
    try {
      await api(`/rezerwacje-sprzetu/${id}/anuluj`, { method: 'POST' });
      odswiez();
    } catch (e) {
      setBladAkcji((e as Error).message);
    }
  };
  return (
    <div>
      <h1 className="text-2xl font-semibold mb-4">{t('Moje rezerwacje')}</h1>
      {q.get('nowa') && <p className="ok mb-4">{t('Rezerwacja {kod} utworzona. Podaj ten kod przy odbiorze sprzętu.', { kod: q.get('nowa')! })}</p>}
      {q.get('platnosc') === 'ok' && <p className="ok mb-4">{t('Płatność przyjęta. Potwierdzenie z kodem rezerwacji wysłaliśmy e-mailem.')}</p>}
      {q.get('platnosc') === 'anulowana' && <p className="blad mb-4">{t('Płatność przerwana. Możesz zapłacić ponownie w ciągu 30 minut, potem rezerwacja wygaśnie.')}</p>}
      {(blad || bladAkcji) && <p className="blad mb-4">{blad || bladAkcji}</p>}
      {dane && !dane.length && <p>{t('Nie masz jeszcze rezerwacji.')}</p>}
      <div className="space-y-3">
        {dane?.map((r) => (
          <div key={r.id_rezerwacji} className="karta">
            <div className="flex flex-wrap justify-between gap-2">
              <span className="font-semibold">{r.kod}</span>
              <span>{data(r.data_od)} – {data(r.data_do)}</span>
              <span className="text-sm rounded bg-slate-100 px-2">{STATUSY[r.status]}</span>
            </div>
            <ul className="text-sm my-2">
              {r.pozycja_rezerwacji.map((p: any) => (
                <li key={p.id_pozycji}>{p.model_sprzetu.producent} {p.model_sprzetu.nazwa}{p.rozmiar_zalecany && `, ${t('rozmiar')} ${p.rozmiar_zalecany}`}</li>
              ))}
            </ul>
            <div className="flex justify-between items-center text-sm">
              <span>{t('Kwota z kaucją')}: {zl(r.kwota_calkowita)}</span>
              <span className="flex gap-2">
                {r.status === 'UTWORZONA' && konf?.platnosci && <button className="btn" onClick={() => zaplac(r.id_rezerwacji)}>{t('Zapłać online')}</button>}
                {['UTWORZONA', 'OPLACONA'].includes(r.status) && <button className="btn-jasny" onClick={() => anuluj(r.id_rezerwacji, r.data_od)}>{t('Anuluj')}</button>}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Profil() {
  const { dane, odswiez } = useDane<any>('/uzytkownicy/me');
  const [info, setInfo] = useState<{ ok: boolean; t: string } | null>(null);
  const [f, setF] = useState<any>(null);
  useEffect(() => {
    if (dane) setF({ imie: dane.imie, nazwisko: dane.nazwisko, telefon: dane.telefon ?? '', ...dane.profil_klienta });
  }, [dane]);
  if (!f) return null;
  const liczba = (v: any) => (v === '' || v == null ? null : Number(v));
  const wyslij = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api('/uzytkownicy/me', {
        method: 'PATCH',
        body: {
          imie: f.imie,
          nazwisko: f.nazwisko,
          telefon: f.telefon || null,
          profil: { wzrost_cm: liczba(f.wzrost_cm), waga_kg: liczba(f.waga_kg), rozmiar_buta_eu: liczba(f.rozmiar_buta_eu), poziom_jazdy: f.poziom_jazdy },
        },
      });
      setInfo({ ok: true, t: t('Zapisano.') });
      odswiez();
    } catch (err) {
      setInfo({ ok: false, t: (err as Error).message });
    }
  };
  const pole = (k: string, etykieta: string, typ = 'text', extra = {}) => (
    <label className="block">
      <span className="etykieta">{etykieta}</span>
      <input type={typ} className="pole" value={f[k] ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...extra} />
    </label>
  );
  return (
    <div className="space-y-4">
    <form onSubmit={wyslij} className="karta max-w-md space-y-3">
      <h1 className="text-xl font-semibold">{t('Mój profil')}</h1>
      <p className="text-sm text-slate-600">{dane.email}</p>
      {pole('imie', t('Imię'))}
      {pole('nazwisko', t('Nazwisko'))}
      {pole('telefon', t('Telefon'))}
      <h2 className="font-medium pt-2">{t('Dane do doboru sprzętu')}</h2>
      <div className="grid grid-cols-3 gap-2">
        {pole('wzrost_cm', t('Wzrost (cm)'), 'number', { min: 80, max: 230 })}
        {pole('waga_kg', t('Waga (kg)'), 'number', { min: 15, max: 200, step: 0.1 })}
        {pole('rozmiar_buta_eu', t('But (EU)'), 'number', { min: 15, max: 55, step: 0.5 })}
      </div>
      <label className="block">
        <span className="etykieta">{t('Poziom jazdy')}</span>
        <select className="pole" value={f.poziom_jazdy ?? 'POCZATKUJACY'} onChange={(e) => setF({ ...f, poziom_jazdy: e.target.value })}>
          {Object.entries(POZIOMY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      {info && <p className={info.ok ? 'ok' : 'blad'}>{info.t}</p>}
      <button className="btn">{t('Zapisz')}</button>
    </form>
    <UsunKonto />
    </div>
  );
}

// RODO: usunięcie konta wymaga hasła; historia zostaje zanonimizowana.
function UsunKonto() {
  const { wyloguj } = useAuth();
  const nav = useNavigate();
  const [otwarte, setOtwarte] = useState(false);
  const [blad, setBlad] = useState('');
  const usun = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!confirm(t('Na pewno usunąć konto? Tej operacji nie można cofnąć.'))) return;
    try {
      await api('/uzytkownicy/me', { method: 'DELETE', body: { haslo: new FormData(e.currentTarget).get('haslo') } });
      await wyloguj();
      nav('/');
    } catch (err) {
      setBlad((err as Error).message);
    }
  };
  if (!otwarte) return <button className="text-sm text-red-700 underline" onClick={() => setOtwarte(true)}>{t('Usuń konto')}</button>;
  return (
    <form onSubmit={usun} className="karta max-w-md space-y-3 border-red-200">
      <h2 className="font-semibold text-red-800">{t('Usuń konto')}</h2>
      <p className="text-sm">{t('Usuniemy Twoje dane osobowe i historię czatu. Rezerwacje i płatności zostaną w księgowości bez danych osobowych.')}</p>
      <label className="block"><span className="etykieta">{t('Hasło')}</span><input name="haslo" type="password" required autoComplete="current-password" className="pole" /></label>
      {blad && <p className="blad" role="alert">{blad}</p>}
      <button className="btn bg-red-700 hover:bg-red-800">{t('Usuń konto na zawsze')}</button>
    </form>
  );
}
