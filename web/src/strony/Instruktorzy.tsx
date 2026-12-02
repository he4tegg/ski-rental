import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { JEZYKI, POZIOMY, SPECJALIZACJE, api, dataGodzina, godzina, t, useAuth, useDane, useKonfiguracja, zl } from '../api';

const dzis = () => new Date().toISOString().slice(0, 10);
const gwiazdki = (o: number) => '★'.repeat(Math.round(o)) + '☆'.repeat(5 - Math.round(o));
export const STATUSY_LEKCJI: Record<string, string> = {
  ZAREZERWOWANA: t('Czeka na potwierdzenie'),
  POTWIERDZONA: t('Potwierdzona'),
  ODBYTA: t('Odbyta'),
  ANULOWANA: t('Anulowana'),
  NIEOBECNOSC: t('Nieobecność'),
};

export function Ocena({ srednia, liczba }: { srednia: number | string; liczba: number }) {
  if (!liczba) return <span className="text-sm text-slate-600">{t('Nowy instruktor')}</span>;
  return (
    <span className="text-sm">
      <span className="text-amber-600" aria-hidden>{gwiazdki(Number(srednia))}</span> {Number(srednia).toFixed(1)} <span className="text-slate-600">({t('{n} opinii', { n: liczba })})</span>
    </span>
  );
}

