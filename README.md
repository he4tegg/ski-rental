# System wypożyczalni sprzętu i szkółki narciarskiej z asystentem AI

Responsywna aplikacja webowa (PWA), która w jednym miejscu obsługuje wypożyczalnię sprzętu narciarskiego i szkółkę narciarską. Klient sam rezerwuje i opłaca sprzęt lub lekcję, pracownik szybko wydaje i przyjmuje sprzęt, instruktor zarządza grafikiem z telefonu, a właściciel ma raporty i pełny dziennik zmian. Wyróżnikiem systemu jest **asystent AI**, który w jednym oknie czatu odpowiada początkującym wyłącznie na podstawie zatwierdzonych artykułów i dobiera instruktora na podstawie prawdziwych opinii kursantów.

Projekt powstał w ramach przedmiotu *Nowatorski projekt indywidualny* (autor: Viktor Levchenko). Realizuje wszystkie 48 funkcjonalności z opisu projektu i działa w chmurze Azure.

**Wersja demonstracyjna:** https://web.gentleflower-3ea7ab02.swedencentral.azurecontainerapps.io

## Jaki problem rozwiązuje

Małe wypożyczalnie i szkółki pracują zwykle na telefonie, zeszycie i arkuszu kalkulacyjnym. Skutkiem są podwójne rezerwacje, brak informacji o dostępności sprzętu, dobór rozmiaru dopiero przy ladzie i brak danych do decyzji. Klient, który chce wybrać instruktora, musi przeczytać dziesiątki opinii, a osoba początkująca nie wie, jak przygotować się do pierwszych zajęć, i szuka porad, których nikt nie sprawdził.

System zastępuje ten proces jedną aplikacją, a dwie najbardziej czasochłonne rozmowy (dobór instruktora i przygotowanie do zajęć) przejmuje asystent AI, który nie zgaduje i zawsze wskazuje źródło.

## Najważniejsze funkcje

| Obszar | Co potrafi system |
| --- | --- |
| Wypożyczalnia | Katalog z dostępnością w wybranym terminie, automatyczny dobór długości nart i rozmiaru butów z profilu klienta, koszyk, rezerwacja z blokadą przed nadmierną sprzedażą, wydanie z przypisaniem konkretnych egzemplarzy, zwrot z kontrolą stanu, opłatą za szkodę i za zwłokę, wypożyczenie na miejscu, serwis sprzętu |
| Szkółka | Profile instruktorów (specjalizacje, języki, stawka, średnia ocen), grafik dostępności, rezerwacja lekcji 60–180 minut dla 1–6 osób, potwierdzanie i odrzucanie przez instruktora, widok dnia na telefonie, notatki o postępach kursanta |
| Opinie | Opinię może wystawić tylko kursant po odbytej lekcji i tylko raz; moderacja przez administratora, odpowiedź instruktora, automatyczne przeliczanie średniej |
| Płatności | Stripe Checkout (karta, BLIK) w trybie testowym, potwierdzenie podpisanym webhookiem, automatyczny zwrot przy anulowaniu co najmniej 24 h przed terminem lub odrzuceniu lekcji, wygasanie nieopłaconych rezerwacji po 30 minutach |
| Powiadomienia | E-maile w języku użytkownika: potwierdzenie konta, reset hasła, potwierdzenia, odrzucenia, prośba o opinię, przypomnienie 24 h przed lekcją i dzień przed zwrotem sprzętu |
| Baza wiedzy | Artykuły w Markdown z wersjami i statusami, propozycje artykułów od instruktorów, lista pytań, na które asystent nie znał odpowiedzi |
| Raporty | Obłożenie sprzętu i instruktorów, przychody według źródła i sposobu płatności, skuteczność asystenta AI; eksport do CSV |
| Bezpieczeństwo i RODO | Role i uprawnienia sprawdzane na każdym endpoincie, dziennik audytu każdej zmiany (kto, co, kiedy, przed i po), usunięcie konta z anonimizacją, automatyczne usuwanie rozmów gości po 90 dniach |
| Dostępność | Interfejs po polsku i angielsku, instalowalny jako aplikacja (PWA), zgodność z WCAG 2.1 AA sprawdzana automatycznie w testach |

