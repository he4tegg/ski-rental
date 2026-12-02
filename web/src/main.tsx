import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, api, t, useAuth, type Rola } from './api';
import Czat from './Czat';
import { jezyk, ustawJezyk, type Jezyk } from './i18n';
import './styl.css';
import Admin from './strony/Admin';
import { Artykul, BazaWiedzy } from './strony/BazaWiedzy';
import InstruktorPanel from './strony/InstruktorPanel';
import { Instruktor, Instruktorzy, MojeLekcje } from './strony/Instruktorzy';
import { Katalog, ModelSprzetu } from './strony/Katalog';
import Koszyk from './strony/Koszyk';
import { Logowanie, NoweHaslo, Potwierdz, Rejestracja, ResetHasla } from './strony/Konto';
import Pracownik from './strony/Pracownik';
import { MojeRezerwacje, Profil } from './strony/Klient';

function Chronione({ role, children }: { role?: Rola[]; children: ReactNode }) {
  const { ja, gotowe } = useAuth();
  if (!gotowe) return null;
  if (!ja) return <Navigate to="/logowanie" replace />;
  if (role && ja.rola !== 'ADMIN' && !role.includes(ja.rola)) return <p>{t('Brak dostępu.')}</p>;
  return children;
}

// PL / EN: gość zapamiętuje wybór w przeglądarce, zalogowany także na koncie (e-maile w tym języku).
function PrzelacznikJezyka() {
  const { ja } = useAuth();
  const zmien = async (j: Jezyk) => {
    if (ja) await api('/uzytkownicy/me', { method: 'PATCH', body: { jezyk: j } }).catch(() => {});
    ustawJezyk(j);
  };
  return (
    <span className="flex text-xs" role="group" aria-label={t('Język')}>
      {(['pl', 'en'] as const).map((j) => (
        <button key={j} onClick={() => zmien(j)} aria-pressed={jezyk === j} className={`px-1.5 py-1 rounded uppercase ${jezyk === j ? 'bg-slate-200 font-semibold' : 'hover:bg-slate-100'}`}>{j}</button>
      ))}
    </span>
  );
}

function Uklad() {
  const { ja, wyloguj } = useAuth();
  const link = ({ isActive }: { isActive: boolean }) => `px-2 py-1 rounded ${isActive ? 'bg-sky-100 text-sky-900' : 'hover:bg-slate-100'}`;
  return (
    <>
      <a href="#tresc" className="sr-only focus:not-sr-only focus:absolute focus:p-2 focus:bg-white">{t('Przejdź do treści')}</a>
      <header className="bg-white border-b border-slate-200">
        <nav className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center gap-2 text-sm" aria-label={t('Menu główne')}>
          <Link to="/" className="font-bold text-sky-800 mr-4">⛷ {t('Szkółka i wypożyczalnia')}</Link>
          <NavLink to="/" end className={link}>{t('Sprzęt')}</NavLink>
          <NavLink to="/instruktorzy" className={link}>{t('Instruktorzy')}</NavLink>
          <NavLink to="/baza-wiedzy" className={link}>{t('Baza wiedzy')}</NavLink>
          {ja?.rola === 'KLIENT' && (
            <>
              <NavLink to="/koszyk" className={link}>{t('Koszyk')}</NavLink>
              <NavLink to="/rezerwacje" className={link}>{t('Moje rezerwacje')}</NavLink>
              <NavLink to="/lekcje" className={link}>{t('Moje lekcje')}</NavLink>
            </>
          )}
          {ja?.rola === 'INSTRUKTOR' && <NavLink to="/instruktor" className={link}>{t('Mój grafik')}</NavLink>}
          {(ja?.rola === 'PRACOWNIK' || ja?.rola === 'ADMIN') && <NavLink to="/pracownik" className={link}>{t('Obsługa')}</NavLink>}
          {ja?.rola === 'ADMIN' && <NavLink to="/admin" className={link}>{t('Administracja')}</NavLink>}
          <span className="ml-auto flex gap-2 items-center">
            <PrzelacznikJezyka />
            {ja ? (
              <>
                <NavLink to="/profil" className={link}>{ja.imie}</NavLink>
                <button onClick={wyloguj} className="px-2 py-1 hover:underline">{t('Wyloguj')}</button>
              </>
            ) : (
              <>
                <NavLink to="/logowanie" className={link}>{t('Zaloguj')}</NavLink>
                <NavLink to="/rejestracja" className={link}>{t('Załóż konto')}</NavLink>
              </>
            )}
          </span>
        </nav>
      </header>
      <main id="tresc" className="max-w-6xl mx-auto px-4 py-6">
        <Routes>
          <Route path="/" element={<Katalog />} />
          <Route path="/sprzet/:id" element={<ModelSprzetu />} />
          <Route path="/instruktorzy" element={<Instruktorzy />} />
          <Route path="/instruktorzy/:id" element={<Instruktor />} />
          <Route path="/baza-wiedzy" element={<BazaWiedzy />} />
          <Route path="/baza-wiedzy/:id" element={<Artykul />} />
          <Route path="/logowanie" element={<Logowanie />} />
          <Route path="/rejestracja" element={<Rejestracja />} />
          <Route path="/potwierdz" element={<Potwierdz />} />
          <Route path="/reset-hasla" element={<ResetHasla />} />
          <Route path="/nowe-haslo" element={<NoweHaslo />} />
          <Route path="/koszyk" element={<Chronione role={['KLIENT']}><Koszyk /></Chronione>} />
          <Route path="/rezerwacje" element={<Chronione role={['KLIENT']}><MojeRezerwacje /></Chronione>} />
          <Route path="/lekcje" element={<Chronione role={['KLIENT']}><MojeLekcje /></Chronione>} />
          <Route path="/profil" element={<Chronione><Profil /></Chronione>} />
          <Route path="/instruktor/*" element={<Chronione role={['INSTRUKTOR']}><InstruktorPanel /></Chronione>} />
          <Route path="/pracownik/*" element={<Chronione role={['PRACOWNIK']}><Pracownik /></Chronione>} />
          <Route path="/admin/*" element={<Chronione role={['ADMIN']}><Admin /></Chronione>} />
          <Route path="*" element={<p>{t('Nie ma takiej strony.')}</p>} />
        </Routes>
      </main>
      <Czat />
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <Uklad />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);

// PWA: service worker tylko w zbudowanej wersji (w trybie dev przeszkadzałby w przeładowaniach).
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js');
