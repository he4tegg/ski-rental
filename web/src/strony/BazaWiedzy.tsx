import Markdown from 'react-markdown';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { data, nazwa, t, useDane } from '../api';
import { jezyk } from '../i18n';

export function BazaWiedzy() {
  const [q, setQ] = useSearchParams();
  const { dane: kategorie } = useDane<any[]>('/baza-wiedzy/kategorie');
  const { dane, blad } = useDane<{ dane: any[] }>(`/baza-wiedzy/artykuly?rozmiar=100&${q}`);
  const ustaw = (k: string, v: string) => {
    const n = new URLSearchParams(q);
    v ? n.set(k, v) : n.delete(k);
    setQ(n, { replace: true });
  };
  return (
    <div>
      <h1 className="text-2xl font-semibold mb-1">{t('Baza wiedzy')}</h1>
      <p className="text-slate-600 mb-4">{t('Porady dla początkujących, sprawdzone przez naszych instruktorów. Możesz też zapytać asystenta w okienku czatu.')}</p>
      {jezyk === 'en' && <p className="text-sm rounded bg-amber-50 p-2 mb-4">{t('Artykuły są dostępne po polsku. Asystent w czacie odpowie na ich podstawie po angielsku.')}</p>}
      <div className="flex flex-wrap gap-2 mb-4">
        <input className="pole max-w-xs" placeholder={t('Szukaj…')} aria-label={t('Szukaj artykułów')} defaultValue={q.get('q') ?? ''} onChange={(e) => ustaw('q', e.target.value)} />
        <button className={q.get('kategoria') ? 'btn-jasny' : 'btn'} onClick={() => ustaw('kategoria', '')}>{t('Wszystkie')}</button>
        {kategorie?.map((k) => (
          <button key={k.id_kategorii_wiedzy} className={q.get('kategoria') === String(k.id_kategorii_wiedzy) ? 'btn' : 'btn-jasny'} onClick={() => ustaw('kategoria', String(k.id_kategorii_wiedzy))}>
            {nazwa(k)}
          </button>
        ))}
      </div>
      {blad && <p className="blad">{blad}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {dane?.dane.map((a) => (
          <Link key={a.id_artykulu} to={`/baza-wiedzy/${a.id_artykulu}`} className="karta hover:border-sky-400">
            <div className="text-xs uppercase text-slate-600">{nazwa(a.kategoria_wiedzy)}</div>
            <div className="font-semibold">{a.tytul}</div>
            <p className="text-sm text-slate-600 line-clamp-2">{a.tresc_markdown.slice(0, 180)}…</p>
          </Link>
        ))}
      </div>
      {dane && !dane.dane.length && <p>{t('Nic nie znaleziono.')}</p>}
    </div>
  );
}

export function Artykul() {
  const { id } = useParams();
  const { dane: a, blad } = useDane<any>(`/baza-wiedzy/artykuly/${id}`);
  if (blad) return <p className="blad">{blad}</p>;
  if (!a) return null;
  return (
    <article className="karta max-w-3xl">
      <Link to="/baza-wiedzy" className="text-sm underline">← {t('Baza wiedzy')}</Link>
      <div className="text-xs uppercase text-slate-600 mt-3">{nazwa(a.kategoria_wiedzy)}</div>
      <h1 className="text-2xl font-semibold mb-1">{a.tytul}</h1>
      <p className="text-xs text-slate-600 mb-4">
        {t('Wersja')} {a.wersja}{a.data_publikacji && `, ${t('opublikowano')} ${data(a.data_publikacji)}`}{a.status !== 'OPUBLIKOWANY' && ` · ${a.status}`}
      </p>
      <div className="tresc"><Markdown>{a.tresc_markdown}</Markdown></div>
    </article>
  );
}