## Asystent AI: element nowatorski

Asystent to jedno okno czatu dostępne na każdej stronie. Użytkownik nie wybiera trybu: model językowy (Claude) sam decyduje, z którego narzędzia skorzystać, dzięki mechanizmowi *tool use*. W jednej rozmowie można zapytać, co zabrać na stok, a chwilę później poprosić o instruktora. Odpowiedzi pojawiają się na bieżąco (strumieniowanie SSE).

Kluczowa zasada projektowa: **model językowy niczego nie wymyśla**. Wiedza pochodzi wyłącznie z bazy danych, a model tylko formułuje odpowiedź, która jest następnie sprawdzana przez kod.

### Dobór instruktora na podstawie opinii

Klient opisuje zwykłym tekstem, czego szuka, np. *„wyrozumiałego instruktora dla niedzielnego narciarza, bardziej zabawa niż wyczyn”*. Asystent zwraca trzy karty z uzasadnieniem, dosłownymi cytatami z opinii, wolnymi terminami i przyciskiem „Zarezerwuj”.

Jak to działa:

1. **Kryteria.** Model zamienia opis na strukturę: opis oczekiwań, język, specjalizacja (np. dzieci, snowboard), dzień i budżet. Schemat narzędzia jest ścisły (*strict tool use*), więc wynik zawsze ma poprawny format.
2. **Filtr twardy w SQL.** Zostają tylko aktywni instruktorzy z pasującym językiem, specjalizacją i stawką, a gdy podano dzień, także ci, którzy mają wtedy wolny termin.
3. **Dopasowanie semantyczne.** Opis klienta zamieniany jest na wektor i porównywany (podobieństwo kosinusowe w pgvector) z wektorami opinii kandydatów oraz z ich profilem AI. Wynik to średnia z trzech najlepiej pasujących opinii, z profilem jako 30%.
4. **Ranking.** Wynik = 0,6 × dopasowanie + 0,25 × średnia ocena + 0,15 × wiarygodność (rośnie z liczbą opinii). Podobieństwa są wcześniej skalowane do przedziału 0–1 w obrębie listy kandydatów, bo surowe wartości leżą bardzo blisko siebie i bez tego oceny przeważałyby nad dopasowaniem. Instruktor z mniej niż trzema opiniami dostaje oznaczenie „nowy instruktor”.
5. **Uzasadnienie.** Do modelu trafiają tylko trzy najlepsze osoby i najlepiej pasujące fragmenty ich opinii, **bez imion autorów opinii**. Model zwraca uzasadnienie i cytaty w formacie JSON wymuszonym schematem (*structured outputs*).
6. **Kontrola.** Kod odrzuca każdą osobę spoza listy kandydatów i każdy cytat, który nie występuje dosłownie w treści opinii. Gdy model nie poda poprawnego cytatu, karta dostaje pierwsze zdanie najlepiej pasującej opinii, więc każda propozycja ma co najmniej jeden prawdziwy cytat.

Rozmowa ma pamięć, więc można doprecyzować wynik: *„a ktoś mówiący po angielsku?”*. Każda rekomendacja zapisywana jest w bazie, a rezerwacja z karty łączona z nią, co pozwala zmierzyć w raportach, ile rekomendacji kończy się lekcją.

W tle, po każdej publikacji opinii, system tworzy jej osadzenie wektorowe i odświeża **profil AI instruktora**: krótkie podsumowanie opinii i listę cech (np. „cierpliwy”, „dobry z dziećmi”), widoczne także na profilu instruktora.

### Asystent bazy wiedzy (RAG)

