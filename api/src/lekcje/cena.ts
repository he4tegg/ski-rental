// Cena lekcji: stawka godzinowa × czas, a każdy kolejny uczestnik dodaje 25% (grupa do 6 osób).
export const cenaLekcji = (stawka: number, minuty: number, uczestnicy: number) => Math.round(stawka * (minuty / 60) * (1 + 0.25 * (uczestnicy - 1)) * 100) / 100;
