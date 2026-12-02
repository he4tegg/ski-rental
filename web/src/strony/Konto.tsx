import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, t, useAuth } from '../api';
import { jezyk } from '../i18n';

export function Logowanie() {
  const { zaloguj } = useAuth();
  const nav = useNavigate();
  const [blad, setBlad] = useState('');
  const [niepotwierdzone, setNiepotwierdzone] = useState('');
  const [wysylanie, setWysylanie] = useState(false);
  const wyslij = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setWysylanie(true);
    try {
      await zaloguj(String(f.get('email')), String(f.get('haslo')));
      nav('/');
    } catch (err) {
      setBlad((err as Error).message);
      setNiepotwierdzone((err as Error).message === t('Najpierw potwierdź adres e-mail (link w wiadomości po rejestracji)') ? String(f.get('email')) : '');
    } finally {
      setWysylanie(false);
    }
  };
  const ponow = async () => setBlad(t((await api('/auth/ponow-potwierdzenie', { method: 'POST', body: { email: niepotwierdzone } })).komunikat));
  return (
    <form onSubmit={wyslij} className="karta max-w-sm mx-auto space-y-3">
      <h1 className="text-xl font-semibold">{t('Logowanie')}</h1>
      <label className="block"><span className="etykieta">{t('E-mail')}</span><input name="email" type="email" required autoComplete="email" className="pole" /></label>
      <label className="block"><span className="etykieta">{t('Hasło')}</span><input name="haslo" type="password" required autoComplete="current-password" className="pole" /></label>
      {blad && <p className="blad" role="alert">{blad}</p>}
      {niepotwierdzone && <button type="button" className="btn-jasny w-full" onClick={ponow}>{t('Wyślij link potwierdzający ponownie')}</button>}
      <button className="btn w-full" disabled={wysylanie}>{wysylanie ? t('Wysyłanie…') : t('Zaloguj')}</button>
      <p className="text-sm"><Link to="/reset-hasla" className="underline">{t('Nie pamiętasz hasła?')}</Link></p>
      <p className="text-sm">{t('Nie masz konta?')} <Link to="/rejestracja" className="underline">{t('Załóż je')}</Link>.</p>
    </form>
  );
}

export function Rejestracja() {
  const [blad, setBlad] = useState('');
  const [ok, setOk] = useState('');
  const [wysylanie, setWysylanie] = useState(false);
  const wyslij = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    setWysylanie(true);
    try {
      setOk((await api('/auth/rejestracja', { method: 'POST', body: { ...f, telefon: f.telefon || undefined, jezyk } })).komunikat);
      setBlad('');
    } catch (err) {
      setBlad((err as Error).message);
    } finally {
      setWysylanie(false);
    }
  };
  if (ok) return <p className="ok max-w-sm mx-auto">{t(ok)}</p>;
  return (
    <form onSubmit={wyslij} className="karta max-w-sm mx-auto space-y-3">
      <h1 className="text-xl font-semibold">{t('Załóż konto')}</h1>
      <label className="block"><span className="etykieta">{t('Imię')}</span><input name="imie" required className="pole" autoComplete="given-name" /></label>
      <label className="block"><span className="etykieta">{t('Nazwisko')}</span><input name="nazwisko" required className="pole" autoComplete="family-name" /></label>
      <label className="block"><span className="etykieta">{t('E-mail')}</span><input name="email" type="email" required className="pole" autoComplete="email" /></label>
      <label className="block"><span className="etykieta">{t('Telefon (opcjonalnie)')}</span><input name="telefon" className="pole" autoComplete="tel" /></label>
      <label className="block"><span className="etykieta">{t('Hasło (min. 8 znaków)')}</span><input name="haslo" type="password" minLength={8} required className="pole" autoComplete="new-password" /></label>
      {blad && <p className="blad" role="alert">{blad}</p>}
      <button className="btn w-full" disabled={wysylanie}>{wysylanie ? t('Wysyłanie…') : t('Załóż konto')}</button>
    </form>
  );
}

export function Potwierdz() {
  const [q] = useSearchParams();
  const [wynik, setWynik] = useState<{ ok: boolean; tekst: string } | null>(null);
  useEffect(() => {
    api('/auth/potwierdz', { method: 'POST', body: { token: q.get('token') ?? '' } })
      .then((d) => setWynik({ ok: true, tekst: t(d.komunikat) }))
      .catch((e) => setWynik({ ok: false, tekst: e.message }));
  }, [q]);
  if (!wynik) return null;
  return (
    <div className="max-w-sm mx-auto space-y-3">
      <p className={wynik.ok ? 'ok' : 'blad'}>{wynik.tekst}</p>
      {wynik.ok && <Link to="/logowanie" className="btn">{t('Przejdź do logowania')}</Link>}
    </div>
  );
}

// F-03: prośba o link do zmiany hasła.
export function ResetHasla() {
  const [info, setInfo] = useState('');
  const wyslij = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const d = await api('/auth/reset-hasla', { method: 'POST', body: { email: new FormData(e.currentTarget).get('email') } }).catch((er) => ({ komunikat: er.message }));
    setInfo(t(d.komunikat));
  };
  if (info) return <p className="ok max-w-sm mx-auto">{info}</p>;
  return (
    <form onSubmit={wyslij} className="karta max-w-sm mx-auto space-y-3">
      <h1 className="text-xl font-semibold">{t('Reset hasła')}</h1>
      <p className="text-sm text-slate-600">{t('Podaj adres e-mail konta. Wyślemy link do ustawienia nowego hasła.')}</p>
      <label className="block"><span className="etykieta">{t('E-mail')}</span><input name="email" type="email" required autoComplete="email" className="pole" /></label>
      <button className="btn w-full">{t('Wyślij link')}</button>
    </form>
  );
}

export function NoweHaslo() {
  const [q] = useSearchParams();
  const [wynik, setWynik] = useState<{ ok: boolean; t: string } | null>(null);
  const wyslij = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get('haslo') !== f.get('powtorz')) return setWynik({ ok: false, t: t('Hasła nie są takie same') });
    try {
      setWynik({ ok: true, t: t((await api('/auth/nowe-haslo', { method: 'POST', body: { token: q.get('token') ?? '', haslo: f.get('haslo') } })).komunikat) });
    } catch (err) {
      setWynik({ ok: false, t: (err as Error).message });
    }
  };
  if (wynik?.ok) return <div className="max-w-sm mx-auto space-y-3"><p className="ok">{wynik.t}</p><Link to="/logowanie" className="btn">{t('Przejdź do logowania')}</Link></div>;
  return (
    <form onSubmit={wyslij} className="karta max-w-sm mx-auto space-y-3">
      <h1 className="text-xl font-semibold">{t('Nowe hasło')}</h1>
      <label className="block"><span className="etykieta">{t('Hasło (min. 8 znaków)')}</span><input name="haslo" type="password" minLength={8} required autoComplete="new-password" className="pole" /></label>
      <label className="block"><span className="etykieta">{t('Powtórz hasło')}</span><input name="powtorz" type="password" minLength={8} required autoComplete="new-password" className="pole" /></label>
      {wynik && <p className="blad" role="alert">{wynik.t}</p>}
      <button className="btn w-full">{t('Zmień hasło')}</button>
    </form>
  );
}