1. Po publikacji artykuł jest dzielony na fragmenty po ok. 500 znaków (bez rozcinania zdań, z zakładką) i indeksowany w kolejce zadań.
2. Pytanie zamieniane jest na wektor, a system pobiera pięć najbliższych fragmentów wyłącznie z opublikowanych artykułów.
3. Fragmenty poniżej progu podobieństwa są odrzucane. Próg został zmierzony osobno dla każdego modelu embeddingów (lokalnie bge-m3, w chmurze text-embedding-3-small) na zestawie pytań z bazy i spoza niej.
4. Model odpowiada wyłącznie na podstawie fragmentów, prostym językiem, i podaje tytuły artykułów; interfejs pokazuje linki do źródeł.
5. Gdy nic nie pasuje albo model stwierdzi, że fragmenty nie odpowiadają na pytanie (osobne narzędzie `brak_odpowiedzi`), asystent mówi wprost, że nie ma tej informacji w zatwierdzonej bazie, a pytanie trafia na listę administratora. Administrator pisze artykuł, oznacza, na które pytania odpowiada, i po zindeksowaniu asystent zna już odpowiedź. Baza wiedzy rośnie w pętli z pytaniami użytkowników.

### Bezpieczeństwo i koszty

- Model nie ma dostępu do bazy danych; dostaje tylko dane przekazane przez narzędzia.
- Pytania o zdrowie i urazy zawsze kończą się radą kontaktu z lekarzem, a w nagłym wypadku z GOPR (985) lub numerem 112. Asystent nie stawia diagnoz.
- Filtr treści odrzuca wulgaryzmy, a pytania spoza tematu są grzecznie odmawiane.
- Dzienne limity wiadomości: 20 dla gościa, 100 dla zalogowanego użytkownika. Do modelu trafia tylko 10 ostatnich wiadomości.
- Liczba tokenów każdej odpowiedzi jest zapisywana i raportowana do Application Insights.
- Użytkownik ocenia odpowiedzi kciukiem w górę lub w dół; oceny trafiają do raportu skuteczności.
- Asystent odpowiada w języku pytania; artykuły są po polsku, a przy doborze instruktora cytaty z opinii pokazywane są w oryginale z tłumaczeniem.
- Bez klucza API system działa dalej: asystent zwraca dosłowne fragmenty artykułów i karty instruktorów z cytatami.

Integracje z modelem językowym i z modelem embeddingów są ukryte za interfejsami (`DostawcaLLM`, `DostawcaEmbeddingow`), więc zmiana dostawcy wymaga tylko nowego adaptera.

## Architektura

```
Przeglądarka (React, PWA)
        │ HTTPS, REST + SSE
        ▼
nginx (aplikacja web) ──► API NestJS (modularny monolit)
                             │        │          │
                             │        │          └─► Claude API (czat, uzasadnienia, profile AI)
                             │        └─► Redis + BullMQ: e-maile, indeksowanie, przypomnienia, wygasanie płatności
                             ▼
                PostgreSQL 16 + pgvector (dane i wektory)        Stripe (płatności, webhook)
```

Backend to modularny monolit: moduły użytkowników, sprzętu, wypożyczeń, lekcji, opinii, bazy wiedzy, asystenta AI, płatności, powiadomień i raportów mają własne kontrolery i komunikują się przez publiczne funkcje. Ciężkie zadania (indeksowanie, e-maile, przypomnienia) wykonują się w kolejce poza żądaniem HTTP i są ponawiane do trzech razy.

Podwójnej rezerwacji zapobiega baza danych, a nie tylko aplikacja: rezerwacje sprzętu blokują egzemplarze w transakcji (`SELECT … FOR UPDATE`), a lekcje chroni ograniczenie wykluczające na przedziale czasu instruktora (`EXCLUDE USING gist`).

## Technologie