// F-18: lista instruktorów z filtrami.
export function Instruktorzy() {
  const [q, setQ] = useSearchParams();
  const { dane, blad } = useDane<any[]>(`/instruktorzy?${q}`);
  const ustaw = (k: string, v: string) => {
    const n = new URLSearchParams(q);
    v ? n.set(k, v) : n.delete(k);
    setQ(n, { replace: true });
  };
  return (
    <div>
      <h1 className="text-2xl font-semibold mb-1">{t('Instruktorzy')}</h1>
      <p className="text-slate-600 mb-4">{t('Nie wiesz, kogo wybrać? Opisz w czacie, czego szukasz, a asystent zaproponuje trzy osoby na podstawie opinii.')}</p>
      <div className="karta mb-4 grid gap-3 sm:grid-cols-2 max-w-xl">
        <label>
          <span className="etykieta">{t('Specjalizacja')}</span>
          <select className="pole" value={q.get('specjalizacja') ?? ''} onChange={(e) => ustaw('specjalizacja', e.target.value)}>
            <option value="">{t('Wszystkie')}</option>
            {Object.entries(SPECJALIZACJE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label>
          <span className="etykieta">{t('Język')}</span>
          <select className="pole" value={q.get('jezyk') ?? ''} onChange={(e) => ustaw('jezyk', e.target.value)}>
            <option value="">{t('Dowolny')}</option>
            {Object.entries(JEZYKI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
      </div>
      {blad && <p className="blad">{blad}</p>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {dane?.map((i) => (
          <Link key={i.id_instruktora} to={`/instruktorzy/${i.id_instruktora}`} className="karta hover:border-sky-400">
            <div className="font-semibold">{i.uzytkownik.imie} {i.uzytkownik.nazwisko}</div>
            <Ocena srednia={i.srednia_ocena} liczba={i.liczba_opinii} />
            <p className="text-sm text-slate-600 my-2 line-clamp-3">{i.bio}</p>
            <div className="flex flex-wrap gap-1 text-xs">
              {i.specjalizacje.map((s: string) => <span key={s} className="rounded bg-sky-50 px-2 py-0.5 text-sky-900">{SPECJALIZACJE[s] ?? s}</span>)}
            </div>
            <div className="mt-2 flex justify-between text-sm">
              <span>{i.jezyki.map((j: string) => JEZYKI[j] ?? j).join(', ')}</span>
              <span>{zl(i.stawka_godzinowa)} / h</span>
            </div>
          </Link>
        ))}
      </div>
      {dane && !dane.length && <p>{t('Brak instruktorów dla wybranych filtrów.')}</p>}
    </div>
  );
}

// Klucz: przejście z jednego profilu na drugi (np. z karty w czacie) zaczyna z czystym formularzem.
export function Instruktor() {
  const { id } = useParams();
  const [q] = useSearchParams();
  return <ProfilInstruktora key={`${id}-${q.get('start')}`} />;
}

// Profil instruktora z opiniami i rezerwacją lekcji (F-18, F-20). Z karty rekomendacji przychodzą ?rekomendacja= i ?start=.
function ProfilInstruktora() {
  const { id } = useParams();
  const [q] = useSearchParams();
  const { ja } = useAuth();
  const nav = useNavigate();
  const { dane: i, blad } = useDane<any>(`/instruktorzy/${id}`);
  const { dane: opinie } = useDane<{ dane: any[]; lacznie: number }>(`/instruktorzy/${id}/opinie?rozmiar=50`);
  const startZKarty = q.get('start');
  const [dzien, setDzien] = useState(startZKarty ? new Date(startZKarty).toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' }) : dzis());
  const [czas, setCzas] = useState(60);
  const { dane: sloty } = useDane<string[]>(`/instruktorzy/${id}/wolne-terminy?dzien=${dzien}&czas=${czas}`);
  const [start, setStart] = useState(startZKarty ?? '');
  const [info, setInfo] = useState('');
  const [wysylanie, setWysylanie] = useState(false);
  useEffect(() => {
    if (sloty && start && !sloty.some((s) => new Date(s).getTime() === new Date(start).getTime())) setStart('');
  }, [sloty]);

  if (blad) return <p className="blad">{blad}</p>;
  if (!i) return null;

  const rezerwuj = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setWysylanie(true);
    try {
      const l = await api('/lekcje', {
        method: 'POST',
        body: { idInstruktora: i.id_instruktora, start, czasMin: czas, poziom: f.get('poziom'), liczbaUczestnikow: Number(f.get('uczestnicy')), ...(q.get('rekomendacja') && { idRekomendacji: Number(q.get('rekomendacja')) }) },
      });
      if (l.platnoscUrl) location.href = l.platnoscUrl;
      else nav('/lekcje?nowa=1');
    } catch (err) {
      setInfo((err as Error).message);
    } finally {
      setWysylanie(false);
    }
  };
  const cechy: string[] = i.profil_ai_instruktora?.cechy ?? [];

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="lg:col-span-2 space-y-4">
        <div className="karta">
          <Link to="/instruktorzy" className="text-sm underline">← {t('Instruktorzy')}</Link>
          <h1 className="text-2xl font-semibold mt-2">{i.uzytkownik.imie} {i.uzytkownik.nazwisko}</h1>
          <Ocena srednia={i.srednia_ocena} liczba={i.liczba_opinii} />
          <p className="my-2">{i.bio}</p>
          <p className="text-sm text-slate-700">
            {i.specjalizacje.map((s: string) => SPECJALIZACJE[s] ?? s).join(', ')} · {i.jezyki.map((j: string) => JEZYKI[j] ?? j).join(', ')} · {zl(i.stawka_godzinowa)} / h
            {i.stopien_uprawnien && ` · ${i.stopien_uprawnien}`}
          </p>
          {i.profil_ai_instruktora?.podsumowanie && (
            <div className="mt-3 rounded-md bg-sky-50 p-3 text-sm">
              <div className="font-medium mb-1">{t('Co piszą kursanci (podsumowanie AI)')}</div>
              <p>{i.profil_ai_instruktora.podsumowanie}</p>
              {!!cechy.length && <div className="mt-2 flex flex-wrap gap-1">{cechy.map((c) => <span key={c} className="rounded bg-white px-2 py-0.5 text-xs">{c}</span>)}</div>}
            </div>
          )}
        </div>
        <section className="karta">
          <h2 className="font-semibold mb-2">{t('Opinie')} ({opinie?.lacznie ?? 0})</h2>
          <div className="space-y-3">
            {opinie?.dane.map((o) => (
              <div key={o.id_opinii} className="border-b border-slate-100 pb-2 last:border-0">
                <div className="text-sm"><span className="text-amber-600" aria-label={t('{n} na 5', { n: o.ocena })}>{gwiazdki(o.ocena)}</span> · {o.autor}</div>
                <p className="text-sm">{o.tresc}</p>
                {o.odpowiedz_instruktora && <p className="mt-1 ml-4 text-sm text-slate-600 border-l-2 border-slate-200 pl-2">{t('Odpowiedź instruktora')}: {o.odpowiedz_instruktora}</p>}
              </div>
            ))}
          </div>
        </section>
      </div>

      <form onSubmit={rezerwuj} className="karta space-y-3 h-fit">
        <h2 className="font-semibold">{t('Zarezerwuj lekcję')}</h2>
        <div className="grid grid-cols-2 gap-2">
          <label><span className="etykieta">{t('Dzień')}</span><input type="date" className="pole" min={dzis()} value={dzien} onChange={(e) => setDzien(e.target.value)} /></label>
          <label>
            <span className="etykieta">{t('Czas')}</span>
            <select className="pole" value={czas} onChange={(e) => setCzas(Number(e.target.value))}>
              {[60, 90, 120, 180].map((m) => <option key={m} value={m}>{m} min</option>)}
            </select>
          </label>
        </div>
        <fieldset>
          <legend className="etykieta">{t('Godzina')}</legend>
          <div className="flex flex-wrap gap-1">
            {sloty?.map((s) => (
              <button type="button" key={s} onClick={() => setStart(s)} aria-pressed={start === s} className={`rounded border px-2 py-1 text-sm ${start === s ? 'border-sky-700 bg-sky-50' : 'border-slate-300'}`}>
                {godzina(s)}
              </button>
            ))}
          </div>
          {sloty && !sloty.length && <p className="text-sm text-slate-600">{t('Brak wolnych terminów tego dnia.')}</p>}
        </fieldset>
        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className="etykieta">{t('Poziom')}</span>
            <select name="poziom" className="pole">{Object.entries(POZIOMY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </label>
          <label><span className="etykieta">{t('Uczestnicy')}</span><input name="uczestnicy" type="number" min={1} max={6} defaultValue={1} className="pole" /></label>
        </div>
        <p className="text-xs text-slate-600">{t('Cena: stawka × czas, każdy kolejny uczestnik +25%.')}</p>
        {start && <p className="text-sm">{dataGodzina(start)}</p>}
        {info && <p className="blad">{info}</p>}
        {ja?.rola === 'KLIENT' ? (
          <button className="btn w-full" disabled={!start || wysylanie}>{t('Zarezerwuj')}</button>
        ) : !ja ? (
          <Link to="/logowanie" className="btn w-full">{t('Zaloguj się, aby zarezerwować')}</Link>
        ) : null}
      </form>
    </div>
  );
}

// Lekcje klienta: płatność, anulowanie, notatka instruktora i opinia (F-24).
export function MojeLekcje() {
  const [q] = useSearchParams();
  const { dane, blad, odswiez } = useDane<any[]>('/lekcje/moje');
  const konf = useKonfiguracja();
  const [info, setInfo] = useState<{ ok: boolean; t: string } | null>(null);
  const [opinia, setOpinia] = useState<number | null>(null);
  const akcja = async (f: () => Promise<any>, ok: string) => {
    try {
      await f();
      setInfo({ ok: true, t: ok });
      odswiez();
    } catch (e) {
      setInfo({ ok: false, t: (e as Error).message });
    }
  };
  const zaplac = (id: number) => akcja(async () => (location.href = (await api('/platnosci/sesje', { method: 'POST', body: { idLekcji: id } })).url), '');
  const wyslijOpinie = (e: FormEvent<HTMLFormElement>, id: number) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    akcja(() => api(`/lekcje/${id}/opinia`, { method: 'POST', body: { ocena: Number(f.get('ocena')), tresc: f.get('tresc') } }), t('Dziękujemy! Opinia pojawi się po sprawdzeniu przez administratora.')).then(() => setOpinia(null));
  };

  return (
    <div>
      <h1 className="text-2xl font-semibold mb-4">{t('Moje lekcje')}</h1>
      {q.get('nowa') && <p className="ok mb-4">{t('Lekcja zarezerwowana. Instruktor potwierdzi ją w ciągu doby.')}</p>}
      {q.get('platnosc') === 'ok' && <p className="ok mb-4">{t('Płatność przyjęta. Instruktor potwierdzi lekcję w ciągu doby.')}</p>}
      {q.get('platnosc') === 'anulowana' && <p className="blad mb-4">{t('Płatność przerwana. Możesz zapłacić ponownie w ciągu 30 minut, potem rezerwacja wygaśnie.')}</p>}
      {(blad || info) && <p className={info?.ok ? 'ok mb-4' : 'blad mb-4'}>{blad || info?.t}</p>}
      {dane && !dane.length && <p>{t('Nie masz jeszcze lekcji.')} <Link to="/instruktorzy" className="underline">{t('Wybierz instruktora.')}</Link></p>}
      <div className="space-y-3">
        {dane?.map((l) => {
          const oplacona = l.platnosc.some((p: any) => p.status === 'ZAKONCZONA');
          return (
            <div key={l.id_lekcji} className="karta">
              <div className="flex flex-wrap justify-between gap-2">
                <span className="font-semibold">{dataGodzina(l.data_rozpoczecia)}, {l.czas_trwania_min} min</span>
                <span className="text-sm rounded bg-slate-100 px-2">{STATUSY_LEKCJI[l.status]}</span>
              </div>
              <p className="text-sm">
                {t('Instruktor')}: <Link to={`/instruktorzy/${l.id_instruktora}`} className="underline">{l.instruktor.uzytkownik.imie} {l.instruktor.uzytkownik.nazwisko}</Link> · {POZIOMY[l.poziom]} · {t('{n} os.', { n: l.liczba_uczestnikow })} · {zl(l.cena)}
                {oplacona ? ` · ${t('opłacona')}` : l.platnosc.some((p: any) => p.status === 'ZWROCONA') ? ` · ${t('zwrócono płatność')}` : ''}
              </p>
              {l.notatka_instruktora && <p className="mt-2 text-sm rounded bg-slate-50 p-2">{t('Notatka instruktora')}: {l.notatka_instruktora}</p>}
              <div className="mt-2 flex flex-wrap gap-2">
                {l.status === 'ZAREZERWOWANA' && konf?.platnosci && !oplacona && <button className="btn" onClick={() => zaplac(l.id_lekcji)}>{t('Zapłać')}</button>}
                {['ZAREZERWOWANA', 'POTWIERDZONA'].includes(l.status) && (
                  <button
                    className="btn-jasny"
                    onClick={() => confirm(new Date(l.data_rozpoczecia).getTime() - Date.now() >= 864e5 ? t('Anulować lekcję? Płatność zostanie zwrócona.') : t('Do lekcji zostało mniej niż 24 godziny, płatność nie zostanie zwrócona. Anulować?')) && akcja(() => api(`/lekcje/${l.id_lekcji}/anuluj`, { method: 'POST' }), t('Lekcja anulowana.'))}
                  >
                    {t('Anuluj')}
                  </button>
                )}
                {l.status === 'ODBYTA' && !l.opinia && opinia !== l.id_lekcji && <button className="btn" onClick={() => setOpinia(l.id_lekcji)}>{t('Wystaw opinię')}</button>}
                {l.opinia && <span className="text-sm text-slate-600">{t('Twoja ocena')}: {l.opinia.ocena}/5{l.opinia.status === 'OCZEKUJE' && ` (${t('czeka na publikację')})`}</span>}
              </div>
              {opinia === l.id_lekcji && (
                <form onSubmit={(e) => wyslijOpinie(e, l.id_lekcji)} className="mt-3 space-y-2">
                  <fieldset className="flex gap-3 text-sm">
                    <legend className="etykieta">{t('Ocena')}</legend>
                    {[1, 2, 3, 4, 5].map((n) => <label key={n}><input type="radio" name="ocena" value={n} defaultChecked={n === 5} required /> {n}</label>)}
                  </fieldset>
                  <label className="block"><span className="etykieta">{t('Opinia (20–2000 znaków)')}</span><textarea name="tresc" required minLength={20} maxLength={2000} className="pole h-24" /></label>
                  <div className="flex gap-2"><button className="btn">{t('Wyślij opinię')}</button><button type="button" className="btn-jasny" onClick={() => setOpinia(null)}>{t('Anuluj')}</button></div>
                </form>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
