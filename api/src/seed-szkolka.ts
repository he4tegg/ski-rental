// Dane startowe szkółki: 6 instruktorów o różnych profilach, grafik na 3 tygodnie, odbyte lekcje i ok. 60 opinii.
import { db } from './db';
import { kolejki } from './kolejka';
import { cenaLekcji } from './lekcje/cena';

type Instruktor = { imie: string; nazwisko: string; bio: string; jezyki: string[]; stawka: number; spec: string[]; godziny: [string, string]; opinie: [number, string][]; oczekujace?: [number, string][] };

const INSTRUKTORZY: Instruktor[] = [
  {
    imie: 'Marek', nazwisko: 'Nowak', jezyki: ['pl', 'en'], stawka: 150, spec: ['POCZATKUJACY', 'CARVING'], godziny: ['09:00', '16:00'],
    bio: 'Instruktor PZN od 12 lat. Najbardziej lubię uczyć dorosłych, którzy zaczynają od zera albo wracają na narty po latach.',
    opinie: [
      [5, 'Marek jest niesamowicie cierpliwy. Zero presji, dużo śmiechu, a i tak po dwóch godzinach zjeżdżałam sama z oślej łączki.'],
      [5, 'Typowy niedzielny narciarz ze mnie i Marek dokładnie to zrozumiał. Jeździliśmy dla zabawy, bez wyczynu, a technika i tak się poprawiła.'],
      [5, 'Bardzo spokojny i wyrozumiały. Kiedy się bałem stromszego odcinka, nie naciskał, tylko pokazał jak zjechać trawersem.'],
      [4, 'Dobra lekcja dla początkujących, wszystko tłumaczone krok po kroku. Trochę za długo staliśmy na płaskim, ale rozumiem dlaczego.'],
      [5, 'Lekcja była dobrą zabawą, a nie treningiem. Polecam każdemu, kto chce się zrelaksować na stoku i przy okazji czegoś nauczyć.'],
      [5, 'Marek ma świetne poczucie humoru i od razu rozładował mój stres. Pierwszy raz na nartach w wieku 45 lat i było super.'],
      [4, 'Solidne podstawy carvingu. Jasne wskazówki, chociaż na koniec byłem już bardzo zmęczony, bo jeździliśmy bez przerwy.'],
      [5, 'Great instructor, explained everything in English very clearly. Patient and friendly, I felt safe the whole time.'],
      [5, 'Wróciłam na narty po 15 latach przerwy. Marek bardzo delikatnie przypomniał mi podstawy, bez oceniania i pośpiechu.'],
      [5, 'Cierpliwość anielska. Mój mąż upadał co chwilę, a Marek za każdym razem spokojnie pokazywał, jak wstać.'],
      [4, 'Przyjemna atmosfera, dużo pochwał. Dla kogoś, kto chce szybko jeździć sportowo, może być za spokojnie.'],
    ],
    oczekujace: [[5, 'Kolejna świetna lekcja z Markiem, tym razem nauczyłam się skrętu równoległego. Dziękuję za cierpliwość!']],
  },
  {
    imie: 'Katarzyna', nazwisko: 'Wiśniewska', jezyki: ['pl', 'de'], stawka: 140, spec: ['DZIECI', 'POCZATKUJACY'], godziny: ['09:00', '15:00'],
    bio: 'Uczę dzieci od 4 roku życia. Nauka przez zabawę, krótkie zadania i dużo pochwał.',
    opinie: [
      [5, 'Kasia ma świetne podejście do dzieci. Moja 5-letnia córka po trzech lekcjach sama jeździ pługiem i nie może się doczekać kolejnych.'],
      [5, 'Nauka przez zabawę: ścigali się z misiem, zbierali pachołki, a syn nawet nie zauważył, że się uczy.'],
      [5, 'Syn był bardzo nieśmiały i bał się wyciągu. Pani Kasia spokojnie go oswoiła, pod koniec sam chciał jechać jeszcze raz.'],
      [4, 'Dobra instruktorka dla dzieci, bardzo cierpliwa. Lekcja zaczęła się kilka minut później, ale czas został oddany.'],
      [5, 'Dzieci ją uwielbiają. Mówi do nich prosto, chwali za każdy postęp i dba, żeby nie zmarzły.'],
      [5, 'Prowadziła lekcję dla dwójki rodzeństwa w różnym wieku i obydwoje byli zadowoleni. Duże wyczucie.'],
      [5, 'Unsere Tochter hatte viel Spaß, Kasia spricht sehr gut Deutsch und ist unglaublich geduldig mit Kindern.'],
      [4, 'Bardzo bezpiecznie i spokojnie. Dla starszego, ambitnego dziecka mogłoby być trochę więcej wyzwań.'],
      [5, 'Córka po pierwszej lekcji powiedziała, że to najlepszy dzień ferii. Wystarczy za całą recenzję.'],
      [5, 'Profesjonalnie i z sercem. Dostaliśmy po lekcji krótką notatkę, co ćwiczyć z dzieckiem samodzielnie.'],
    ],
  },
  {
    imie: 'Tomasz', nazwisko: 'Zieliński', jezyki: ['pl', 'en'], stawka: 220, spec: ['SPORT', 'CARVING'], godziny: ['10:00', '14:00'],
    bio: 'Były zawodnik slalomu, trener klubowy. Pracuję nad techniką, krawędziowaniem i jazdą na czas.',
    opinie: [
      [5, 'Konkretny trening techniki. Tomasz od razu wyłapał, że za mało pracuję kolanami, i po godzinie skręty były zupełnie inne.'],
      [5, 'Jeśli chcesz jeździć sportowo, to najlepszy wybór. Wymagający, ale każde ćwiczenie ma sens.'],
      [4, 'Bardzo dobry trener, ale nie dla osób, które chcą tylko pojeździć dla przyjemności. Tempo jest wysokie.'],
      [5, 'Przygotowanie do zawodów amatorskich: tyczki, analiza wideo, praca nad startem. Wynik poprawiony o dwie sekundy.'],
      [3, 'Fachowiec, ale dla mnie zbyt surowy. Jako średniozaawansowany czułem się trochę jak na treningu kadry.'],
      [5, 'Carving na wysokim poziomie. Tomasz świetnie tłumaczy biomechanikę skrętu i od razu poprawia błędy.'],
      [5, 'Excellent technical coaching. Demanding but fair, my edging improved a lot in just two sessions.'],
      [4, 'Mocna lekcja, sporo uwag naraz. Warto przyjść wypoczętym, bo intensywność jest duża.'],
      [5, 'Trening slalomowy z prawdziwego zdarzenia. Dużo powtórzeń, dokładne wskazówki, zero lania wody.'],
      [5, 'Dla ambitnych narciarzy idealnie. Wymagający i dokładny, ale widać, że zależy mu na postępach kursanta.'],
    ],
  },
  {
    imie: 'Anna', nazwisko: 'Kowalczyk', jezyki: ['pl', 'en'], stawka: 160, spec: ['SNOWBOARD', 'POCZATKUJACY'], godziny: ['09:00', '16:00'],
    bio: 'Instruktorka snowboardu. Na luzie, z humorem, ale z naciskiem na bezpieczne upadanie od pierwszej minuty.',
    opinie: [
      [5, 'Ania nauczyła mnie jeździć na desce w dwa dni. Luźna atmosfera, dużo żartów i ani razu nie poczułam się głupio.'],
      [5, 'Najlepsza instruktorka snowboardu! Najpierw nauka upadania, potem jazda. Dzięki temu nic mnie nie bolało.'],
      [4, 'Fajna, wyluzowana lekcja. Pierwsza godzina na płaskim trochę się dłużyła, ale potem poszło szybko.'],
      [5, 'Super energia i poczucie humoru. Ćwiczenia na zmianę krawędzi wytłumaczone tak prosto, że od razu załapałem.'],
      [5, 'Snowboard lesson in English, Ania was relaxed and encouraging. Best way to start boarding.'],
      [5, 'Bałam się deski po złych doświadczeniach z kursu w innej szkole. Ania przywróciła mi radość z jazdy.'],
      [4, 'Dobra lekcja dla początkujących na snowboardzie. Przy większej grupie mniej indywidualnej uwagi.'],
      [5, 'Cierpliwa i zabawna. Nawet mój nastoletni syn, którego nic nie bawi, wrócił uśmiechnięty.'],
      [5, 'Krok po kroku od zapinania wiązań do pierwszych skrętów. Bardzo bezpiecznie i na luzie.'],
    ],
  },
  {
    imie: 'Piotr', nazwisko: 'Lewandowski', jezyki: ['pl'], stawka: 200, spec: ['FREERIDE', 'SPORT'], godziny: ['09:00', '13:00'],
    bio: 'Freeride i jazda poza trasą. Uczę czytania terenu, jazdy w puchu i zasad bezpieczeństwa lawinowego.',
    opinie: [
      [5, 'Pierwszy raz w głębokim puchu i Piotr pokazał, jak przenieść ciężar ciała, żeby narty pływały. Rewelacja.'],
      [5, 'Bardzo dużo o bezpieczeństwie: detektor, sonda, łopata, czytanie stoku. Czułem się w dobrych rękach.'],
      [4, 'Świetny freeride, ale lekcja tylko dla zaawansowanych. Na stromym terenie trzeba już pewnie jeździć.'],
      [5, 'Piotr zna teren jak własną kieszeń. Znalazł nam najlepszy śnieg i wszystko dokładnie omówił przed zjazdem.'],
      [5, 'Konkretny, spokojny i wymagający. Po dniu z Piotrem jazda po muldach przestała być dla mnie problemem.'],
      [3, 'Dobry instruktor, ale mało rozmowny. Wolałabym więcej tłumaczenia, a mniej pokazywania.'],
      [5, 'Najlepszy wybór na freeride. Bezpieczeństwo przede wszystkim, a potem czysta frajda w puchu.'],
      [4, 'Technika jazdy w puchu wytłumaczona bardzo dobrze. Szkoda, że tylko po polsku, kolega z zagranicy miał trudniej.'],
      [5, 'Wymagający trening na trudnych trasach. Postęp ogromny, chociaż nogi bolały jeszcze dwa dni.'],
    ],
  },
  {
    imie: 'Aleksandra', nazwisko: 'Dąbrowska', jezyki: ['pl', 'en', 'uk'], stawka: 130, spec: ['POCZATKUJACY'], godziny: ['09:00', '16:00'],
    bio: 'Nowa w naszej szkółce. Specjalizuję się w pracy z osobami, które boją się prędkości i upadków.',
    opinie: [
      [5, 'Ola pomogła mi przełamać strach przed prędkością. Bardzo spokojna, wszystko w moim tempie.'],
      [5, 'Перший раз на лижах і все пояснено дуже спокійно. Ola is calm and patient, I recommend her to anyone who is scared.'],
    ],
    oczekujace: [[2, 'Instruktorka spóźniła się 20 minut i nie przeprosiła. Sama lekcja była w porządku, ale niesmak został.']],
  },
];

