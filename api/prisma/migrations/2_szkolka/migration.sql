-- F-20: brak podwójnej rezerwacji instruktora wymusza baza (ograniczenie wykluczające na przedziale czasu lekcji).
CREATE EXTENSION IF NOT EXISTS btree_gist;
-- Przedział lekcji; minuty nie zależą od strefy czasowej, więc funkcja jest naprawdę niezmienna (wymóg indeksu).
CREATE FUNCTION przedzial_lekcji(poczatek TIMESTAMPTZ, minuty SMALLINT) RETURNS TSTZRANGE
  LANGUAGE sql IMMUTABLE AS $$ SELECT tstzrange(poczatek, poczatek + make_interval(mins => minuty)) $$;
ALTER TABLE lekcja ADD CONSTRAINT lekcja_bez_nakladania
  EXCLUDE USING gist (id_instruktora WITH =, przedzial_lekcji(data_rozpoczecia, czas_trwania_min) WITH &&)
  WHERE (status IN ('ZAREZERWOWANA', 'POTWIERDZONA'));

-- RODO: rozmowy gości są usuwane po 90 dniach, a pytanie dla administratora zostaje (bez powiązania z wiadomością).
ALTER TABLE pytanie_bez_odpowiedzi ALTER COLUMN id_wiadomosci DROP NOT NULL;
ALTER TABLE pytanie_bez_odpowiedzi DROP CONSTRAINT pytanie_bez_odpowiedzi_id_wiadomosci_fkey;
ALTER TABLE pytanie_bez_odpowiedzi ADD CONSTRAINT pytanie_bez_odpowiedzi_id_wiadomosci_fkey
  FOREIGN KEY (id_wiadomosci) REFERENCES wiadomosc_czatu(id_wiadomosci) ON DELETE SET NULL;

-- Wersja angielska: język konta (e-maile) i nazwy kategorii po angielsku.
ALTER TABLE uzytkownik ADD COLUMN jezyk VARCHAR(2) NOT NULL DEFAULT 'pl' CHECK (jezyk IN ('pl', 'en'));
ALTER TABLE kategoria_sprzetu ADD COLUMN nazwa_en VARCHAR(60);
ALTER TABLE kategoria_wiedzy ADD COLUMN nazwa_en VARCHAR(80);
