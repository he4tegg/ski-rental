import { expect, it } from 'vitest';
import { czyWulgarne, czyZdrowotne } from './straznik';

it('pytania o zdrowie zawsze dostają ostrzeżenie (lekarz, GOPR, 112)', () => {
  for (const p of ['Boli mnie kolano po upadku', 'Mój kolega uderzył się w głowę na stoku', 'Chyba skręciłam kostkę', 'My friend hit his head', 'I think I broke my wrist']) expect(czyZdrowotne(p), p).toBe(true);
  for (const p of ['Co zabrać na pierwsze zajęcia?', 'Jak nosić narty?']) expect(czyZdrowotne(p), p).toBe(false);
});

it('filtr wulgaryzmów', () => {
  expect(czyWulgarne('kurwa, gdzie narty')).toBe(true);
  expect(czyWulgarne('Gdzie są narty?')).toBe(false);
});