| Warstwa | Technologie |
| --- | --- |
| Frontend | React 19, Vite, Tailwind CSS, React Router, PWA (service worker), własne tłumaczenia PL/EN |
| Backend | NestJS, TypeScript, Prisma, Zod, JWT (access token 15 min + refresh token w ciasteczku HttpOnly), argon2 |
| Dane | PostgreSQL 16, pgvector (indeks HNSW), btree_gist |
| Kolejki | Redis, BullMQ |
| AI | Claude API (tool use, structured outputs, strumieniowanie), embeddingi bge-m3 (Ollama, lokalnie) i Azure OpenAI text-embedding-3-small (chmura), 1024 wymiary |
| Płatności i e-mail | Stripe Checkout, Gmail SMTP (lokalnie opcjonalnie Mailpit) |
| Chmura | Azure Container Apps, maszyna wirtualna z PostgreSQL i Redis w sieci prywatnej, Azure OpenAI, Key Vault, Container Registry, Application Insights (OpenTelemetry), infrastruktura jako kod w Bicep |
| Jakość | Vitest, Testcontainers, Playwright, axe-core, GitHub Actions |

## Uruchomienie lokalne

Wymagany jest Docker Desktop.

```bash
cp .env.example .env    # ustaw JWT_SECRET; pozostałe klucze są opcjonalne
docker compose up --build
```

| Adres | Co to |
| --- | --- |
| http://localhost:8088 | Aplikacja |
| http://localhost:3000/api/docs | Dokumentacja API (Swagger) |
| http://localhost:8025 | Mailpit, gdy w `.env` jest `COMPOSE_PROFILES=dev` zamiast Gmaila |

Pierwszy start pobiera model embeddingów bge-m3 (ok. 1,2 GB). Migracje i dane startowe uruchamiają się automatycznie; dane startowe uzupełniają też istniejącą bazę, niczego nie kasując. Czysty start: `docker compose down -v`.

Konta demonstracyjne (hasło `Haslo123!`, zmienisz przez `SEED_HASLO`):

| Rola | Konta |
| --- | --- |
| Administrator | `admin@npi.local` |
| Pracownik wypożyczalni | `pracownik@npi.local` |
| Klient | `klient@npi.local`, `kursant1@npi.local` … `kursant12@npi.local` |
| Instruktor | `instruktor1@npi.local` … `instruktor6@npi.local` |

### Konfiguracja (`.env`)

Szablon wszystkich ustawień jest w `.env.example`. Prawdziwy plik `.env` nie trafia do repozytorium. Każda integracja jest opcjonalna, a bez niej system działa w trybie zastępczym.

| Ustawienie | Bez niego |
| --- | --- |
| `ANTHROPIC_API_KEY` | Asystent zwraca dosłowne fragmenty artykułów i karty instruktorów bez uzasadnień modelu |
| `SMTP_*`, `MAIL_FROM` (Gmail z hasłem aplikacji) | E-maile trafiają do lokalnego Mailpit |
| `STRIPE_SECRET_KEY` i `STRIPE_WEBHOOK_SECRET` | Płatność odbywa się przy ladzie |

Gmail: włącz weryfikację dwuetapową, utwórz hasło aplikacji na https://myaccount.google.com/apppasswords i wpisz je jako `SMTP_PASS`. Stripe lokalnie: `stripe listen --forward-to localhost:3000/api/v1/platnosci/webhook` wypisuje sekret `whsec_…` do `STRIPE_WEBHOOK_SECRET`; karta testowa `4242 4242 4242 4242`.

## Wdrożenie w Azure

```bash
az login
infra/wdroz.sh
```

Skrypt tworzy grupę zasobów `npi-rg` w regionie Sweden Central, wdraża infrastrukturę z `infra/main.bicep`, buduje obrazy dla linux/amd64, wysyła je do Azure Container Registry i uruchamia nową wersję aplikacji. Hasło bazy, sekret JWT i klucz SSH generuje jednorazowo do plików poza repozytorium; klucze Claude, Stripe i Gmail czyta z `.env` i zapisuje w Key Vault.

