// StraznikTresci: proste reguły przed i po modelu (F-40, wymagania bezpieczeństwa AI). Stałe teksty w dwóch językach.

const WULGARYZMY = /\b(kurw\w*|chuj\w*|pierdol\w*|jeb\w*|spierdal\w*|skurwy\w*|pizd\w*|fuck\w*|shit\w*)\b/i;
const ZDROWIE = /(uraz|kontuzj|złama|zlama|boli|ból|bol\b|krwaw|skręc|skrec|zwichn|stłucz|stlucz|wypad(ek|ku)|lekarz|omdl|nieprzytomn|guz|uderz|głow|glow|wstrząś|wstrzas|krew|oddych|zemdl|injur|hurt|pain|broke|break|sprain|bleed|doctor|accident|head|bump|faint|concuss|unconscious)/i;

export const OSTRZEZENIE_MEDYCZNE = {
  pl: '\n\nNie stawiam diagnoz. Przy bólu lub urazie skonsultuj się z lekarzem, a w nagłym wypadku na stoku dzwoń do GOPR: 985 lub na numer alarmowy 112.',
  en: '\n\nI cannot give a diagnosis. For pain or an injury see a doctor; in an emergency on the slope call the mountain rescue (GOPR) at 985 or the emergency number 112.',
};
export const ODMOWA_WULGARNA = { pl: 'Chętnie pomogę, ale proszę o pytanie bez wulgaryzmów.', en: 'Happy to help, but please ask without swearing.' };
export const BRAK_W_BAZIE = {
  pl: 'Nie mam tej informacji w zatwierdzonej bazie wiedzy, więc nie chcę zgadywać. Zapytaj proszę instruktora. Przekazałem pytanie administratorowi, żeby uzupełnił bazę.',
  en: "I don't have this information in our approved knowledge base, so I won't guess. Please ask an instructor. I've passed your question on to the administrator so the knowledge base can be extended.",
};
export const BRAK_INSTRUKTOROW = {
  pl: 'Nie znalazłem instruktora spełniającego te warunki. Spróbuj innego dnia albo mniej wymagań.',
  en: "I couldn't find an instructor matching these requirements. Try another day or fewer requirements.",
};

export const czyWulgarne = (t: string) => WULGARYZMY.test(t);
export const czyZdrowotne = (t: string) => ZDROWIE.test(t);

export const LIMIT_DZIENNY = { gosc: 20, zalogowany: 100 };
