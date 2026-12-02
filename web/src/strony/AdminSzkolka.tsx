import { useState } from 'react';
import { naglowki, t, useDane, api, data, zl } from '../api';

// F-25: kolejka moderacji opinii.
export function Opinie() {
  const [status, setStatus] = useState('OCZEKUJE');
  const { dane, odswiez } = useDane<{ dane: any[] }>(`/admin/opinie?rozmiar=100&status=${status}`);
  const [powody, setPowody] = useState<Record<number, string>>({});
  const [info, setInfo] = useState('');
  const zmien = (id: number, body: object) => api(`/admin/opinie/${id}/status`, { method: 'PATCH', body }).then(() => (setInfo(''), odswiez())).catch((e) => setInfo(e.message));
  return (
    <div className="space-y-3">
      <select className="pole max-w-48" value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="OCZEKUJE">{t('Do moderacji')}</option><option value="OPUBLIKOWANA">{t('Opublikowane')}</option><option value="UKRYTA">{t('Ukryte')}</option>
      </select>
      {info && <p className="blad">{info}</p>}
      {dane && !dane.dane.length && <p>{t('Brak opinii.')}</p>}
      {dane?.dane.map((o) => (
        <div key={o.id_opinii} className="karta">
          <div className="text-sm text-slate-600">
            {o.ocena}/5 · {t('o instruktorze')} {o.instruktor.uzytkownik.imie} {o.instruktor.uzytkownik.nazwisko} · {o.uzytkownik.imie} {o.uzytkownik.nazwisko} ({o.uzytkownik.email}) · {data(o.data_utworzenia)}
          </div>
          <p className="my-1">{o.tresc}</p>
          {o.powod_ukrycia && <p className="text-sm text-red-800">{t('Powód ukrycia')}: {o.powod_ukrycia}</p>}
          <div className="flex flex-wrap gap-2 mt-2">
            {o.status !== 'OPUBLIKOWANA' && <button className="btn" onClick={() => zmien(o.id_opinii, { status: 'OPUBLIKOWANA' })}>{t('Opublikuj')}</button>}
            {o.status !== 'UKRYTA' && (
              <>
                <input className="pole max-w-xs" placeholder={t('Powód ukrycia, np. wulgaryzmy, dane osobowe')} value={powody[o.id_opinii] ?? ''} onChange={(e) => setPowody({ ...powody, [o.id_opinii]: e.target.value })} />
                <button className="btn-jasny" onClick={() => zmien(o.id_opinii, { status: 'UKRYTA', powod: powody[o.id_opinii] ?? '' })}>{t('Ukryj')}</button>
              </>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

// Stawki i aktywność instruktorów; nowego instruktora tworzy zmiana roli konta na INSTRUKTOR.
export function Instruktorzy() {
  const { dane, odswiez } = useDane<any[]>('/instruktorzy?wszyscy=1');
  const [info, setInfo] = useState('');
  const zmien = (id: number, body: object) => api(`/admin/instruktorzy/${id}`, { method: 'PATCH', body }).then(odswiez).catch((e) => setInfo(e.message));
  return (
    <div>
      <p className="text-sm text-slate-600 mb-3">{t('Nowego instruktora dodasz, zmieniając rolę konta na INSTRUKTOR w zakładce Konta.')}</p>
      {info && <p className="blad mb-2">{info}</p>}
      <table className="tabela karta">
        <thead><tr><th>{t('Instruktor')}</th><th>{t('Ocena')}</th><th>{t('Stawka / h')}</th><th>{t('Aktywny')}</th></tr></thead>
        <tbody>
          {dane?.map((i) => (
            <tr key={i.id_instruktora}>
              <td>{i.uzytkownik.imie} {i.uzytkownik.nazwisko}</td>
              <td>{Number(i.srednia_ocena).toFixed(2)} ({i.liczba_opinii})</td>
              <td><input type="number" min={1} step="0.01" className="pole w-28" defaultValue={Number(i.stawka_godzinowa)} aria-label={t('Stawka / h')} onBlur={(e) => Number(e.target.value) !== Number(i.stawka_godzinowa) && zmien(i.id_instruktora, { stawka_godzinowa: Number(e.target.value) })} /></td>
              <td><input type="checkbox" checked={i.aktywny} aria-label={t('Aktywny')} onChange={() => zmien(i.id_instruktora, { aktywny: !i.aktywny })} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Pasek do prostych wykresów: szerokość proporcjonalna do wartości.
const Pasek = ({ proc, etykieta }: { proc: number; etykieta: string }) => (
  <div className="flex items-center gap-2">
    <div className="h-3 w-40 rounded bg-slate-100" role="img" aria-label={etykieta}><div className="h-3 rounded bg-sky-600" style={{ width: `${Math.min(100, proc)}%` }} /></div>
    <span className="text-xs tabular-nums">{etykieta}</span>
  </div>
);

// F-45–F-47: raporty za okres z eksportem CSV.
export function Raporty() {
  const teraz = new Date();
  const [od, setOd] = useState(new Date(Date.UTC(teraz.getFullYear(), teraz.getMonth() - 2, 1)).toISOString().slice(0, 10));
  const [doDnia, setDo] = useState(new Date(Date.UTC(teraz.getFullYear(), teraz.getMonth() + 1, 0)).toISOString().slice(0, 10));
  const okres = `od=${od}&do=${doDnia}`;
  const { dane: ob } = useDane<any>(`/admin/raporty/oblozenie?${okres}`);
  const { dane: pr } = useDane<any>(`/admin/raporty/przychody?${okres}`);
  const { dane: ai } = useDane<any>(`/admin/raporty/asystent-ai?${okres}`);
  const pobierz = async (r: string) => {
    const res = await fetch(`/api/v1/admin/raporty/${r}?${okres}&format=csv`, { headers: naglowki() });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await res.blob()), download: `${r}-${od}_${doDnia}.csv` });
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const maxKwota = Math.max(1, ...(pr?.wiersze ?? []).map((w: any) => w.kwota));
  const Naglowek = ({ tytul, r }: { tytul: string; r: string }) => (
    <div className="flex justify-between items-center mb-2"><h2 className="font-semibold">{tytul}</h2><button className="btn-jasny" onClick={() => pobierz(r)}>CSV</button></div>
  );
  return (
    <div className="space-y-4">
      <div className="flex gap-2 items-end">
        <label><span className="etykieta">{t('Od')}</span><input type="date" className="pole" value={od} onChange={(e) => setOd(e.target.value)} /></label>
        <label><span className="etykieta">{t('Do')}</span><input type="date" className="pole" value={doDnia} onChange={(e) => setDo(e.target.value)} /></label>
      </div>

      <section className="karta">
        <Naglowek tytul={t('Przychody')} r="przychody" />
        {pr && (
          <>
            <p className="text-sm mb-2">{t('Razem')}: <b>{zl(pr.razem.wszystko)}</b> ({t('sprzęt')} {zl(pr.razem.sprzet)}, {t('lekcje')} {zl(pr.razem.lekcje)}). {t('Bez kaucji.')}</p>
            <table className="tabela">
              <thead><tr><th>{t('Miesiąc')}</th><th>{t('Źródło')}</th><th>{t('Płatność')}</th><th>{t('Liczba')}</th><th>{t('Kwota')}</th></tr></thead>
              <tbody>{pr.wiersze.map((w: any, i: number) => <tr key={i}><td>{w.okres}</td><td>{t(w.zrodlo)}</td><td>{t(w.platnosc)}</td><td>{w.liczba}</td><td><Pasek proc={(100 * w.kwota) / maxKwota} etykieta={zl(w.kwota)} /></td></tr>)}</tbody>
            </table>
          </>
        )}
      </section>

      <section className="karta">
        <Naglowek tytul={t('Obłożenie')} r="oblozenie" />
        {ob && (
          <div className="grid gap-4 lg:grid-cols-2">
            <table className="tabela">
              <thead><tr><th>{t('Model')}</th><th>{t('Egz.')}</th><th>{t('Obłożenie')}</th></tr></thead>
              <tbody>{ob.sprzet.map((m: any) => <tr key={m.model}><td>{m.model}</td><td>{m.egzemplarze}</td><td><Pasek proc={m.oblozenie_proc} etykieta={`${m.oblozenie_proc}%`} /></td></tr>)}</tbody>
            </table>
            <table className="tabela">
              <thead><tr><th>{t('Instruktor')}</th><th>{t('Lekcje / dostępne h')}</th><th>{t('Obłożenie')}</th></tr></thead>
              <tbody>{ob.instruktorzy.map((i: any) => <tr key={i.instruktor}><td>{i.instruktor}</td><td>{i.godziny_lekcji} / {i.godziny_dostepne}</td><td><Pasek proc={i.oblozenie_proc} etykieta={`${i.oblozenie_proc}%`} /></td></tr>)}</tbody>
            </table>
          </div>
        )}
      </section>

      <section className="karta">
        <Naglowek tytul={t('Skuteczność asystenta AI')} r="asystent-ai" />
        {ai && (
          <div className="grid gap-4 lg:grid-cols-2">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
              <dt>{t('Odpowiedzi')}</dt><dd>{ai.odpowiedzi} ({t('baza wiedzy')} {ai.baza_wiedzy}, {t('dobór instruktora')} {ai.dobor_instruktora})</dd>
              <dt>{t('Oceny 👍 / 👎')}</dt><dd>{ai.oceny_dobre} / {ai.oceny_zle}{ai.odsetek_dobrych_ocen != null && ` (${ai.odsetek_dobrych_ocen}% 👍)`}</dd>
              <dt>{t('Rekomendacje instruktorów')}</dt><dd>{ai.rekomendacje}</dd>
              <dt>{t('Zakończone rezerwacją')}</dt><dd>{ai.zakonczone_rezerwacja}{ai.konwersja_proc != null && ` (${ai.konwersja_proc}%)`}</dd>
              <dt>{t('Tokeny')}</dt><dd>{ai.tokeny.toLocaleString()}</dd>
            </dl>
            <div>
              <h3 className="text-sm font-medium mb-1">{t('Najczęstsze pytania bez odpowiedzi')}</h3>
              <ol className="text-sm list-decimal pl-5">{ai.pytania_bez_odpowiedzi.map((p: any) => <li key={p.pytanie}>{p.pytanie} <span className="text-slate-500">×{p.liczba}</span></li>)}</ol>
              {!ai.pytania_bez_odpowiedzi.length && <p className="text-sm text-slate-600">{t('Brak.')}</p>}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