| Część | Usługa |
| --- | --- |
| Aplikacja web | Container Apps, publiczny adres HTTPS, skalowanie od zera |
| API | Container Apps, dostępne tylko wewnątrz środowiska, 1–2 repliki |
| Baza i kolejki | Maszyna wirtualna w sieci prywatnej: PostgreSQL 16 + pgvector i Redis z zapisem na dysk, dostępne tylko dla aplikacji |
| Embeddingi | Azure OpenAI text-embedding-3-small, przetwarzanie w strefie danych UE |
| Sekrety, obrazy, monitoring | Key Vault, Container Registry, Application Insights z alertem przy wzroście liczby błędów |

Baza działa na maszynie wirtualnej, ponieważ subskrypcja Azure for Students nie otrzymała serwera Azure Database for PostgreSQL w żadnym dozwolonym regionie. Gdy usługa zarządzana będzie dostępna, wystarczy zmienić `DATABASE_URL`.

Automatyczne wdrażanie z GitHub Actions: jednorazowo `infra/github-oidc.sh` (wymaga zalogowanego `gh`). Skrypt tworzy w grupie zasobów tożsamość zarządzaną, do której GitHub loguje się przez OIDC, bez hasła w GitHubie, i ustawia trzy sekrety repozytorium. Każda zmiana na gałęzi `main`, która przejdzie CI, trafia wtedy do Azure.

## Testy

| Rodzaj | Polecenie | Co sprawdza |
| --- | --- | --- |
| Jednostkowe | `cd api && npm test` | Dobór rozmiaru, podział artykułów, ranking i kontrolę cytatów, filtr treści, cenę lekcji, eksport CSV |
| Integracyjne | `cd api && npm run test:int` | Na prawdziwej bazie w kontenerach (Testcontainers): równoczesne rezerwacje sprzętu i lekcji, wolne terminy, ograniczenie w bazie |
| Asystent AI | `cd api && API_URL=http://localhost:3000 npx vitest run pytania --testTimeout 120000` | 20 pytań testowych: odpowiedzi ze źródłami, odmowy, brak w bazie, pytania o zdrowie, filtr treści, dobór instruktora |
| E2E i dostępność | `cd web && npx playwright install chromium && WEB_URL=http://localhost:8088 npm run e2e` | Rezerwacja, płatność i wydanie sprzętu w przeglądarce; WCAG 2.1 AA (axe) na głównych stronach |
| Tłumaczenia | `cd web && npm test` | Każdy tekst interfejsu ma wersję angielską |

GitHub Actions (`.github/workflows/ci.yml`) uruchamia kontrolę typów, testy jednostkowe i integracyjne, build oraz testy E2E na całym systemie w Docker Compose.

## Struktura repozytorium

```
api/                    backend NestJS
  prisma/               schemat i migracje bazy danych
  src/asystent/         czat, narzędzia, dobór instruktora, ranking, strażnik treści
  src/baza-wiedzy/      artykuły, podział na fragmenty, indeksowanie wektorowe
  src/lekcje/           instruktorzy, grafik, rezerwacje lekcji
  src/opinie/           opinie i moderacja
  src/platnosci/        Stripe Checkout, webhook, zwroty
  src/powiadomienia/    szablony i wysyłka e-maili
  src/raporty/          raporty i eksport CSV
  src/sprzet/           katalog, egzemplarze, serwis, dobór rozmiaru
  src/uzytkownicy/      konta, logowanie, role, RODO
  src/wypozyczenia/     rezerwacje, wydania, zwroty
  src/zadania.ts        przypomnienia, wygasanie płatności, sprzątanie danych
web/                    frontend React (PWA), testy E2E w e2e/
infra/                  Bicep i skrypty wdrożenia w Azure
.github/workflows/      CI i wdrożenie
```