// Klienci, którzy wystawili opinie (dane fikcyjne), i pomocnik do dat w czasie polskim.
const KURSANCI = ['Magda', 'Jakub', 'Ewa', 'Michał', 'Karolina', 'Paweł', 'Joanna', 'Krzysztof', 'Natalia', 'Adam', 'Zuzanna', 'Bartek'];
const dzien = (przesuniecie: number) => new Date(Date.now() + przesuniecie * 864e5).toISOString().slice(0, 10);
const oGodzinie = (dataISO: string, godz: string) => new Date(`${dataISO}T${godz}:00+01:00`);

export async function seedSzkolka(haslo: string) {
  // Nazwy po angielsku dla wersji EN; uzupełniane także w istniejącej bazie.
  const EN: Record<string, string> = { Narty: 'Skis', Buty: 'Boots', Kijki: 'Poles', Kask: 'Helmet', Gogle: 'Goggles', Snowboard: 'Snowboard' };
  for (const [pl, en] of Object.entries(EN)) await db.kategoria_sprzetu.updateMany({ where: { nazwa: pl, nazwa_en: null }, data: { nazwa_en: en } });
  const EN_W: Record<string, string> = {
    'Przygotowanie do pierwszych zajęć': 'Preparing for your first lesson',
    'Co zabrać': 'What to bring',
    'Bezpieczeństwo i unikanie kontuzji': 'Safety and injury prevention',
    'Jak upadać i wstawać': 'How to fall and get up',
    'Zasady zachowania na stoku': 'Slope rules',
  };
  for (const [pl, en] of Object.entries(EN_W)) await db.kategoria_wiedzy.updateMany({ where: { nazwa: pl, nazwa_en: null }, data: { nazwa_en: en } });

  if (await db.instruktor.count()) return;
  const kursanci = [];
  for (const [i, imie] of KURSANCI.entries())
    kursanci.push(
      await db.uzytkownik.upsert({
        where: { email: `kursant${i + 1}@npi.local` },
        create: { email: `kursant${i + 1}@npi.local`, imie, nazwisko: 'Kursant', haslo_hash: haslo, email_potwierdzony: true, profil_klienta: { create: {} } },
        update: {},
      }),
    );
  const klient = await db.uzytkownik.findUnique({ where: { email: 'klient@npi.local' } });

  let n = 0;
  for (const [k, ins] of INSTRUKTORZY.entries()) {
    const u = await db.uzytkownik.create({
      data: { email: `instruktor${k + 1}@npi.local`, imie: ins.imie, nazwisko: ins.nazwisko, rola: 'INSTRUKTOR', haslo_hash: haslo, email_potwierdzony: true },
    });
    const id = u.id_uzytkownika;
    await db.instruktor.create({
      data: { id_instruktora: id, bio: ins.bio, jezyki: ins.jezyki, stawka_godzinowa: ins.stawka, stopien_uprawnien: 'Instruktor PZN', instruktor_specjalizacja: { create: ins.spec.map((specjalizacja) => ({ specjalizacja })) } },
    });
    // Grafik: od wczoraj przez 3 tygodnie (wczoraj potrzebne do lekcji „do oznaczenia jako odbyta”).
    for (let d = -1; d < 21; d++)
      await db.$executeRaw`INSERT INTO dostepnosc_instruktora (id_instruktora, dzien, godz_od, godz_do) VALUES (${id}, ${dzien(d)}::date, ${ins.godziny[0]}::time, ${ins.godziny[1]}::time)`;

    // Odbyte lekcje z opiniami (w przeszłości, każda od innego kursanta po kolei).
    const wszystkie = [...ins.opinie.map((o) => [...o, 'OPUBLIKOWANA'] as const), ...(ins.oczekujace ?? []).map((o) => [...o, 'OCZEKUJE'] as const)];
    for (const [j, [ocena, tresc, status]] of wszystkie.entries()) {
      const kursant = kursanci[n++ % kursanci.length];
      const l = await db.lekcja.create({
        data: { id_instruktora: id, id_klienta: kursant.id_uzytkownika, data_rozpoczecia: oGodzinie(dzien(-60 + j * 4 - k), '10:00'), czas_trwania_min: 120, poziom: 'POCZATKUJACY', cena: cenaLekcji(ins.stawka, 120, 1), status: 'ODBYTA' },
      });
      const o = await db.opinia.create({ data: { id_lekcji: l.id_lekcji, id_klienta: kursant.id_uzytkownika, id_instruktora: id, ocena, tresc, status } });
      if (status === 'OPUBLIKOWANA') await kolejki.indeksowanie.add('opinia', { idOpinii: o.id_opinii });
    }
    await db.$executeRaw`UPDATE instruktor SET srednia_ocena = (SELECT round(avg(ocena), 2) FROM opinia WHERE id_instruktora = ${id} AND status = 'OPUBLIKOWANA'),
      liczba_opinii = (SELECT count(*) FROM opinia WHERE id_instruktora = ${id} AND status = 'OPUBLIKOWANA') WHERE id_instruktora = ${id}`;

    // Do pokazu: klient testowy ma u Marka lekcję odbytą bez opinii (F-24) i wczorajszą do oznaczenia (F-23).
    if (k === 0 && klient) {
      await db.lekcja.create({ data: { id_instruktora: id, id_klienta: klient.id_uzytkownika, data_rozpoczecia: oGodzinie(dzien(-7), '11:00'), czas_trwania_min: 60, poziom: 'POCZATKUJACY', cena: ins.stawka, status: 'ODBYTA', notatka_instruktora: 'Pług i zatrzymywanie opanowane. Następnym razem: skręt z pługu na łatwej trasie.' } });
      await db.lekcja.create({ data: { id_instruktora: id, id_klienta: klient.id_uzytkownika, data_rozpoczecia: oGodzinie(dzien(-1), '12:00'), czas_trwania_min: 90, poziom: 'POCZATKUJACY', cena: cenaLekcji(ins.stawka, 90, 1), status: 'POTWIERDZONA' } });
    }
  }
  console.log('Seed szkółki: instruktor1…6@npi.local, kursant1…12@npi.local');
}
