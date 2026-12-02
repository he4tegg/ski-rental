import { expect, it } from 'vitest';
import { cenaLekcji } from './cena';

it('cena lekcji rośnie z czasem i liczbą uczestników', () => {
  expect(cenaLekcji(150, 60, 1)).toBe(150);
  expect(cenaLekcji(150, 90, 1)).toBe(225);
  expect(cenaLekcji(150, 120, 3)).toBe(450);
  expect(cenaLekcji(133.33, 60, 2)).toBe(166.66);
});
